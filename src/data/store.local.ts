/**
 * Browser-only data source: no backend. Used by `npm run dev`
 * (VITE_DATA=local). Mirrors the API's rules with two demo links:
 *
 *   /r/demo123456   the sample subscription (meter QR 2599999999, drawn by the demo camera)
 *   /r/expired123   an expired link
 *
 * Any other token is an invalid link. Submissions and reviews are kept in
 * localStorage, so the admin panel in the same browser shows them next to the
 * demo records. The deployed app uses store.api.ts instead.
 */
import {
  AlreadySubmittedError,
  demoSubmissions,
  extractSerial,
  LinkError,
  MeterMismatchError,
  newestFirst,
  SAMPLE_HISTORY,
  SAMPLE_SUBSCRIPTION,
  withReview,
  type ReviewInput,
  type StoredReview,
} from './common'
import type {
  AdminLink,
  MeterCheck,
  ReadingSession,
  Submission,
  SubmitReadingInput,
  SubmitReadingResult,
  UploadPhotoInput,
} from './types'

const STORAGE_KEY = 'yooz.submissions.v2'
const REVIEWS_KEY = 'yooz.reviews.v1'
const PHOTOS_KEY = 'yooz.photos.v1'
const CHANGE_EVENT = 'yooz:submissions-changed'

export const DEMO_TOKEN = 'demo123456'
const EXPIRED_TOKEN = 'expired123'
/** Serial on the demo meter's QR code. */
export const DEMO_METER_SERIAL = '2599999999'

const delay = (ms: number) => new Promise((r) => setTimeout(r, ms))

type StoredSubmission = Omit<Submission, 'submittedAt' | 'reviewedAt'> & { submittedAt: string; reviewedAt?: string; idempotencyKey: string }
type StoredPhoto = { id: string; clientId: string; photo: string; capturedAt: string; serial: string | null; suggestion: UploadPhotoInput['suggestion'] }

function safeGet<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}

function safeSet(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    return false // quota or storage blocked
  }
}

const readStored = () => safeGet<StoredSubmission[]>(STORAGE_KEY, [])
const hydrate = (s: StoredSubmission): Submission => ({ ...s, submittedAt: new Date(s.submittedAt), reviewedAt: s.reviewedAt ? new Date(s.reviewedAt) : undefined })
const notify = () => window.dispatchEvent(new Event(CHANGE_EVENT))

function receiptOf(s: StoredSubmission): SubmitReadingResult {
  return {
    trackingCode: s.trackingCode!,
    submittedAt: new Date(s.submittedAt),
    reading: s.reading,
    subscriptionId: s.subscriptionId,
    ocrReading: s.ocrReading,
    manuallyCorrected: s.entry !== 'auto' || s.ocrReading !== s.reading,
  }
}

function standing(): StoredSubmission | undefined {
  const reviews = safeGet<Record<string, StoredReview>>(REVIEWS_KEY, {})
  return readStored().find((s) => s.subscriptionId === SAMPLE_SUBSCRIPTION.id && s.periodCode === SAMPLE_SUBSCRIPTION.period.code && reviews[s.id]?.status !== 'rejected')
}

function requireLink(token: string) {
  if (token === EXPIRED_TOKEN) throw new LinkError('expired', true)
  if (token !== DEMO_TOKEN) throw new LinkError('invalid')
}

// ---------------------------------------------------------------- subscriber

export async function openLink(token: string): Promise<ReadingSession> {
  await delay(500)
  requireLink(token)
  const done = standing()
  return {
    token,
    subscription: { ...SAMPLE_SUBSCRIPTION, status: done ? 'submitted' : 'pending', meterRegistered: true },
    expiresAt: new Date(Date.now() + 14 * 864e5),
    receipt: done ? receiptOf(done) : null,
  }
}

export async function renewLink(token: string): Promise<void> {
  await delay(600)
  if (token !== EXPIRED_TOKEN && token !== DEMO_TOKEN) throw new LinkError('invalid')
}

export async function verifyMeter(token: string, code: string): Promise<MeterCheck> {
  await delay(250)
  requireLink(token)
  const serial = extractSerial(code)
  return { serial, match: serial === DEMO_METER_SERIAL }
}

export async function uploadPhoto(token: string, input: UploadPhotoInput): Promise<string> {
  await delay(700)
  requireLink(token)
  const serial = extractSerial(input.qrCode)
  if (!serial) throw new MeterMismatchError('meter_code_required')
  if (serial !== DEMO_METER_SERIAL) throw new MeterMismatchError('meter_mismatch')
  const done = standing()
  if (done) throw new AlreadySubmittedError(receiptOf(done))
  const photos = safeGet<StoredPhoto[]>(PHOTOS_KEY, [])
  const again = photos.find((p) => p.clientId === input.clientId)
  if (again) return again.id
  const id = `P-${Date.now()}`
  const record: StoredPhoto = { id, clientId: input.clientId, photo: input.photo, capturedAt: input.capturedAt.toISOString(), serial, suggestion: input.suggestion }
  // Keep only the last few photos; if storage is full keep the record without the image.
  if (!safeSet(PHOTOS_KEY, [record, ...photos].slice(0, 5))) safeSet(PHOTOS_KEY, [{ ...record, photo: '' }, ...photos.map((p) => ({ ...p, photo: '' }))].slice(0, 5))
  return id
}

export async function submitReading(token: string, input: SubmitReadingInput): Promise<SubmitReadingResult> {
  await delay(900)
  requireLink(token)
  const all = readStored()
  const repeat = all.find((s) => s.idempotencyKey === input.idempotencyKey)
  if (repeat) return receiptOf(repeat)
  const done = standing()
  if (done) throw new AlreadySubmittedError(receiptOf(done))
  const photo = safeGet<StoredPhoto[]>(PHOTOS_KEY, []).find((p) => p.id === input.photoId)
  const sub = SAMPLE_SUBSCRIPTION
  const record: StoredSubmission = {
    id: `U-${Date.now()}`,
    subscriptionId: sub.id,
    address: sub.address,
    district: '—',
    type: sub.type,
    periodCode: sub.period.code,
    periodLabel: sub.period.label,
    submittedAt: new Date().toISOString(),
    digits: sub.meterDigits,
    previousReading: sub.previousReading,
    history: SAMPLE_HISTORY,
    photoUrl: photo?.photo || undefined,
    meterSerial: photo?.serial ?? undefined,
    meterVerified: true,
    ocrReading: photo?.suggestion?.reading ?? null,
    ocrConfidence: photo?.suggestion?.confidence ?? null,
    ocrEngine: photo?.suggestion?.engine,
    entry: input.entry,
    reading: input.reading,
    rolloverAcknowledged: input.rolloverAcknowledged,
    status: 'pending',
    trackingCode: `YZ-${sub.period.code.replace('-', '')}-${Math.floor(1e5 + Math.random() * 9e5)}`,
    idempotencyKey: input.idempotencyKey,
  }
  if (!safeSet(STORAGE_KEY, [record, ...all])) safeSet(STORAGE_KEY, [{ ...record, photoUrl: undefined }, ...all])
  notify()
  return receiptOf(record)
}

export async function reportClientError(report: { kind: string; message: string; detail?: string }) {
  console.warn('[client-error]', report.kind, report.message, report.detail ?? '')
}

// ---------------------------------------------------------------- staff

/** Subscriber submissions first (newest first), then the demo records. */
export async function listSubmissions(): Promise<Submission[]> {
  const reviews = safeGet<Record<string, StoredReview>>(REVIEWS_KEY, {})
  const real = readStored().map(hydrate)
  return [...real, ...demoSubmissions()].map((s) => withReview(s, reviews[s.id])).sort(newestFirst)
}

export async function reviewSubmission(id: string, review: ReviewInput): Promise<void> {
  const reviews = safeGet<Record<string, StoredReview>>(REVIEWS_KEY, {})
  reviews[id] = { reviewer: 'کارشناس', ...review, reviewedAt: new Date().toISOString() }
  safeSet(REVIEWS_KEY, reviews)
  await delay(400)
  notify()
}

export async function listLinks(): Promise<AdminLink[]> {
  const url = `${location.origin}/r/${DEMO_TOKEN}`
  return [
    {
      subscriptionId: SAMPLE_SUBSCRIPTION.id,
      address: SAMPLE_SUBSCRIPTION.address,
      phone: null,
      meterSerials: [DEMO_METER_SERIAL],
      state: 'active',
      token: DEMO_TOKEN,
      url,
      smsText: `مشترک گرامی، لطفاً جهت ثبت قرائت کنتور آب خود، از طریق لینک اختصاصی زیر اقدام کنید:\n${url}\n\nYOOZMETERS`,
      expiresAt: new Date(Date.now() + 14 * 864e5),
      sentAt: null,
      submitted: !!standing(),
    },
  ]
}

export async function issueLinks(): Promise<number> {
  await delay(300)
  return 0
}

/** Called whenever submissions or reviews change, in this tab or another one. */
export function subscribe(listener: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY || e.key === REVIEWS_KEY) listener()
  }
  window.addEventListener(CHANGE_EVENT, listener)
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    window.removeEventListener('storage', onStorage)
  }
}

/** Removes every locally stored submission, photo and review (demo records stay). */
export function clearLocalData() {
  try {
    localStorage.removeItem(STORAGE_KEY)
    localStorage.removeItem(REVIEWS_KEY)
    localStorage.removeItem(PHOTOS_KEY)
  } catch {
    // ignore
  }
  notify()
}
