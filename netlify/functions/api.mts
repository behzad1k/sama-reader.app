/**
 * The Sama Reader backend on Netlify (one function serving /api/*), on Netlify
 * Database (Postgres; schema in netlify/database/migrations) and Netlify Blobs
 * (photos). Same contract as the ASP.NET Core backend (repo sama.reader.api),
 * so the app works with either:
 *
 *   GET  /api/health
 *   GET  /api/r/{token}                the subscription behind a personal link (or why it can't be used)
 *   POST /api/r/{token}/renew          «درخواست لینک جدید» from an expired link (to the phone on file)
 *   POST /api/r/{token}/meter/verify   { code } → { serial, match }
 *   POST /api/r/{token}/photos         multipart: photo, clientId, qrCode, capturedAt, ocr* → { photoId }
 *   POST /api/r/{token}/readings       { photoId, reading, entry, rolloverAcknowledged, idempotencyKey } → receipt
 *   POST /api/client-errors            technical errors from the app
 *   GET  /api/photos/{id}?exp=…&sig=…  a photo through a signed link (handed out to staff)
 *   staff (Authorization: Bearer ADMIN_PASSWORD):
 *   GET  /api/admin/submissions, POST /api/admin/submissions/{id}/review,
 *   GET|POST /api/admin/links, POST /api/admin/subscriptions, GET /api/admin/client-errors
 *
 * Errors are { title: code }: link_invalid (404), link_expired (410, canRenew),
 * subscription_not_found (404), meter_code_required / meter_mismatch /
 * meter_not_registered (422), already_submitted (409, with the receipt), …
 *
 * Rules: links carry a random 10-character token (no subscription number in
 * the URL); a photo is accepted only with the QR code of the subscription's own
 * meter; one standing reading per subscription and period and retried requests
 * never duplicate — both enforced by unique indexes.
 *
 * Settings (environment variables): ADMIN_PASSWORD, PUBLIC_BASE_URL (default:
 * this site's URL), LINK_LIFETIME_DAYS (14), PERIOD_CODE / PERIOD_LABEL /
 * PERIOD_DEADLINE. No SMS provider yet: SMS texts are logged and listed for staff.
 */
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { getDatabase } from '@netlify/database'
import type { Config } from '@netlify/functions'

export const config: Config = { path: '/api/*' }

const db = getDatabase()
const photos = () => getStore('meter-photos')

const env = (name: string) => Netlify.env.get(name) ?? undefined
const PERIOD = {
  code: env('PERIOD_CODE') ?? '1405-05',
  label: env('PERIOD_LABEL') ?? 'مهر و آبان ۱۴۰۵',
  deadline: env('PERIOD_DEADLINE') ?? '۲۰ آبان ۱۴۰۵',
}
const LINK_LIFETIME_DAYS = Number(env('LINK_LIFETIME_DAYS')) || 14
const RENEW_COOLDOWN_MS = 10 * 60 * 1000
const TOKEN_LENGTH = 10
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const PHOTO_LINK_TTL = 6 * 3600
const SMS_TEMPLATE = 'مشترک گرامی، لطفاً جهت ثبت قرائت کنتور آب خود، از طریق لینک اختصاصی زیر اقدام کنید:\n{url}\n\nYOOZMETERS'

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
const problem = (status: number, title: string, extra: Record<string, unknown> = {}) => json({ ...extra, title }, status)

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message)
  }
}

// ---------------------------------------------------------------- links

function newToken(): string {
  const bytes = randomBytes(TOKEN_LENGTH * 2)
  let out = ''
  for (let i = 0; out.length < TOKEN_LENGTH && i < bytes.length; i++) {
    // 248 = 4 × 62: reject the top values so every character is equally likely.
    if (bytes[i] < 248) out += TOKEN_ALPHABET[bytes[i] % 62]
  }
  return out.length === TOKEN_LENGTH ? out : newToken()
}

const looksLikeToken = (t: string) => /^[A-Za-z0-9]{8,32}$/.test(t)
const baseUrl = () => (env('PUBLIC_BASE_URL') ?? env('URL') ?? 'http://localhost:8888').replace(/\/+$/, '')
const urlFor = (token: string) => `${baseUrl()}/r/${token}`
const smsFor = (token: string) => SMS_TEMPLATE.replace('{url}', urlFor(token))

type LinkRow = { token: string; subscription_id: string; period_code: string; expires_at: Date; revoked_at: Date | null; sent_at: Date | null; renew_requested_at: Date | null; created_at: Date }
type SubscriptionRow = {
  id: string
  address: string
  utility_name: string
  type: string
  district: string
  phone: string | null
  previous_reading: string | null
  previous_reading_date: string | null
  meter_digits: number
  history: number[]
}

async function findLink(token: string) {
  if (!looksLikeToken(token)) return null
  const [link] = await db.sql<LinkRow>`SELECT * FROM reading_links WHERE token = ${token}`
  return link ?? null
}

async function findSubscription(id: string) {
  const [row] = await db.sql<SubscriptionRow>`SELECT * FROM subscriptions WHERE id = ${id}`
  return row ?? null
}

/** The link must be usable; otherwise throws the matching error. */
async function requireActive(token: string) {
  const link = await findLink(token)
  if (!link || link.revoked_at) throw new HttpError(404, 'link_invalid')
  const sub = await findSubscription(link.subscription_id)
  if (new Date(link.expires_at).getTime() <= Date.now() || link.period_code !== PERIOD.code) {
    throw new HttpError(410, 'link_expired', { canRenew: !!sub?.phone })
  }
  if (!sub) throw new HttpError(404, 'subscription_not_found')
  return { link, sub }
}

/** A new link for the current period, replacing the subscription's earlier ones. */
async function issueLink(subscriptionId: string) {
  await db.sql`UPDATE reading_links SET revoked_at = NOW() WHERE subscription_id = ${subscriptionId} AND revoked_at IS NULL`
  const token = newToken()
  const expires = new Date(Date.now() + LINK_LIFETIME_DAYS * 864e5)
  await db.sql`INSERT INTO reading_links (token, subscription_id, period_code, expires_at) VALUES (${token}, ${subscriptionId}, ${PERIOD.code}, ${expires})`
  return { token, expiresAt: expires }
}

/** No SMS provider yet: the text is logged (and listed for staff). */
async function sendSms(phone: string, text: string) {
  console.log(`[sms] (provider: log) to ${phone.slice(0, 4)}***${phone.slice(-2)}: ${text}`)
}

// ---------------------------------------------------------------- meters

/** The serial in a QR code: all digits → as is; else the longest run of 6+ digits; else the text. */
function extractSerial(code: unknown): string | null {
  if (typeof code !== 'string') return null
  const text = code
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .trim()
  if (!text) return null
  if (/^\d+$/.test(text)) return text.slice(0, 64)
  const runs = (text.match(/\d{6,}/g) ?? []).sort((a, b) => b.length - a.length)
  return (runs[0] ?? text).slice(0, 64)
}

/** match: true = this subscription's meter, false = another (or no code), null = no meter on file. */
async function checkMeter(subscriptionId: string, code: unknown) {
  const serial = extractSerial(code)
  const rows = await db.sql<{ serial: string }>`SELECT serial FROM meters WHERE subscription_id = ${subscriptionId}`
  if (rows.length === 0) return { serial, match: null as boolean | null }
  return { serial, match: serial != null && rows.some((r) => r.serial === serial) }
}

// ---------------------------------------------------------------- subscriber

type SubmissionRow = {
  id: string
  subscription_id: string
  address: string
  district: string
  type: string
  period_code: string
  period_label: string
  submitted_at: Date
  captured_at: Date | null
  digits: number
  previous_reading: string | null
  history: number[]
  photo: string | null
  photo_key: string | null
  ocr_reading: string | null
  ocr_confidence: number | null
  ocr_engine: string | null
  entry: 'auto' | 'manual'
  reading: string
  rollover_acknowledged: boolean
  tracking_code: string
  meter_serial: string | null
  meter_verified: boolean | null
  idempotency_key: string | null
  superseded: boolean
}

const receipt = (s: SubmissionRow) => ({
  trackingCode: s.tracking_code,
  submittedAt: new Date(s.submitted_at).toISOString(),
  reading: s.reading,
  subscriptionId: s.subscription_id,
  ocrReading: s.ocr_reading,
  manuallyCorrected: s.entry !== 'auto' || s.ocr_reading !== s.reading,
})

async function standing(subscriptionId: string) {
  const [row] = await db.sql<SubmissionRow>`
    SELECT * FROM submissions WHERE subscription_id = ${subscriptionId} AND period_code = ${PERIOD.code} AND NOT superseded
    ORDER BY submitted_at DESC LIMIT 1`
  return row ?? null
}

async function getSession(token: string) {
  const { link, sub } = await requireActive(token)
  const done = await standing(sub.id)
  const [meter] = await db.sql<{ n: number }>`SELECT 1 AS n FROM meters WHERE subscription_id = ${sub.id} LIMIT 1`
  return json({
    subscription: {
      id: sub.id,
      address: sub.address,
      utilityName: sub.utility_name,
      type: sub.type,
      period: { label: PERIOD.label, code: PERIOD.code },
      status: done ? 'submitted' : 'pending',
      deadline: PERIOD.deadline,
      previousReading: sub.previous_reading,
      previousReadingDate: sub.previous_reading_date,
      meterDigits: sub.meter_digits,
      meterRegistered: !!meter,
    },
    expiresAt: new Date(link.expires_at).toISOString(),
    receipt: done ? receipt(done) : null,
  })
}

async function renew(token: string) {
  const link = await findLink(token)
  if (!link) throw new HttpError(404, 'link_invalid')
  const sub = await findSubscription(link.subscription_id)
  if (!sub) throw new HttpError(404, 'subscription_not_found')
  if (!sub.phone) throw new HttpError(422, 'no_phone')
  if (link.renew_requested_at && Date.now() - new Date(link.renew_requested_at).getTime() < RENEW_COOLDOWN_MS) throw new HttpError(429, 'renew_too_soon')
  await db.sql`UPDATE reading_links SET renew_requested_at = NOW() WHERE token = ${token}`
  const fresh = await issueLink(sub.id)
  await db.sql`UPDATE reading_links SET renew_requested_at = NOW(), sent_at = NOW() WHERE token = ${fresh.token}`
  await sendSms(sub.phone, smsFor(fresh.token))
  return json({ sent: true }, 202)
}

async function verifyMeter(token: string, req: Request) {
  const { sub } = await requireActive(token)
  const body = (await req.json().catch(() => null)) as { code?: unknown } | null
  if (typeof body?.code !== 'string' || !body.code.trim() || body.code.length > 500) throw new HttpError(400, 'code_required')
  return json(await checkMeter(sub.id, body.code))
}

async function uploadPhoto(token: string, req: Request) {
  const { link, sub } = await requireActive(token)
  if (!(req.headers.get('Content-Type') ?? '').startsWith('multipart/form-data')) throw new HttpError(400, 'photo_form_required')
  const form = await req.formData().catch(() => null)
  if (!form) throw new HttpError(400, 'photo_form_required')
  const field = (name: string) => {
    const v = form.get(name)
    return typeof v === 'string' ? v : ''
  }
  const file = form.get('photo')
  const clientId = field('clientId')
  if (!file || typeof file === 'string' || file.size === 0) throw new HttpError(400, 'photo_required')
  if (!PHOTO_TYPES.has(file.type)) throw new HttpError(400, 'photo_type')
  if (file.size > MAX_PHOTO_BYTES) throw new HttpError(413, 'photo_too_large')
  if (clientId.length < 8 || clientId.length > 64) throw new HttpError(400, 'client_id_required')

  // A retried upload of the same capture: the same photo.
  const [again] = await db.sql<{ id: string }>`SELECT id FROM photos WHERE link_token = ${link.token} AND client_id = ${clientId}`
  if (again) return json({ photoId: again.id })

  // The QR code must be this subscription's meter.
  const qr = field('qrCode')
  if (!qr.trim()) throw new HttpError(422, 'meter_code_required')
  const meter = await checkMeter(sub.id, qr)
  if (meter.match === null) throw new HttpError(422, 'meter_not_registered')
  if (meter.match === false) throw new HttpError(422, 'meter_mismatch')

  const done = await standing(sub.id)
  if (done) throw new HttpError(409, 'already_submitted', { receipt: receipt(done) })

  const bytes = await file.arrayBuffer()
  const sha = createHash('sha256').update(Buffer.from(bytes)).digest('hex')
  const [same] = await db.sql<{ id: string }>`SELECT id FROM photos WHERE subscription_id = ${sub.id} AND sha256 = ${sha} LIMIT 1`
  if (same) return json({ photoId: same.id })

  const id = randomUUID()
  await photos().set(id, new Blob([bytes], { type: file.type }), { metadata: { type: file.type } })
  const ocr = field('ocrReading')
  const confidence = Number(field('ocrConfidence'))
  const level = field('ocrLevel')
  const capturedAt = field('capturedAt')
  await db.sql`
    INSERT INTO photos (id, subscription_id, link_token, period_code, client_id, blob_key, content_type, size, sha256,
      captured_at, qr_text, meter_serial, ocr_reading, ocr_confidence, ocr_engine, ocr_level)
    VALUES (${id}, ${sub.id}, ${link.token}, ${PERIOD.code}, ${clientId}, ${id}, ${file.type}, ${file.size}, ${sha},
      ${capturedAt && !Number.isNaN(Date.parse(capturedAt)) ? capturedAt : null}, ${qr.slice(0, 500)}, ${meter.serial},
      ${ocr.length === sub.meter_digits && /^\d+$/.test(ocr) ? ocr : null},
      ${field('ocrConfidence') !== '' && confidence >= 0 && confidence <= 1 ? confidence : null},
      ${field('ocrEngine').slice(0, 40) || null}, ${level === 'confident' || level === 'low' ? level : null})`
  return json({ photoId: id }, 201)
}

type PhotoRow = { id: string; subscription_id: string; period_code: string; blob_key: string; content_type: string; captured_at: Date | null; meter_serial: string | null; ocr_reading: string | null; ocr_confidence: number | null; ocr_engine: string | null }

const isUniqueViolation = (e: unknown, index: string) => {
  const err = e as { code?: string; constraint?: string; message?: string }
  return err?.code === '23505' && (err.constraint === index || (err.message ?? '').includes(index))
}

async function submitReading(token: string, req: Request) {
  const { link, sub } = await requireActive(token)
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const key = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
  if (key.length < 8 || key.length > 64) throw new HttpError(400, 'idempotency_key_required')

  // The same confirmation sent again (e.g. after a dropped connection): the same receipt.
  const [repeat] = await db.sql<SubmissionRow>`SELECT * FROM submissions WHERE idempotency_key = ${key}`
  if (repeat) return repeat.subscription_id === sub.id ? json(receipt(repeat)) : problem(409, 'idempotency_key_reused')

  const reading = typeof body?.reading === 'string' ? body.reading.trim() : ''
  if (reading.length !== sub.meter_digits || !/^\d+$/.test(reading)) throw new HttpError(400, 'reading_invalid')
  const [photo] = await db.sql<PhotoRow>`SELECT * FROM photos WHERE id = ${String(body?.photoId ?? '')}`
  if (!photo || photo.subscription_id !== sub.id || photo.period_code !== PERIOD.code) throw new HttpError(400, 'photo_invalid')

  const done = await standing(sub.id)
  if (done) throw new HttpError(409, 'already_submitted', { receipt: receipt(done) })

  const id = `U-${randomUUID()}`
  const tracking = `YZ-${PERIOD.code.replace('-', '')}-${randomInt(100000, 1000000)}`
  try {
    await db.sql`
      INSERT INTO submissions (
        id, subscription_id, address, district, type, period_code, period_label, captured_at, digits, previous_reading, history,
        photo_key, photo_type, photo_id, link_token, ocr_reading, ocr_confidence, ocr_engine, entry, reading,
        rollover_acknowledged, tracking_code, meter_serial, meter_verified, idempotency_key
      ) VALUES (
        ${id}, ${sub.id}, ${sub.address}, ${sub.district ?? '—'}, ${sub.type}, ${PERIOD.code}, ${PERIOD.label}, ${photo.captured_at},
        ${sub.meter_digits}, ${sub.previous_reading}, ${sub.history ?? []}, ${photo.blob_key}, ${photo.content_type}, ${photo.id}, ${link.token},
        ${photo.ocr_reading}, ${photo.ocr_confidence}, ${photo.ocr_engine}, ${body?.entry === 'auto' ? 'auto' : 'manual'}, ${reading},
        ${body?.rolloverAcknowledged === true}, ${tracking}, ${photo.meter_serial}, ${true}, ${key}
      )`
  } catch (e) {
    // Two confirmations at once: the database keeps one.
    if (isUniqueViolation(e, 'submissions_idempotency_key')) {
      const [row] = await db.sql<SubmissionRow>`SELECT * FROM submissions WHERE idempotency_key = ${key}`
      if (row) return json(receipt(row))
    }
    if (isUniqueViolation(e, 'submissions_one_per_period')) {
      const now = await standing(sub.id)
      if (now) throw new HttpError(409, 'already_submitted', { receipt: receipt(now) })
    }
    throw e
  }
  const [row] = await db.sql<SubmissionRow>`SELECT * FROM submissions WHERE id = ${id}`
  return json(receipt(row), 201)
}

async function clientError(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const clip = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.slice(0, max) : null)
  const message = clip(body?.message, 1000)
  if (!message) return new Response(null, { status: 204 })
  await db.sql`
    INSERT INTO client_errors (token, kind, message, detail, url, user_agent, ip)
    VALUES (${clip(body?.token, 32)}, ${clip(body?.kind, 40) ?? 'error'}, ${message}, ${clip(body?.detail, 8000)}, ${clip(body?.url, 500)},
      ${clip(req.headers.get('User-Agent'), 400)}, ${req.headers.get('x-nf-client-connection-ip')})`
  return new Response(null, { status: 204 })
}

// ---------------------------------------------------------------- staff

function requireAdmin(req: Request) {
  const password = env('ADMIN_PASSWORD')
  if (!password) throw new HttpError(503, 'admin access is not configured (set ADMIN_PASSWORD)')
  const given = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  const a = Buffer.from(given)
  const b = Buffer.from(password)
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(401, 'unauthorized')
}

type ReviewRow = { submission_id: string; status: 'pending' | 'approved' | 'rejected'; reviewer: string | null; reject_reason: string | null; approved_reading: string | null; reviewed_at: Date }
const iso = (d: Date | string) => new Date(d).toISOString()

async function listSubmissions() {
  const rows = await db.sql<SubmissionRow>`SELECT * FROM submissions ORDER BY submitted_at DESC LIMIT 1000`
  const reviews = await db.sql<ReviewRow>`SELECT * FROM reviews`
  return json({
    submissions: rows.map((r) => ({
      id: r.id,
      subscriptionId: r.subscription_id,
      address: r.address,
      district: r.district,
      type: r.type,
      periodCode: r.period_code,
      periodLabel: r.period_label,
      submittedAt: iso(r.submitted_at),
      digits: r.digits,
      previousReading: r.previous_reading,
      history: r.history,
      photoUrl: r.photo_key ? signedPhotoUrl(r.photo_key) : (r.photo ?? undefined),
      ocrReading: r.ocr_reading,
      ocrConfidence: r.ocr_confidence,
      ocrEngine: r.ocr_engine ?? undefined,
      entry: r.entry,
      reading: r.reading,
      rolloverAcknowledged: r.rollover_acknowledged,
      status: 'pending',
      trackingCode: r.tracking_code,
      meterSerial: r.meter_serial ?? undefined,
      meterVerified: r.meter_verified,
    })),
    reviews: Object.fromEntries(
      reviews.map((r) => [
        r.submission_id,
        { status: r.status, reviewer: r.reviewer ?? undefined, rejectReason: r.reject_reason ?? undefined, approvedReading: r.approved_reading ?? undefined, reviewedAt: iso(r.reviewed_at) },
      ]),
    ),
  })
}

async function reviewSubmission(req: Request, id: string) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const status = body?.status
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'invalid status')
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new HttpError(400, 'invalid id')
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  const reviewer = text(body?.reviewer, 80) ?? 'کارشناس'
  const rejectReason = status === 'rejected' ? text(body?.rejectReason, 500) : null
  const approvedReading = status === 'approved' && typeof body?.approvedReading === 'string' && /^\d{1,9}$/.test(body.approvedReading) ? body.approvedReading : null

  if (status === 'pending') await db.sql`DELETE FROM reviews WHERE submission_id = ${id}`
  else {
    await db.sql`
      INSERT INTO reviews (submission_id, status, reviewer, reject_reason, approved_reading, reviewed_at)
      VALUES (${id}, ${status}, ${reviewer}, ${rejectReason}, ${approvedReading}, NOW())
      ON CONFLICT (submission_id) DO UPDATE SET
        status = EXCLUDED.status, reviewer = EXCLUDED.reviewer, reject_reason = EXCLUDED.reject_reason,
        approved_reading = EXCLUDED.approved_reading, reviewed_at = EXCLUDED.reviewed_at`
  }
  // A rejected reading no longer stands: the subscriber may submit again. Reopened: it stands again,
  // unless the subscriber already sent a new one.
  if (status === 'rejected') await db.sql`UPDATE submissions SET superseded = TRUE WHERE id = ${id}`
  else {
    try {
      await db.sql`UPDATE submissions SET superseded = FALSE WHERE id = ${id} AND superseded`
    } catch (e) {
      if (!isUniqueViolation(e, 'submissions_one_per_period')) throw e
    }
  }
  return new Response(null, { status: 204 })
}

async function listLinks() {
  const subs = await db.sql<SubscriptionRow>`SELECT * FROM subscriptions ORDER BY id`
  const links = await db.sql<LinkRow>`SELECT * FROM reading_links WHERE revoked_at IS NULL ORDER BY created_at DESC`
  const submitted = new Set(
    (await db.sql<{ subscription_id: string }>`SELECT DISTINCT subscription_id FROM submissions WHERE period_code = ${PERIOD.code} AND NOT superseded`).map(
      (r) => r.subscription_id,
    ),
  )
  const byId = new Map<string, LinkRow>()
  for (const l of links) if (!byId.has(l.subscription_id)) byId.set(l.subscription_id, l)
  const serials = new Map<string, string[]>()
  for (const m of await db.sql<{ serial: string; subscription_id: string }>`SELECT serial, subscription_id FROM meters ORDER BY serial`)
    serials.set(m.subscription_id, [...(serials.get(m.subscription_id) ?? []), m.serial])
  return json(
    subs.map((s) => {
      const link = byId.get(s.id)
      const state = !link ? 'none' : new Date(link.expires_at).getTime() <= Date.now() || link.period_code !== PERIOD.code ? 'expired' : 'active'
      return {
        subscriptionId: s.id,
        address: s.address,
        phone: s.phone,
        meterSerials: serials.get(s.id) ?? [],
        state,
        token: link?.token ?? null,
        url: link ? urlFor(link.token) : null,
        smsText: link ? smsFor(link.token) : null,
        expiresAt: link ? iso(link.expires_at) : null,
        sentAt: link?.sent_at ? iso(link.sent_at) : null,
        submitted: submitted.has(s.id),
      }
    }),
  )
}

async function issueLinks(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { subscriptionIds?: unknown; onlyMissing?: unknown; send?: unknown }
  const ids = Array.isArray(body.subscriptionIds) ? body.subscriptionIds.filter((x): x is string => typeof x === 'string') : []
  let subs = await db.sql<SubscriptionRow>`SELECT * FROM subscriptions ORDER BY id`
  if (ids.length) subs = subs.filter((s) => ids.includes(s.id))
  if (body.onlyMissing !== false) {
    const active = new Set(
      (await db.sql<{ subscription_id: string }>`
        SELECT subscription_id FROM reading_links WHERE revoked_at IS NULL AND expires_at > NOW() AND period_code = ${PERIOD.code}`).map((r) => r.subscription_id),
    )
    subs = subs.filter((s) => !active.has(s.id))
  }
  const issued = []
  for (const sub of subs) {
    const link = await issueLink(sub.id)
    let sent = false
    if (body.send === true && sub.phone) {
      await sendSms(sub.phone, smsFor(link.token))
      await db.sql`UPDATE reading_links SET sent_at = NOW() WHERE token = ${link.token}`
      sent = true
    }
    issued.push({ subscriptionId: sub.id, phone: sub.phone, url: urlFor(link.token), smsText: smsFor(link.token), expiresAt: link.expiresAt.toISOString(), sent })
  }
  return json({ issued })
}

async function importSubscriptions(req: Request) {
  const body = (await req.json().catch(() => null)) as Array<Record<string, unknown>> | null
  if (!Array.isArray(body)) throw new HttpError(400, 'array required')
  const bad = body.filter((s) => typeof s.id !== 'string' || !/^\d{8}$/.test(s.id)).map((s) => s.id)
  if (bad.length) throw new HttpError(400, 'id must be 8 digits', { ids: bad })
  let created = 0
  let updated = 0
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : null)
  for (const item of body) {
    const id = item.id as string
    const existing = await findSubscription(id)
    if (!existing) {
      await db.sql`
        INSERT INTO subscriptions (id, address, utility_name, type, period_label, period_code, deadline, previous_reading, meter_digits, history)
        VALUES (${id}, ${str(item.address) ?? ''}, 'شرکت آب و فاضلاب', ${str(item.type) ?? ''}, ${PERIOD.label}, ${PERIOD.code}, ${PERIOD.deadline},
          ${str(item.previousReading) ?? '00000'}, 5, '{}')`
      created++
    } else updated++
    if (str(item.address) !== null) await db.sql`UPDATE subscriptions SET address = ${str(item.address)} WHERE id = ${id}`
    if (str(item.type) !== null) await db.sql`UPDATE subscriptions SET type = ${str(item.type)} WHERE id = ${id}`
    if (str(item.district) !== null) await db.sql`UPDATE subscriptions SET district = ${str(item.district)} WHERE id = ${id}`
    if (str(item.phone) !== null) await db.sql`UPDATE subscriptions SET phone = ${str(item.phone)} WHERE id = ${id}`
    if (str(item.previousReading) !== null) await db.sql`UPDATE subscriptions SET previous_reading = ${str(item.previousReading)} WHERE id = ${id}`
    if (str(item.previousReadingDate) !== null) await db.sql`UPDATE subscriptions SET previous_reading_date = ${str(item.previousReadingDate)} WHERE id = ${id}`
    if (Array.isArray(item.history)) await db.sql`UPDATE subscriptions SET history = ${item.history.filter((n) => Number.isInteger(n))} WHERE id = ${id}`
    for (const serial of Array.isArray(item.meterSerials) ? item.meterSerials : []) {
      if (typeof serial !== 'string' || !serial.trim()) continue
      await db.sql`INSERT INTO meters (serial, subscription_id) VALUES (${serial.trim()}, ${id}) ON CONFLICT (serial) DO UPDATE SET subscription_id = EXCLUDED.subscription_id`
    }
  }
  return json({ created, updated })
}

async function listClientErrors(req: Request) {
  const limit = Math.min(1000, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 200))
  return json(await db.sql`SELECT * FROM client_errors ORDER BY at DESC LIMIT ${limit}`)
}

// ---------------------------------------------------------------- photos

/** Photo links handed to staff are signed, so an <img> can load them without a header; they expire. */
function photoSignature(key: string, exp: number): string {
  return createHmac('sha256', `photos:${env('SIGNING_KEY') ?? env('ADMIN_PASSWORD') ?? ''}`).update(`${key}.${exp}`).digest('base64url')
}

function signedPhotoUrl(key: string): string {
  const exp = Math.floor(Date.now() / 1000) + PHOTO_LINK_TTL
  return `/api/photos/${encodeURIComponent(key)}?exp=${exp}&sig=${photoSignature(key, exp)}`
}

async function getPhoto(req: Request, key: string) {
  if (!env('ADMIN_PASSWORD')) throw new HttpError(503, 'admin access is not configured')
  const url = new URL(req.url)
  const exp = Number(url.searchParams.get('exp'))
  const sig = url.searchParams.get('sig') ?? ''
  const expected = photoSignature(key, exp)
  const ok = Number.isFinite(exp) && exp > Date.now() / 1000 && sig.length === expected.length && timingSafeEqual(Buffer.from(sig), Buffer.from(expected))
  if (!ok) throw new HttpError(403, 'link expired or invalid')
  const blob = await photos().getWithMetadata(key, { type: 'arrayBuffer' })
  if (!blob) throw new HttpError(404, 'photo not found')
  const type = typeof blob.metadata.type === 'string' ? blob.metadata.type : 'image/jpeg'
  return new Response(blob.data, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=3600' } })
}

// ---------------------------------------------------------------- router

export default async (req: Request) => {
  // `netlify dev` retries a 404 with .html / .htm / index.html appended; route those the same.
  const path = new URL(req.url).pathname.replace(/(\/index)?\.html?$/, '').replace(/\/+$/, '')
  const method = req.method
  try {
    let m: RegExpMatchArray | null
    if (method === 'GET' && path === '/api/health') return json({ ok: true, period: PERIOD.code })
    if ((m = path.match(/^\/api\/r\/([^/]+)(\/.*)?$/))) {
      const token = decodeURIComponent(m[1])
      const rest = m[2] ?? ''
      if (method === 'GET' && rest === '') return await getSession(token)
      if (method === 'POST' && rest === '/renew') return await renew(token)
      if (method === 'POST' && rest === '/meter/verify') return await verifyMeter(token, req)
      if (method === 'POST' && rest === '/photos') return await uploadPhoto(token, req)
      if (method === 'POST' && rest === '/readings') return await submitReading(token, req)
    }
    if (method === 'POST' && path === '/api/client-errors') return await clientError(req)
    if (method === 'GET' && (m = path.match(/^\/api\/photos\/([^/]+)$/))) return await getPhoto(req, decodeURIComponent(m[1]))
    if (path.startsWith('/api/admin/')) {
      requireAdmin(req)
      if (method === 'GET' && path === '/api/admin/submissions') return await listSubmissions()
      if (method === 'POST' && (m = path.match(/^\/api\/admin\/submissions\/([^/]+)\/review$/))) return await reviewSubmission(req, m[1])
      if (method === 'GET' && path === '/api/admin/links') return await listLinks()
      if (method === 'POST' && path === '/api/admin/links') return await issueLinks(req)
      if (method === 'POST' && path === '/api/admin/subscriptions') return await importSubscriptions(req)
      if (method === 'GET' && path === '/api/admin/client-errors') return await listClientErrors(req)
    }
    return problem(404, 'not found')
  } catch (e) {
    if (e instanceof HttpError) return problem(e.status, e.message, e.extra)
    console.error('[api]', e)
    return problem(500, 'internal error')
  }
}
