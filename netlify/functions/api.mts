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
 *   POST /api/admin/login               { username, password } → { token, user }
 *   staff (Authorization: Bearer <token from login>, or ADMIN_PASSWORD = built-in admin),
 *   each behind a permission of the user's role (ROLE_PERMISSIONS):
 *   GET  /api/admin/me, POST /api/admin/me/password
 *   GET  /api/admin/submissions, POST /api/admin/submissions/{id}/review,
 *   GET|POST /api/admin/links, GET|POST /api/admin/subscriptions, GET /api/admin/client-errors,
 *   GET|POST /api/admin/settings, POST /api/admin/settings/program, GET|POST /api/admin/users,
 *   POST /api/admin/users/{id}, GET|POST /api/admin/final-requests, GET /api/admin/manager[?org=id],
 *   GET|POST /api/admin/orgs, POST /api/admin/orgs/{id}
 *
 * Errors are { title: code }: link_invalid (404), link_expired (410, canRenew),
 * subscription_not_found (404), meter_code_required / meter_mismatch /
 * meter_not_registered (422), already_submitted (409, with the receipt),
 * reading_out_of_range (422), service_unavailable (403, reason: the organization's
 * plan state), plan_inactive (403, manager of an organization whose plan is not
 * running), forbidden (403), …
 *
 * Organizations («حساب مدیریتی»): a subscriber may belong to one; its plan
 * (starts_at → ends_at, reading_limit) decides whether its subscribers can
 * submit and whether its managers' dashboard is open. A manager bound to an
 * organization sees only its subscribers (and, if set, only some districts);
 * staff not bound to one see everything (or one organization with ?org=).
 *
 * Rules: links carry a random 10-character token (no subscription number in
 * the URL); a photo is accepted only with the QR code of the subscription's own
 * meter; one standing reading per subscription and period and retried requests
 * never duplicate — both enforced by unique indexes. A reading whose
 * consumption since the previous reading is outside the allowed range
 * (app_settings) is refused, unless the previous reading is zero (new meter),
 * and logged in blocked_readings. Approving a reading makes it the
 * subscription's previous reading.
 *
 * Periods follow the Persian calendar (Iran time) and each subscriber type's
 * cycle in app_settings: 30 days = a month (1405-09), 15 = half a month
 * (1405-09-1 / 1405-09-2), 60 = two months (1405-B5). A final reading for a
 * subscriber moving out has its own period, F-{request id}.
 *
 * Settings (environment variables): ADMIN_PASSWORD, PUBLIC_BASE_URL (default:
 * this site's URL), LINK_LIFETIME_DAYS (14). No SMS provider yet: SMS texts
 * are logged and listed for staff.
 */
import { createHash, createHmac, pbkdf2Sync, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto'
import { getStore } from '@netlify/blobs'
import { getDatabase } from '@netlify/database'
import type { Config } from '@netlify/functions'

export const config: Config = { path: '/api/*' }

const db = getDatabase()
const photos = () => getStore('meter-photos')

const env = (name: string) => Netlify.env.get(name) ?? undefined
const LINK_LIFETIME_DAYS = Number(env('LINK_LIFETIME_DAYS')) || 14
const RENEW_COOLDOWN_MS = 10 * 60 * 1000
const TOKEN_LENGTH = 10
const TOKEN_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
const MAX_PHOTO_BYTES = 5 * 1024 * 1024
const PHOTO_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const PHOTO_LINK_TTL = 6 * 3600
const SMS_TEMPLATE = 'مشترک گرامی، لطفاً برای ثبت کنتورخوانی آب خود، لینک اختصاصی زیر را باز کنید:\n{url}\n\nYOOZMETERS'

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

// ---------------------------------------------------------------- reading periods

const FA_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']
const faNum = (n: number | string) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
const JALALI = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' })
/** Iran time (no daylight saving since 2022). */
const IRAN_OFFSET_MS = 3.5 * 3600e3
const CYCLE_DAYS = [15, 30, 60]

function jalali(at: Date) {
  const parts = JALALI.formatToParts(new Date(at.getTime() + IRAN_OFFSET_MS))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return { y: get('year'), m: get('month'), d: get('day') }
}

const faDate = (at: Date) => {
  const { y, m, d } = jalali(at)
  return `${faNum(d)} ${FA_MONTHS[m - 1]} ${faNum(y)}`
}

function periodKey(cycleDays: number, at: Date) {
  const { y, m, d } = jalali(at)
  const mm = String(m).padStart(2, '0')
  if (cycleDays === 15) return { code: `${y}-${mm}-${d <= 15 ? 1 : 2}`, label: `${d <= 15 ? 'نیمه اول' : 'نیمه دوم'} ${FA_MONTHS[m - 1]} ${faNum(y)}` }
  if (cycleDays === 60) {
    const first = m % 2 ? m : m - 1
    return { code: `${y}-B${(first + 1) / 2}`, label: `${FA_MONTHS[first - 1]} و ${FA_MONTHS[first]} ${faNum(y)}` }
  }
  return { code: `${y}-${mm}`, label: `${FA_MONTHS[m - 1]} ${faNum(y)}` }
}

type Period = { code: string; label: string; deadline: string; cycleDays: number }

/** The period open at `at` for a cycle of `cycleDays`; deadline = its last day. */
function periodFor(cycleDays: number, at = new Date()): Period {
  const key = periodKey(cycleDays, at)
  let last = at
  for (let i = 1; i <= 62; i++) {
    const next = new Date(at.getTime() + i * 864e5)
    if (periodKey(cycleDays, next).code !== key.code) break
    last = next
  }
  return { ...key, deadline: faDate(last), cycleDays }
}

function cycleDaysByType(s: SettingsRow): Record<string, number> {
  try {
    const parsed = JSON.parse(s.cycle_days_by_type || '{}') as Record<string, unknown>
    return Object.fromEntries(Object.entries(parsed).filter((e): e is [string, number] => CYCLE_DAYS.includes(e[1] as number)))
  } catch {
    return {}
  }
}

/** The period a subscription of this type is in now. */
const currentPeriod = (type: string, s: SettingsRow) => periodFor(cycleDaysByType(s)[type] ?? s.default_cycle_days ?? 30)

const FINAL_LABEL = 'کنتورخوانی پایانی (تخلیه واحد)'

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

type LinkRow = {
  token: string
  subscription_id: string
  period_code: string
  period_label: string | null
  purpose: 'cycle' | 'final'
  expires_at: Date
  revoked_at: Date | null
  sent_at: Date | null
  opened_at: Date | null
  renew_requested_at: Date | null
  created_at: Date
}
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
  org_id: string | number | null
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

/** The period a link is for: a cycle link, the subscription's current period; a final link, its own. */
function linkPeriod(link: LinkRow, sub: SubscriptionRow | null, s: SettingsRow): Period | null {
  if (link.purpose === 'final') return { code: link.period_code, label: link.period_label ?? FINAL_LABEL, deadline: faDate(new Date(link.expires_at)), cycleDays: 0 }
  return sub ? currentPeriod(sub.type, s) : null
}

/** The link must be usable; otherwise throws the matching error. A cycle link works only in its own period. */
async function requireActive(token: string) {
  const link = await findLink(token)
  if (!link || link.revoked_at) throw new HttpError(404, 'link_invalid')
  const sub = await findSubscription(link.subscription_id)
  const period = linkPeriod(link, sub, sub ? await settingsForSub(sub) : await loadSettings())
  if (new Date(link.expires_at).getTime() <= Date.now() || (period && link.period_code !== period.code)) {
    throw new HttpError(410, 'link_expired', { canRenew: !!sub?.phone })
  }
  if (!sub || !period) throw new HttpError(404, 'subscription_not_found')
  await requireService(sub, period.code)
  return { link, sub, period }
}

/**
 * A new link, replacing the subscription's earlier ones of the same purpose:
 * for the current period, or (final) for a final-reading request's period.
 */
async function issueLink(sub: SubscriptionRow, final?: { periodCode: string }) {
  const purpose = final ? 'final' : 'cycle'
  const period = final ? { code: final.periodCode, label: FINAL_LABEL } : currentPeriod(sub.type, await settingsForSub(sub))
  await db.sql`UPDATE reading_links SET revoked_at = NOW() WHERE subscription_id = ${sub.id} AND purpose = ${purpose} AND revoked_at IS NULL`
  const token = newToken()
  const expires = new Date(Date.now() + LINK_LIFETIME_DAYS * 864e5)
  await db.sql`
    INSERT INTO reading_links (token, subscription_id, period_code, period_label, purpose, expires_at)
    VALUES (${token}, ${sub.id}, ${period.code}, ${period.label}, ${purpose}, ${expires})`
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

// ---------------------------------------------------------------- reading rules

type SettingsRow = {
  min_consumption: number | null
  max_consumption: number | null
  high_usage_m3: number
  default_cycle_days: number
  /** JSON { "<subscriber type>": 15 | 30 | 60 } */
  cycle_days_by_type: string
  field_reading_cost: number | null
  digital_reading_cost: number | null
  updated_at: Date
  updated_by: string | null
}
const DEFAULT_SETTINGS: SettingsRow = {
  min_consumption: 0,
  max_consumption: 200,
  high_usage_m3: 60,
  default_cycle_days: 30,
  cycle_days_by_type: '{}',
  field_reading_cost: null,
  digital_reading_cost: null,
  updated_at: new Date(0),
  updated_by: null,
}

async function loadSettings(): Promise<SettingsRow> {
  const [row] = await db.sql<SettingsRow>`SELECT * FROM app_settings WHERE id = 1`
  return row ?? DEFAULT_SETTINGS
}

const settingsJson = (s: SettingsRow) => ({
  minConsumption: s.min_consumption,
  maxConsumption: s.max_consumption,
  highUsageM3: s.high_usage_m3,
  defaultCycleDays: s.default_cycle_days ?? 30,
  cycleDaysByType: cycleDaysByType(s),
  fieldReadingCost: s.field_reading_cost,
  digitalReadingCost: s.digital_reading_cost,
  updatedAt: s.updated_at && new Date(s.updated_at).getTime() > 0 ? iso(s.updated_at) : null,
  updatedBy: s.updated_by,
})

/**
 * m³ used since the previous reading; a lower reading counts as a rollover
 * only when the subscriber confirmed it (otherwise negative). null = nothing
 * to compare with: no previous reading, or it is zero (a new meter).
 */
function consumptionSince(previous: string | null, reading: string, digits: number, rollover: boolean): number | null {
  if (previous == null || !/^\d+$/.test(previous)) return null
  const prev = Number(previous)
  if (prev === 0) return null
  const cur = Number(reading)
  if (cur >= prev) return cur - prev
  return rollover ? 10 ** digits - prev + cur : cur - prev
}

/**
 * «شرط جلوگیری»: the consumption must be inside the allowed range (skipped when the previous reading is zero).
 * Returns null when it is, else what was refused (to log).
 */
async function outsideAllowedRange(sub: SubscriptionRow, reading: string, rollover: boolean) {
  const used = consumptionSince(sub.previous_reading, reading, sub.meter_digits, rollover)
  if (used === null) return null
  const s = await loadSettings()
  const ok = used >= 0 && (s.min_consumption == null || used >= s.min_consumption) && (s.max_consumption == null || used <= s.max_consumption)
  return ok ? null : { used, min: s.min_consumption, max: s.max_consumption }
}

/** A reading typed by staff, made `digits` long: '0' → '0000'. null when it doesn't fit. */
function normalizeReading(value: string, digits: number): string | null {
  const v = value.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).trim()
  if (!/^\d+$/.test(v)) return null
  const n = v.replace(/^0+/, '')
  return n.length > digits ? null : n.padStart(digits, '0')
}

// ---------------------------------------------------------------- organizations

type OrgRow = {
  id: string | number
  name: string
  starts_at: Date
  ends_at: Date
  reading_limit: number | null
  active: boolean
  note: string | null
  /** The organization's own reading cycles and costs; default_cycle_days NULL = app_settings'. */
  default_cycle_days: number | null
  cycle_days_by_type: string | null
  field_reading_cost: number | null
  digital_reading_cost: number | null
  created_at: Date
}
type OrgState = 'active' | 'not_started' | 'expired' | 'limit_reached' | 'suspended'

async function findOrg(id: number | string | null | undefined) {
  if (id == null) return null
  const [row] = await db.sql<OrgRow>`SELECT * FROM organizations WHERE id = ${Number(id)}`
  return row ?? null
}

async function allOrgs() {
  return new Map((await db.sql<OrgRow>`SELECT * FROM organizations`).map((o) => [Number(o.id), o]))
}

/**
 * Readings counted against each organization's plan (or only `orgId`'s): one
 * per subscription and period, submitted while the plan runs.
 */
async function readingsUsed(orgId: number | null = null): Promise<Map<number, number>> {
  const rows = await db.sql<{ org_id: string | number; used: number }>`
    SELECT o.id AS org_id, COUNT(DISTINCT s.subscription_id || '|' || s.period_code)::int AS used
    FROM organizations o
    JOIN subscriptions u ON u.org_id = o.id
    JOIN submissions s ON s.subscription_id = u.id AND s.submitted_at >= o.starts_at AND s.submitted_at < o.ends_at
    WHERE (${orgId}::bigint IS NULL OR o.id = ${orgId}::bigint)
    GROUP BY o.id`
  return new Map(rows.map((r) => [Number(r.org_id), r.used]))
}

function orgState(o: OrgRow, used: number): OrgState {
  if (!o.active) return 'suspended'
  const now = Date.now()
  if (now < new Date(o.starts_at).getTime()) return 'not_started'
  if (now >= new Date(o.ends_at).getTime()) return 'expired'
  if (o.reading_limit != null && used >= o.reading_limit) return 'limit_reached'
  return 'active'
}

const orgPlanJson = (o: OrgRow, used: number) => ({
  id: Number(o.id),
  name: o.name,
  startsAt: iso(o.starts_at),
  endsAt: iso(o.ends_at),
  readingLimit: o.reading_limit,
  readingsUsed: used,
  state: orgState(o, used),
})

async function orgPlan(id: number | null) {
  const o = await findOrg(id)
  if (!o) return null
  return orgPlanJson(o, (await readingsUsed(Number(o.id))).get(Number(o.id)) ?? 0)
}

/** The rules for an organization's subscribers: its own reading cycles and costs once it saved them. */
function withOrg(s: SettingsRow, o: OrgRow | null | undefined): SettingsRow {
  if (!o || o.default_cycle_days == null) return s
  return {
    ...s,
    default_cycle_days: o.default_cycle_days,
    cycle_days_by_type: o.cycle_days_by_type ?? '{}',
    field_reading_cost: o.field_reading_cost,
    digital_reading_cost: o.digital_reading_cost,
  }
}

async function settingsForSub(sub: SubscriptionRow) {
  const s = await loadSettings()
  return sub.org_id == null ? s : withOrg(s, await findOrg(sub.org_id))
}

/**
 * The subscriber's organization must allow the reading: its plan is running,
 * and readings are left (or this subscription's reading of the period was
 * already counted, e.g. sent again after a rejection).
 */
async function requireService(sub: SubscriptionRow, periodCode: string) {
  const o = sub.org_id == null ? null : await findOrg(sub.org_id)
  if (!o) return
  const state = orgState(o, (await readingsUsed(Number(o.id))).get(Number(o.id)) ?? 0)
  if (state === 'active') return
  if (state === 'limit_reached') {
    const [counted] = await db.sql<{ n: number }>`
      SELECT 1 AS n FROM submissions WHERE subscription_id = ${sub.id} AND period_code = ${periodCode}
        AND submitted_at >= ${o.starts_at} AND submitted_at < ${o.ends_at} LIMIT 1`
    if (counted) return
  }
  throw new HttpError(403, 'service_unavailable', { reason: state })
}

async function listOrgs() {
  const orgs = await db.sql<OrgRow>`SELECT * FROM organizations ORDER BY created_at`
  const used = await readingsUsed()
  type Count = { org_id: string | number; n: number }
  const byOrg = (rows: Count[]) => new Map(rows.map((r) => [Number(r.org_id), r.n]))
  const subs = byOrg(await db.sql<Count>`SELECT org_id, COUNT(*)::int AS n FROM subscriptions WHERE org_id IS NOT NULL GROUP BY org_id`)
  const managers = byOrg(await db.sql<Count>`SELECT org_id, COUNT(*)::int AS n FROM staff_users WHERE org_id IS NOT NULL AND active GROUP BY org_id`)
  return orgs.map((o) => {
    const id = Number(o.id)
    return { ...orgPlanJson(o, used.get(id) ?? 0), active: o.active, note: o.note, createdAt: iso(o.created_at), subscribers: subs.get(id) ?? 0, managers: managers.get(id) ?? 0 }
  })
}

/** Creates (no id) or updates an organization: name, plan dates, reading limit, active, note. */
async function saveOrg(req: Request, id?: number) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const name = typeof body?.name === 'string' ? body.name.trim().slice(0, 80) : ''
  if (!name) throw new HttpError(400, 'org_name_required')
  const date = (v: unknown) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v) : null)
  const startsAt = date(body?.startsAt)
  const endsAt = date(body?.endsAt)
  if (!startsAt || !endsAt || endsAt <= startsAt) throw new HttpError(400, 'org_dates_invalid')
  const limit = body?.readingLimit
  if (limit !== null && limit !== undefined && !(Number.isInteger(limit) && (limit as number) >= 0 && (limit as number) <= 1e9)) throw new HttpError(400, 'org_limit_invalid')
  const active = body?.active === undefined ? true : body.active
  if (typeof active !== 'boolean') throw new HttpError(400, 'active_invalid')
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 300) : null
  const readingLimit = (limit as number | null | undefined) ?? null
  if (id === undefined) {
    const [row] = await db.sql<OrgRow>`
      INSERT INTO organizations (name, starts_at, ends_at, reading_limit, active, note)
      VALUES (${name}, ${startsAt}, ${endsAt}, ${readingLimit}, ${active}, ${note}) RETURNING *`
    return json((await listOrgs()).find((o) => o.id === Number(row.id)), 201)
  }
  const [row] = await db.sql<OrgRow>`
    UPDATE organizations SET name = ${name}, starts_at = ${startsAt}, ends_at = ${endsAt}, reading_limit = ${readingLimit},
      active = ${active}, note = ${note}
    WHERE id = ${id} RETURNING *`
  if (!row) throw new HttpError(404, 'org_not_found')
  return json((await listOrgs()).find((o) => o.id === id))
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

async function standing(subscriptionId: string, periodCode: string) {
  const [row] = await db.sql<SubmissionRow>`
    SELECT * FROM submissions WHERE subscription_id = ${subscriptionId} AND period_code = ${periodCode} AND NOT superseded
    ORDER BY submitted_at DESC LIMIT 1`
  return row ?? null
}

async function getSession(token: string) {
  const { link, sub, period } = await requireActive(token)
  const done = await standing(sub.id, period.code)
  const [meter] = await db.sql<{ n: number }>`SELECT 1 AS n FROM meters WHERE subscription_id = ${sub.id} LIMIT 1`
  if (!link.opened_at) await db.sql`UPDATE reading_links SET opened_at = NOW() WHERE token = ${link.token} AND opened_at IS NULL`
  return json({
    subscription: {
      id: sub.id,
      address: sub.address,
      utilityName: sub.utility_name,
      type: sub.type,
      period: { label: period.label, code: period.code },
      status: done ? 'submitted' : 'pending',
      deadline: period.deadline,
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
  // A final reading's link is renewed for the same request (unless it was cancelled meanwhile).
  let final: { periodCode: string } | undefined
  if (link.purpose === 'final') {
    const [request] = await db.sql<{ id: string }>`
      SELECT id FROM final_requests WHERE link_token = ${link.token} AND cancelled_at IS NULL`
    if (!request) throw new HttpError(404, 'link_invalid')
    final = { periodCode: link.period_code }
  }
  const fresh = await issueLink(sub, final)
  if (final) await db.sql`UPDATE final_requests SET link_token = ${fresh.token}, sent_at = NOW() WHERE link_token = ${link.token}`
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
  const { link, sub, period } = await requireActive(token)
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

  const done = await standing(sub.id, period.code)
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
    VALUES (${id}, ${sub.id}, ${link.token}, ${period.code}, ${clientId}, ${id}, ${file.type}, ${file.size}, ${sha},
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
  const { link, sub, period } = await requireActive(token)
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const key = typeof body?.idempotencyKey === 'string' ? body.idempotencyKey.trim() : ''
  if (key.length < 8 || key.length > 64) throw new HttpError(400, 'idempotency_key_required')

  // The same confirmation sent again (e.g. after a dropped connection): the same receipt.
  const [repeat] = await db.sql<SubmissionRow>`SELECT * FROM submissions WHERE idempotency_key = ${key}`
  if (repeat) return repeat.subscription_id === sub.id ? json(receipt(repeat)) : problem(409, 'idempotency_key_reused')

  const reading = typeof body?.reading === 'string' ? body.reading.trim() : ''
  if (reading.length !== sub.meter_digits || !/^\d+$/.test(reading)) throw new HttpError(400, 'reading_invalid')
  const rollover = body?.rolloverAcknowledged === true
  const [photo] = await db.sql<PhotoRow>`SELECT * FROM photos WHERE id = ${String(body?.photoId ?? '')}`
  if (!photo || photo.subscription_id !== sub.id || photo.period_code !== period.code) throw new HttpError(400, 'photo_invalid')
  const refused = await outsideAllowedRange(sub, reading, rollover)
  if (refused) {
    await db.sql`
      INSERT INTO blocked_readings (subscription_id, period_code, reading, previous_reading, digits, consumption, min_consumption, max_consumption, photo_id)
      VALUES (${sub.id}, ${period.code}, ${reading}, ${sub.previous_reading}, ${sub.meter_digits}, ${refused.used}, ${refused.min}, ${refused.max}, ${photo.id})`
    throw new HttpError(422, 'reading_out_of_range')
  }

  const done = await standing(sub.id, period.code)
  if (done) throw new HttpError(409, 'already_submitted', { receipt: receipt(done) })

  const id = `U-${randomUUID()}`
  const tracking = `YZ-${period.code.replaceAll('-', '')}-${randomInt(100000, 1000000)}`
  try {
    await db.sql`
      INSERT INTO submissions (
        id, subscription_id, address, district, type, period_code, period_label, captured_at, digits, previous_reading, history,
        photo_key, photo_type, photo_id, link_token, ocr_reading, ocr_confidence, ocr_engine, entry, reading,
        rollover_acknowledged, tracking_code, meter_serial, meter_verified, idempotency_key
      ) VALUES (
        ${id}, ${sub.id}, ${sub.address}, ${sub.district ?? '—'}, ${sub.type}, ${period.code}, ${period.label}, ${photo.captured_at},
        ${sub.meter_digits}, ${sub.previous_reading}, ${sub.history ?? []}, ${photo.blob_key}, ${photo.content_type}, ${photo.id}, ${link.token},
        ${photo.ocr_reading}, ${photo.ocr_confidence}, ${photo.ocr_engine}, ${body?.entry === 'auto' ? 'auto' : 'manual'}, ${reading},
        ${rollover}, ${tracking}, ${photo.meter_serial}, ${true}, ${key}
      )`
  } catch (e) {
    // Two confirmations at once: the database keeps one.
    if (isUniqueViolation(e, 'submissions_idempotency_key')) {
      const [row] = await db.sql<SubmissionRow>`SELECT * FROM submissions WHERE idempotency_key = ${key}`
      if (row) return json(receipt(row))
    }
    if (isUniqueViolation(e, 'submissions_one_per_period')) {
      const now = await standing(sub.id, period.code)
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

type Role = 'admin' | 'reviewer' | 'operator' | 'viewer' | 'manager'
type Permission =
  | 'dashboard'
  | 'readings.view'
  | 'readings.review'
  | 'subscribers.view'
  | 'subscribers.manage'
  | 'links.manage'
  | 'settings.manage'
  | 'users.manage'
  | 'manager.view'
  | 'program.manage'
  | 'final.request'
  | 'orgs.manage'

/**
 * What each role may do. Same table in the ASP.NET Core backend and the admin panel.
 * manager: the manager dashboard only (verified readings, no addresses or phone numbers),
 * reading cycles and costs, and final-reading requests.
 */
const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: [
    'dashboard', 'readings.view', 'readings.review', 'subscribers.view', 'subscribers.manage', 'links.manage', 'settings.manage', 'users.manage',
    'manager.view', 'program.manage', 'final.request', 'orgs.manage',
  ],
  reviewer: ['dashboard', 'readings.view', 'readings.review', 'subscribers.view'],
  operator: ['dashboard', 'readings.view', 'subscribers.view', 'subscribers.manage', 'links.manage', 'final.request'],
  viewer: ['dashboard', 'readings.view', 'subscribers.view'],
  manager: ['manager.view', 'program.manage', 'final.request'],
}
const ROLES = Object.keys(ROLE_PERMISSIONS) as Role[]
const TOKEN_TTL_S = 12 * 3600
const PBKDF2_ITERATIONS = 120_000

type StaffRow = {
  id: string | number
  username: string
  display_name: string
  password_hash: string
  role: Role
  active: boolean
  token_version: number
  created_at: Date
  last_login_at: Date | null
  org_id: string | number | null
  districts: string[] | null
}
/**
 * The signed-in staff member. id 0 = the built-in admin (ADMIN_PASSWORD).
 * orgId: the organization a manager belongs to (null = everything); districts: only these of it (empty = all).
 */
type Staff = { id: number; username: string; displayName: string; role: Role; orgId: number | null; districts: string[] }
const BUILTIN_ADMIN: Staff = { id: 0, username: 'admin', displayName: 'مدیر سیستم', role: 'admin', orgId: null, districts: [] }

const signingKey = () => env('SIGNING_KEY') ?? env('ADMIN_PASSWORD') ?? null
const sameText = (a: string, b: string) => {
  const x = Buffer.from(a)
  const y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

function hashPassword(password: string): string {
  const salt = randomBytes(16)
  const hash = pbkdf2Sync(password, salt, PBKDF2_ITERATIONS, 32, 'sha256')
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${salt.toString('base64')}$${hash.toString('base64')}`
}

function verifyPassword(password: string, stored: string): boolean {
  const [scheme, iter, salt, hash] = stored.split('$')
  if (scheme !== 'pbkdf2-sha256' || !salt || !hash) return false
  const expected = Buffer.from(hash, 'base64')
  const actual = pbkdf2Sync(password, Buffer.from(salt, 'base64'), Number(iter), expected.length, 'sha256')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}

/** «payload.signature», both base64url; payload = { u: user id, v: token version, e: expiry (s) }. */
function issueStaffToken(userId: number, version: number): string {
  const payload = Buffer.from(JSON.stringify({ u: userId, v: version, e: Math.floor(Date.now() / 1000) + TOKEN_TTL_S })).toString('base64url')
  return `${payload}.${createHmac('sha256', `staff:${signingKey()}`).update(payload).digest('base64url')}`
}

function readStaffToken(token: string): { u: number; v: number } | null {
  const [payload, sig] = token.split('.')
  if (!payload || !sig) return null
  const expected = createHmac('sha256', `staff:${signingKey()}`).update(payload).digest('base64url')
  if (!sameText(sig, expected)) return null
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString()) as { u?: unknown; v?: unknown; e?: unknown }
    if (typeof p.u !== 'number' || typeof p.v !== 'number' || typeof p.e !== 'number' || p.e <= Date.now() / 1000) return null
    return { u: p.u, v: p.v }
  } catch {
    return null
  }
}

const staffOf = (u: StaffRow): Staff => ({
  id: Number(u.id),
  username: u.username,
  displayName: u.display_name,
  role: u.role,
  orgId: u.org_id == null ? null : Number(u.org_id),
  districts: u.districts ?? [],
})

/** The staff member behind the request (401 otherwise), who must hold `permission` (403 otherwise). */
async function requireStaff(req: Request, permission?: Permission): Promise<Staff> {
  if (!signingKey()) throw new HttpError(503, 'admin access is not configured (set ADMIN_PASSWORD)')
  const given = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').trim()
  let staff: Staff | null = null
  const password = env('ADMIN_PASSWORD')
  if (given && password && sameText(given, password)) staff = BUILTIN_ADMIN
  else {
    const t = given ? readStaffToken(given) : null
    if (t && t.u === 0 && password) staff = BUILTIN_ADMIN
    else if (t && t.u > 0) {
      const [u] = await db.sql<StaffRow>`SELECT * FROM staff_users WHERE id = ${t.u}`
      if (u && u.active && u.token_version === t.v) staff = staffOf(u)
    }
  }
  if (!staff) throw new HttpError(401, 'unauthorized')
  if (permission && !ROLE_PERMISSIONS[staff.role].includes(permission)) throw new HttpError(403, 'forbidden')
  return staff
}

const meJson = async (s: Staff) => ({ ...s, builtIn: s.id === 0, permissions: ROLE_PERMISSIONS[s.role], org: await orgPlan(s.orgId) })

async function login(req: Request) {
  if (!signingKey()) throw new HttpError(503, 'admin access is not configured (set ADMIN_PASSWORD)')
  const body = (await req.json().catch(() => null)) as { username?: unknown; password?: unknown } | null
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  if (!username || !password || password.length > 200) throw new HttpError(401, 'invalid_credentials')
  const [u] = await db.sql<StaffRow>`SELECT * FROM staff_users WHERE username = ${username}`
  if (u) {
    if (!u.active || !verifyPassword(password, u.password_hash)) throw new HttpError(401, 'invalid_credentials')
    await db.sql`UPDATE staff_users SET last_login_at = NOW() WHERE id = ${u.id}`
    return json({ token: issueStaffToken(Number(u.id), u.token_version), user: await meJson(staffOf(u)) })
  }
  const builtIn = env('ADMIN_PASSWORD')
  if (username === BUILTIN_ADMIN.username && builtIn && sameText(password, builtIn)) {
    return json({ token: issueStaffToken(0, 0), user: await meJson(BUILTIN_ADMIN) })
  }
  throw new HttpError(401, 'invalid_credentials')
}

async function changeOwnPassword(req: Request, me: Staff) {
  if (me.id === 0) throw new HttpError(400, 'builtin_admin')
  const body = (await req.json().catch(() => null)) as { currentPassword?: unknown; newPassword?: unknown } | null
  const next = typeof body?.newPassword === 'string' ? body.newPassword : ''
  if (next.length < 8 || next.length > 200) throw new HttpError(400, 'password_too_short')
  const [u] = await db.sql<StaffRow>`SELECT * FROM staff_users WHERE id = ${me.id}`
  if (!u || typeof body?.currentPassword !== 'string' || !verifyPassword(body.currentPassword, u.password_hash)) throw new HttpError(400, 'wrong_password')
  const [row] = await db.sql<StaffRow>`
    UPDATE staff_users SET password_hash = ${hashPassword(next)}, token_version = token_version + 1 WHERE id = ${me.id} RETURNING *`
  return json({ token: issueStaffToken(Number(row.id), row.token_version) })
}

const userJson = (u: StaffRow) => ({
  id: Number(u.id),
  username: u.username,
  displayName: u.display_name,
  role: u.role,
  active: u.active,
  createdAt: iso(u.created_at),
  lastLoginAt: u.last_login_at ? iso(u.last_login_at) : null,
  orgId: u.org_id == null ? null : Number(u.org_id),
  districts: u.districts ?? [],
})

/** A manager's organization and districts from the request (others: none). */
async function orgAndDistricts(body: Record<string, unknown> | null, role: Role, current: { orgId: number | null; districts: string[] } = { orgId: null, districts: [] }) {
  let { orgId, districts } = current
  if (body?.orgId !== undefined) {
    if (body.orgId === null) orgId = null
    else if (!Number.isInteger(body.orgId) || !(await findOrg(body.orgId as number))) throw new HttpError(400, 'org_invalid')
    else orgId = body.orgId as number
  }
  if (body?.districts !== undefined) {
    const list = body.districts
    if (!Array.isArray(list) || list.length > 50 || list.some((d) => typeof d !== 'string' || !d.trim() || d.length > 40)) throw new HttpError(400, 'districts_invalid')
    districts = [...new Set(list.map((d: string) => d.trim()))]
  }
  return role === 'manager' ? { orgId, districts } : { orgId: null, districts: [] as string[] }
}

async function listUsers() {
  return json((await db.sql<StaffRow>`SELECT * FROM staff_users ORDER BY created_at`).map(userJson))
}

async function createUser(req: Request) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const username = typeof body?.username === 'string' ? body.username.trim().toLowerCase() : ''
  const displayName = typeof body?.displayName === 'string' ? body.displayName.trim().slice(0, 80) : ''
  const password = typeof body?.password === 'string' ? body.password : ''
  const role = body?.role as Role
  if (!/^[a-z0-9._-]{3,32}$/.test(username) || username === BUILTIN_ADMIN.username) throw new HttpError(400, 'username_invalid')
  if (!displayName) throw new HttpError(400, 'display_name_required')
  if (password.length < 8 || password.length > 200) throw new HttpError(400, 'password_too_short')
  if (!ROLES.includes(role)) throw new HttpError(400, 'role_invalid')
  const [taken] = await db.sql<{ id: number }>`SELECT id FROM staff_users WHERE username = ${username}`
  if (taken) throw new HttpError(409, 'username_taken')
  const scope = await orgAndDistricts(body, role)
  const [row] = await db.sql<StaffRow>`
    INSERT INTO staff_users (username, display_name, password_hash, role, org_id, districts)
    VALUES (${username}, ${displayName}, ${hashPassword(password)}, ${role}, ${scope.orgId}, ${scope.districts}) RETURNING *`
  return json(userJson(row), 201)
}

async function updateUser(req: Request, id: number, me: Staff) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const [u] = await db.sql<StaffRow>`SELECT * FROM staff_users WHERE id = ${id}`
  if (!u) throw new HttpError(404, 'user_not_found')
  const self = me.id === id
  if (body?.role !== undefined) {
    if (!ROLES.includes(body.role as Role)) throw new HttpError(400, 'role_invalid')
    if (self && body.role !== u.role) throw new HttpError(400, 'cannot_change_self')
    u.role = body.role as Role
  }
  if (body?.active !== undefined) {
    if (typeof body.active !== 'boolean') throw new HttpError(400, 'active_invalid')
    if (self && !body.active) throw new HttpError(400, 'cannot_change_self')
    u.active = body.active
  }
  if (body?.displayName !== undefined) {
    const name = typeof body.displayName === 'string' ? body.displayName.trim().slice(0, 80) : ''
    if (!name) throw new HttpError(400, 'display_name_required')
    u.display_name = name
  }
  const scope = await orgAndDistricts(body, u.role, { orgId: u.org_id == null ? null : Number(u.org_id), districts: u.districts ?? [] })
  let hash = u.password_hash
  let bump = !u.active
  if (body?.password !== undefined && body.password !== '') {
    if (typeof body.password !== 'string' || body.password.length < 8 || body.password.length > 200) throw new HttpError(400, 'password_too_short')
    hash = hashPassword(body.password)
    bump = true
  }
  const [row] = await db.sql<StaffRow>`
    UPDATE staff_users SET role = ${u.role}, active = ${u.active}, display_name = ${u.display_name}, password_hash = ${hash},
      org_id = ${scope.orgId}, districts = ${scope.districts}, token_version = token_version + ${bump ? 1 : 0}
    WHERE id = ${id} RETURNING *`
  return json(userJson(row))
}

async function saveSettings(req: Request, me: Staff) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const limit = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 1e6 ? (v as number) : NaN)
  const min = limit(body?.minConsumption)
  const max = limit(body?.maxConsumption)
  const high = body?.highUsageM3
  if (Number.isNaN(min) || Number.isNaN(max)) throw new HttpError(400, 'limit_invalid')
  if (min !== null && max !== null && min > max) throw new HttpError(400, 'limit_order')
  if (!Number.isInteger(high) || (high as number) < 1 || (high as number) > 1e6) throw new HttpError(400, 'high_usage_invalid')
  const [row] = await db.sql<SettingsRow>`
    INSERT INTO app_settings (id, min_consumption, max_consumption, high_usage_m3, updated_at, updated_by)
    VALUES (1, ${min}, ${max}, ${high as number}, NOW(), ${me.displayName})
    ON CONFLICT (id) DO UPDATE SET min_consumption = EXCLUDED.min_consumption, max_consumption = EXCLUDED.max_consumption,
      high_usage_m3 = EXCLUDED.high_usage_m3, updated_at = EXCLUDED.updated_at, updated_by = EXCLUDED.updated_by
    RETURNING *`
  return json(settingsJson(row))
}

/** Reading cycles per subscriber type, and the cost of one reading (program.manage). */
async function saveProgramSettings(req: Request, me: Staff) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const def = body?.defaultCycleDays
  if (!CYCLE_DAYS.includes(def as number)) throw new HttpError(400, 'cycle_invalid')
  const byType: Record<string, number> = {}
  const given = body?.cycleDaysByType
  if (given !== undefined && (typeof given !== 'object' || given === null || Array.isArray(given))) throw new HttpError(400, 'cycle_invalid')
  for (const [type, days] of Object.entries((given ?? {}) as Record<string, unknown>)) {
    const name = type.trim().slice(0, 40)
    if (!name || !CYCLE_DAYS.includes(days as number)) throw new HttpError(400, 'cycle_invalid')
    byType[name] = days as number
  }
  if (Object.keys(byType).length > 50) throw new HttpError(400, 'cycle_invalid')
  const cost = (v: unknown) => (v === null || v === undefined || v === '' ? null : Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 2e9 ? (v as number) : NaN)
  const field = cost(body?.fieldReadingCost)
  const digital = cost(body?.digitalReadingCost)
  if (Number.isNaN(field) || Number.isNaN(digital)) throw new HttpError(400, 'cost_invalid')
  // An organization's manager saves their own; staff not bound to one, the given organization's or the defaults.
  let orgId = me.orgId
  if (orgId != null) await requireOpenPlan(me)
  else if (body?.orgId != null) {
    if (!Number.isInteger(body.orgId)) throw new HttpError(400, 'org_invalid')
    orgId = body.orgId as number
  }
  if (orgId != null) {
    const [org] = await db.sql<OrgRow>`
      UPDATE organizations SET default_cycle_days = ${def as number}, cycle_days_by_type = ${JSON.stringify(byType)},
        field_reading_cost = ${field}, digital_reading_cost = ${digital}
      WHERE id = ${orgId} RETURNING *`
    if (!org) throw new HttpError(404, 'org_not_found')
    return json(settingsJson(withOrg(await loadSettings(), org)))
  }
  const [row] = await db.sql<SettingsRow>`
    UPDATE app_settings SET default_cycle_days = ${def as number}, cycle_days_by_type = ${JSON.stringify(byType)},
      field_reading_cost = ${field}, digital_reading_cost = ${digital}, updated_at = NOW(), updated_by = ${me.displayName}
    WHERE id = 1 RETURNING *`
  return json(settingsJson(row ?? (await loadSettings())))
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

async function reviewSubmission(req: Request, id: string, me: Staff) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const status = body?.status
  if (status !== 'pending' && status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'invalid status')
  if (!/^[A-Za-z0-9-]{1,64}$/.test(id)) throw new HttpError(400, 'invalid id')
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
  // The reviewer is whoever is signed in, not what the request says.
  const reviewer = me.displayName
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
  if (status === 'approved') await advancePrevious(id, approvedReading)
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

/**
 * An approved reading becomes the subscription's previous reading (and its
 * consumption joins the history), so the next period is compared with it.
 * Only when the subscription still has the previous reading this one was
 * taken against: approving again, or an older reading, changes nothing.
 */
async function advancePrevious(submissionId: string, approvedReading: string | null) {
  const [s] = await db.sql<SubmissionRow>`SELECT * FROM submissions WHERE id = ${submissionId}`
  if (!s) return
  const value = approvedReading ?? s.reading
  if (value.length !== s.digits) return
  const used = consumptionSince(s.previous_reading, value, s.digits, s.rollover_acknowledged)
  const sub = await findSubscription(s.subscription_id)
  if (!sub || sub.previous_reading !== s.previous_reading || sub.meter_digits !== s.digits) return
  const history = used != null && used >= 0 ? [...(sub.history ?? []), used].slice(-12) : (sub.history ?? [])
  await db.sql`
    UPDATE subscriptions SET previous_reading = ${value}, previous_reading_date = ${s.period_label}, history = ${history}
    WHERE id = ${sub.id} AND previous_reading IS NOT DISTINCT FROM ${s.previous_reading}`
}

async function listLinks() {
  const settings = await loadSettings()
  const orgs = await allOrgs()
  const subs = await db.sql<SubscriptionRow>`SELECT * FROM subscriptions ORDER BY id`
  const links = await db.sql<LinkRow>`SELECT * FROM reading_links WHERE revoked_at IS NULL AND purpose = 'cycle' ORDER BY created_at DESC`
  const submitted = new Set(
    (await db.sql<{ subscription_id: string; period_code: string }>`
      SELECT DISTINCT subscription_id, period_code FROM submissions WHERE NOT superseded`).map((r) => `${r.subscription_id}|${r.period_code}`),
  )
  const byId = new Map<string, LinkRow>()
  for (const l of links) if (!byId.has(l.subscription_id)) byId.set(l.subscription_id, l)
  const serials = new Map<string, string[]>()
  for (const m of await db.sql<{ serial: string; subscription_id: string }>`SELECT serial, subscription_id FROM meters ORDER BY serial`)
    serials.set(m.subscription_id, [...(serials.get(m.subscription_id) ?? []), m.serial])
  return json(
    subs.map((s) => {
      const link = byId.get(s.id)
      const period = currentPeriod(s.type, withOrg(settings, s.org_id == null ? null : orgs.get(Number(s.org_id))))
      const state = !link ? 'none' : new Date(link.expires_at).getTime() <= Date.now() || link.period_code !== period.code ? 'expired' : 'active'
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
        submitted: submitted.has(`${s.id}|${period.code}`),
        periodLabel: period.label,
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
    const settings = await loadSettings()
    const orgs = await allOrgs()
    const active = new Set(
      (await db.sql<{ subscription_id: string; period_code: string }>`
        SELECT subscription_id, period_code FROM reading_links
        WHERE revoked_at IS NULL AND expires_at > NOW() AND purpose = 'cycle'`).map((r) => `${r.subscription_id}|${r.period_code}`),
    )
    subs = subs.filter((s) => !active.has(`${s.id}|${currentPeriod(s.type, withOrg(settings, s.org_id == null ? null : orgs.get(Number(s.org_id)))).code}`))
  }
  const issued = []
  for (const sub of subs) {
    const link = await issueLink(sub)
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

async function listSubscriptions() {
  const subs = await db.sql<SubscriptionRow>`SELECT * FROM subscriptions ORDER BY id`
  const serials = new Map<string, string[]>()
  for (const m of await db.sql<{ serial: string; subscription_id: string }>`SELECT serial, subscription_id FROM meters ORDER BY serial`)
    serials.set(m.subscription_id, [...(serials.get(m.subscription_id) ?? []), m.serial])
  return json(
    subs.map((s) => ({
      id: s.id,
      address: s.address,
      district: s.district,
      type: s.type,
      phone: s.phone,
      previousReading: s.previous_reading,
      previousReadingDate: s.previous_reading_date,
      meterDigits: s.meter_digits,
      history: s.history ?? [],
      meterSerials: serials.get(s.id) ?? [],
      orgId: s.org_id == null ? null : Number(s.org_id),
    })),
  )
}

/**
 * Creates or updates subscriptions (and their meters). meterDigits: 4 or 5;
 * previousReading is zero-padded to it. replaceMeters: the meters listed are
 * the subscription's only ones (others are detached).
 */
async function importSubscriptions(req: Request) {
  const body = (await req.json().catch(() => null)) as Array<Record<string, unknown>> | null
  if (!Array.isArray(body)) throw new HttpError(400, 'array required')
  const bad = body.filter((s) => typeof s.id !== 'string' || !/^\d{8}$/.test(s.id)).map((s) => s.id)
  if (bad.length) throw new HttpError(400, 'id must be 8 digits', { ids: bad })
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : null)

  // Check everything first, so a bad row changes nothing.
  const plans: { item: Record<string, unknown>; existing: SubscriptionRow | null; digits: number; previous: string | null }[] = []
  for (const item of body) {
    const existing = await findSubscription(item.id as string)
    if (item.meterDigits !== undefined && item.meterDigits !== 4 && item.meterDigits !== 5) throw new HttpError(400, 'meter_digits_invalid', { ids: [item.id] })
    const digits = (item.meterDigits as number | undefined) ?? existing?.meter_digits ?? 5
    const given = str(item.previousReading) || null
    const source = given ?? existing?.previous_reading ?? '0'
    const previous = normalizeReading(source, digits)
    if (previous === null) throw new HttpError(400, 'previous_reading_invalid', { ids: [item.id] })
    if (item.orgId !== undefined && item.orgId !== null && (!Number.isInteger(item.orgId) || !(await findOrg(item.orgId as number)))) throw new HttpError(400, 'org_invalid', { ids: [item.id] })
    plans.push({ item, existing, digits, previous })
  }

  let created = 0
  let updated = 0
  const settings = await loadSettings()
  for (const { item, existing, digits, previous } of plans) {
    const id = item.id as string
    if (!existing) {
      // period_* / deadline: legacy columns (the period is worked out per link now).
      const period = currentPeriod(str(item.type) ?? '', settings)
      await db.sql`
        INSERT INTO subscriptions (id, address, utility_name, type, period_label, period_code, deadline, previous_reading, meter_digits, history)
        VALUES (${id}, ${str(item.address) ?? ''}, 'شرکت آب و فاضلاب', ${str(item.type) ?? ''}, ${period.label}, ${period.code}, ${period.deadline},
          ${previous}, ${digits}, '{}')`
      created++
    } else {
      await db.sql`UPDATE subscriptions SET meter_digits = ${digits}, previous_reading = ${previous} WHERE id = ${id}`
      updated++
    }
    if (str(item.address) !== null) await db.sql`UPDATE subscriptions SET address = ${str(item.address)} WHERE id = ${id}`
    if (str(item.type) !== null) await db.sql`UPDATE subscriptions SET type = ${str(item.type)} WHERE id = ${id}`
    if (str(item.district) !== null) await db.sql`UPDATE subscriptions SET district = ${str(item.district) || '—'} WHERE id = ${id}`
    if (str(item.phone) !== null) await db.sql`UPDATE subscriptions SET phone = ${str(item.phone) || null} WHERE id = ${id}`
    if (str(item.previousReadingDate) !== null) await db.sql`UPDATE subscriptions SET previous_reading_date = ${str(item.previousReadingDate) || null} WHERE id = ${id}`
    if (item.orgId !== undefined) await db.sql`UPDATE subscriptions SET org_id = ${(item.orgId as number | null) ?? null} WHERE id = ${id}`
    if (Array.isArray(item.history)) await db.sql`UPDATE subscriptions SET history = ${item.history.filter((n) => Number.isInteger(n))} WHERE id = ${id}`
    const serials = (Array.isArray(item.meterSerials) ? item.meterSerials : []).filter((x): x is string => typeof x === 'string' && !!x.trim()).map((x) => x.trim().slice(0, 64))
    if (item.replaceMeters === true) {
      const keep = await db.sql<{ serial: string }>`SELECT serial FROM meters WHERE subscription_id = ${id}`
      for (const m of keep) if (!serials.includes(m.serial)) await db.sql`DELETE FROM meters WHERE serial = ${m.serial}`
    }
    for (const serial of serials) {
      await db.sql`INSERT INTO meters (serial, subscription_id) VALUES (${serial}, ${id}) ON CONFLICT (serial) DO UPDATE SET subscription_id = EXCLUDED.subscription_id`
    }
  }
  return json({ created, updated })
}

async function listClientErrors(req: Request) {
  const limit = Math.min(1000, Math.max(1, Number(new URL(req.url).searchParams.get('limit')) || 200))
  return json(await db.sql`SELECT * FROM client_errors ORDER BY at DESC LIMIT ${limit}`)
}

// ---------------------------------------------------------------- final readings

type FinalRequestRow = {
  id: string | number
  subscription_id: string
  note: string | null
  requested_by: string
  created_at: Date
  link_token: string | null
  sent_at: Date | null
  cancelled_at: Date | null
}

const finalCode = (id: string | number) => `F-${id}`

/** Final-reading requests, newest first, with where each stands (only `scope`'s subscribers when given). */
async function finalRequestsJson(limit = 500, scope: Scope = NO_SCOPE) {
  const rows = await db.sql<FinalRequestRow & { district: string | null; type: string | null; expires_at: Date | null }>`
    SELECT f.*, s.district, s.type, l.expires_at FROM final_requests f
    LEFT JOIN subscriptions s ON s.id = f.subscription_id
    LEFT JOIN reading_links l ON l.token = f.link_token
    WHERE (${scope.orgId}::bigint IS NULL OR s.org_id = ${scope.orgId}::bigint)
      AND (cardinality(${scope.districts}::text[]) = 0 OR s.district = ANY(${scope.districts}::text[]))
    ORDER BY f.created_at DESC LIMIT ${limit}`
  const codes = rows.map((r) => finalCode(r.id))
  const subs = codes.length
    ? await db.sql<{ period_code: string; reading: string; tracking_code: string; status: string | null; approved_reading: string | null }>`
        SELECT s.period_code, s.reading, s.tracking_code, r.status, r.approved_reading FROM submissions s
        LEFT JOIN reviews r ON r.submission_id = s.id
        WHERE s.period_code = ANY(${codes}) AND NOT s.superseded`
    : []
  const byCode = new Map(subs.map((x) => [x.period_code, x]))
  return rows.map((r) => {
    const sub = byCode.get(finalCode(r.id))
    const expired = !!r.expires_at && new Date(r.expires_at).getTime() <= Date.now()
    const status = r.cancelled_at ? 'cancelled' : sub?.status === 'approved' ? 'verified' : sub ? 'submitted' : expired ? 'expired' : 'waiting'
    return {
      id: Number(r.id),
      subscriptionId: r.subscription_id,
      district: r.district ?? '—',
      type: r.type ?? '',
      note: r.note,
      requestedBy: r.requested_by,
      createdAt: iso(r.created_at),
      sentAt: r.sent_at ? iso(r.sent_at) : null,
      expiresAt: r.expires_at ? iso(r.expires_at) : null,
      url: r.link_token && !r.cancelled_at ? urlFor(r.link_token) : null,
      smsText: r.link_token && !r.cancelled_at ? smsFor(r.link_token) : null,
      status,
      reading: sub ? (sub.approved_reading ?? sub.reading) : null,
      trackingCode: sub?.tracking_code ?? null,
    }
  })
}

/**
 * «ثبت درخواست کنتورخوانی پایانی»: the subscriber is moving out. A link for a
 * reading of its own (period F-{id}) is issued, and sent by SMS when asked.
 * An earlier open request of the subscription is cancelled.
 */
async function createFinalRequest(req: Request, me: Staff) {
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null
  const id = typeof body?.subscriptionId === 'string' ? body.subscriptionId.trim() : ''
  const sub = /^\d{8}$/.test(id) ? await findSubscription(id) : null
  // An organization's manager: only its subscribers (and districts).
  const scope = me.orgId != null ? await requireOpenPlan(me) : NO_SCOPE
  if (!sub || !inScope(sub, scope)) throw new HttpError(404, 'subscription_not_found')
  const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 300) : null
  const open = await db.sql<FinalRequestRow>`SELECT * FROM final_requests WHERE subscription_id = ${id} AND cancelled_at IS NULL`
  for (const r of open) {
    const [done] = await db.sql<{ n: number }>`SELECT 1 AS n FROM submissions WHERE period_code = ${finalCode(r.id)} AND NOT superseded LIMIT 1`
    if (!done) await db.sql`UPDATE final_requests SET cancelled_at = NOW() WHERE id = ${r.id}`
  }
  const [row] = await db.sql<FinalRequestRow>`
    INSERT INTO final_requests (subscription_id, note, requested_by) VALUES (${id}, ${note}, ${me.displayName}) RETURNING *`
  const link = await issueLink(sub, { periodCode: finalCode(row.id) })
  let sent = false
  if (body?.send === true && sub.phone) {
    await sendSms(sub.phone, smsFor(link.token))
    await db.sql`UPDATE reading_links SET sent_at = NOW() WHERE token = ${link.token}`
    sent = true
  }
  await db.sql`UPDATE final_requests SET link_token = ${link.token}, sent_at = ${sent ? new Date() : null} WHERE id = ${row.id}`
  const [json1] = (await finalRequestsJson(50, scope)).filter((r) => r.id === Number(row.id))
  return json({ ...json1, sent, hasPhone: !!sub.phone }, 201)
}

// ---------------------------------------------------------------- manager dashboard

/** Whose data: an organization (and some of its districts), or everything (orgId null, no districts). */
type Scope = { orgId: number | null; districts: string[] }
const NO_SCOPE: Scope = { orgId: null, districts: [] }
const inScope = (sub: SubscriptionRow, scope: Scope) =>
  (scope.orgId == null || Number(sub.org_id) === scope.orgId) && (scope.districts.length === 0 || scope.districts.includes(sub.district))

/** A manager bound to an organization: its plan must be running (or only out of readings). */
async function requireOpenPlan(me: Staff): Promise<Scope> {
  const plan = await orgPlan(me.orgId)
  if (!plan || (plan.state !== 'active' && plan.state !== 'limit_reached')) throw new HttpError(403, 'plan_inactive', { reason: plan?.state ?? 'suspended' })
  return { orgId: plan.id, districts: me.districts }
}

/** The dashboard's scope: the manager's own organization, or (staff not bound to one) ?org=id or everything. */
async function managerScope(me: Staff, req: Request): Promise<Scope> {
  if (me.orgId != null) return requireOpenPlan(me)
  const q = new URL(req.url).searchParams.get('org')
  if (!q) return NO_SCOPE
  if (!/^\d{1,12}$/.test(q) || !(await findOrg(q))) throw new HttpError(404, 'org_not_found')
  return { orgId: Number(q), districts: [] }
}

/**
 * Everything the manager dashboard shows (manager.view): verified (approved)
 * readings only, plus counts per period. No addresses or phone numbers.
 * Only the scope's subscribers (an organization's manager: theirs).
 */
async function managerOverview(me: Staff, req: Request) {
  const scope = await managerScope(me, req)
  const org = await findOrg(scope.orgId)
  const settings = withOrg(await loadSettings(), org)
  const subs = await db.sql<{ id: string; district: string; type: string; meter_digits: number; has_phone: boolean; history: number[]; link_sent: boolean; link_opened: boolean }>`
    SELECT s.id, s.district, s.type, s.meter_digits, s.phone IS NOT NULL AND s.phone <> '' AS has_phone, s.history,
      EXISTS (SELECT 1 FROM reading_links l WHERE l.subscription_id = s.id AND l.sent_at IS NOT NULL) AS link_sent,
      EXISTS (SELECT 1 FROM reading_links l WHERE l.subscription_id = s.id AND l.opened_at IS NOT NULL) AS link_opened
    FROM subscriptions s
    WHERE (${scope.orgId}::bigint IS NULL OR s.org_id = ${scope.orgId}::bigint)
      AND (cardinality(${scope.districts}::text[]) = 0 OR s.district = ANY(${scope.districts}::text[]))
    ORDER BY s.id`
  // Everything, or only these subscriptions.
  const all = scope.orgId == null && scope.districts.length === 0
  const ids = all ? [] : subs.map((s) => s.id)
  const readings = await db.sql<SubmissionRow & { approved_reading: string | null; reviewed_at: Date }>`
    SELECT s.*, r.approved_reading, r.reviewed_at FROM submissions s JOIN reviews r ON r.submission_id = s.id
    WHERE r.status = 'approved' AND (${all} OR s.subscription_id = ANY(${ids}::text[]))
    ORDER BY s.submitted_at DESC LIMIT 5000`
  const submissionCounts = await db.sql<{ period_code: string; period_label: string; submitted: number; approved: number; rejected: number }>`
    SELECT s.period_code, MAX(s.period_label) AS period_label,
      COUNT(DISTINCT s.subscription_id)::int AS submitted,
      COUNT(DISTINCT s.subscription_id) FILTER (WHERE r.status = 'approved')::int AS approved,
      COUNT(DISTINCT s.subscription_id) FILTER (WHERE r.status = 'rejected')::int AS rejected
    FROM submissions s LEFT JOIN reviews r ON r.submission_id = s.id
    WHERE (${all} OR s.subscription_id = ANY(${ids}::text[]))
    GROUP BY s.period_code`
  const linkCounts = await db.sql<{ period_code: string; period_label: string | null; issued: number; sent: number; opened: number }>`
    SELECT period_code, MAX(period_label) AS period_label, COUNT(DISTINCT subscription_id)::int AS issued,
      COUNT(DISTINCT subscription_id) FILTER (WHERE sent_at IS NOT NULL)::int AS sent,
      COUNT(DISTINCT subscription_id) FILTER (WHERE opened_at IS NOT NULL)::int AS opened
    FROM reading_links WHERE (${all} OR subscription_id = ANY(${ids}::text[])) GROUP BY period_code`
  const blocked = await db.sql<{
    id: string | number; subscription_id: string; period_code: string; reading: string; previous_reading: string | null; digits: number
    consumption: number; min_consumption: number | null; max_consumption: number | null; created_at: Date; blob_key: string | null
    district: string | null; type: string | null
  }>`
    SELECT b.*, p.blob_key, s.district, s.type FROM blocked_readings b
    LEFT JOIN photos p ON p.id = b.photo_id LEFT JOIN subscriptions s ON s.id = b.subscription_id
    WHERE (${all} OR b.subscription_id = ANY(${ids}::text[]))
    ORDER BY b.created_at DESC LIMIT 1000`

  const periods = new Map<string, { periodCode: string; periodLabel: string; linksIssued: number; linksSent: number; linksOpened: number; submitted: number; approved: number; rejected: number; blocked: number }>()
  const periodRow = (code: string, label: string | null) => {
    let p = periods.get(code)
    if (!p) periods.set(code, (p = { periodCode: code, periodLabel: label ?? code, linksIssued: 0, linksSent: 0, linksOpened: 0, submitted: 0, approved: 0, rejected: 0, blocked: 0 }))
    if (label && p.periodLabel === code) p.periodLabel = label
    return p
  }
  for (const r of submissionCounts) Object.assign(periodRow(r.period_code, r.period_label), { submitted: r.submitted, approved: r.approved, rejected: r.rejected })
  for (const r of linkCounts) Object.assign(periodRow(r.period_code, r.period_label), { linksIssued: r.issued, linksSent: r.sent, linksOpened: r.opened })
  for (const b of blocked) periodRow(b.period_code, null).blocked++

  const types = [...new Set(subs.map((s) => s.type).filter(Boolean))]
  return json({
    generatedAt: new Date().toISOString(),
    org: org ? await orgPlan(Number(org.id)) : null,
    organizations: me.orgId == null ? (await db.sql<{ id: string | number; name: string }>`SELECT id, name FROM organizations ORDER BY name`).map((o) => ({ id: Number(o.id), name: o.name })) : [],
    settings: settingsJson(settings),
    currentPeriods: types.map((type) => ({ type, ...currentPeriod(type, settings) })),
    subscribers: subs.map((s) => ({
      id: s.id,
      district: s.district ?? '—',
      type: s.type,
      meterDigits: s.meter_digits,
      hasPhone: s.has_phone,
      history: s.history ?? [],
      linkSent: s.link_sent,
      linkOpened: s.link_opened,
    })),
    readings: readings.map((r) => ({
      id: r.id,
      subscriptionId: r.subscription_id,
      district: r.district,
      type: r.type,
      periodCode: r.period_code,
      periodLabel: r.period_label,
      submittedAt: iso(r.submitted_at),
      reviewedAt: iso(r.reviewed_at),
      capturedAt: r.captured_at ? iso(r.captured_at) : null,
      digits: r.digits,
      previousReading: r.previous_reading,
      reading: r.approved_reading ?? r.reading,
      submittedReading: r.reading,
      rolloverAcknowledged: r.rollover_acknowledged,
      ocrReading: r.ocr_reading,
      ocrConfidence: r.ocr_confidence,
      entry: r.entry,
      meterVerified: r.meter_verified,
      photoUrl: r.photo_key ? signedPhotoUrl(r.photo_key) : null,
    })),
    periodStats: [...periods.values()],
    blocked: blocked.map((b) => ({
      id: String(b.id),
      subscriptionId: b.subscription_id,
      district: b.district ?? '—',
      type: b.type ?? '',
      periodCode: b.period_code,
      reading: b.reading,
      previousReading: b.previous_reading,
      digits: b.digits,
      consumption: b.consumption,
      minConsumption: b.min_consumption,
      maxConsumption: b.max_consumption,
      at: iso(b.created_at),
      photoUrl: b.blob_key ? signedPhotoUrl(b.blob_key) : null,
    })),
    finalRequests: await finalRequestsJson(500, scope),
  })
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
    if (method === 'GET' && path === '/api/health') return json({ ok: true, period: periodFor(30).code })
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
    if (method === 'POST' && path === '/api/admin/login') return await login(req)
    if (path.startsWith('/api/admin/')) {
      const staff = (permission?: Permission) => requireStaff(req, permission)
      if (method === 'GET' && path === '/api/admin/me') return json(await meJson(await staff()))
      if (method === 'POST' && path === '/api/admin/me/password') return await changeOwnPassword(req, await staff())
      if (method === 'GET' && path === '/api/admin/submissions') return (await staff('readings.view'), await listSubmissions())
      if (method === 'POST' && (m = path.match(/^\/api\/admin\/submissions\/([^/]+)\/review$/))) return await reviewSubmission(req, m[1], await staff('readings.review'))
      if (method === 'GET' && path === '/api/admin/links') return (await staff('links.manage'), await listLinks())
      if (method === 'POST' && path === '/api/admin/links') return (await staff('links.manage'), await issueLinks(req))
      if (method === 'GET' && path === '/api/admin/subscriptions') return (await staff('subscribers.view'), await listSubscriptions())
      if (method === 'POST' && path === '/api/admin/subscriptions') return (await staff('subscribers.manage'), await importSubscriptions(req))
      if (method === 'GET' && path === '/api/admin/settings') return (await staff(), json(settingsJson(await loadSettings())))
      if (method === 'POST' && path === '/api/admin/settings') return await saveSettings(req, await staff('settings.manage'))
      if (method === 'POST' && path === '/api/admin/settings/program') return await saveProgramSettings(req, await staff('program.manage'))
      if (method === 'GET' && path === '/api/admin/final-requests') {
        const me = await staff('final.request')
        return json(await finalRequestsJson(500, me.orgId != null ? await requireOpenPlan(me) : NO_SCOPE))
      }
      if (method === 'POST' && path === '/api/admin/final-requests') return await createFinalRequest(req, await staff('final.request'))
      if (method === 'GET' && path === '/api/admin/manager') return await managerOverview(await staff('manager.view'), req)
      if (method === 'GET' && path === '/api/admin/orgs') return (await staff('orgs.manage'), json(await listOrgs()))
      if (method === 'POST' && path === '/api/admin/orgs') return (await staff('orgs.manage'), await saveOrg(req))
      if (method === 'POST' && (m = path.match(/^\/api\/admin\/orgs\/(\d{1,12})$/))) return (await staff('orgs.manage'), await saveOrg(req, Number(m[1])))
      if (method === 'GET' && path === '/api/admin/users') return (await staff('users.manage'), await listUsers())
      if (method === 'POST' && path === '/api/admin/users') return (await staff('users.manage'), await createUser(req))
      if (method === 'POST' && (m = path.match(/^\/api\/admin\/users\/(\d{1,12})$/))) return await updateUser(req, Number(m[1]), await staff('users.manage'))
      if (method === 'GET' && path === '/api/admin/client-errors') return (await staff('users.manage'), await listClientErrors(req))
    }
    return problem(404, 'not found')
  } catch (e) {
    if (e instanceof HttpError) return problem(e.status, e.message, e.extra)
    console.error('[api]', e)
    return problem(500, 'internal error')
  }
}
