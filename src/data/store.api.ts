/**
 * Backend data source: the ASP.NET Core API (repo sama.reader.api) at
 * VITE_API_BASE_URL (default `/api`). Subscriber calls are addressed by the
 * personal link token; staff calls send the admin password as a bearer token
 * (kept by `tokenStore`), and a 401 clears it and surfaces as AdminAuthError.
 */
import { api, ApiError, tokenStore } from '@/api'
import {
  AdminAuthError,
  AlreadySubmittedError,
  LinkError,
  MeterMismatchError,
  newestFirst,
  RenewError,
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
  Subscription,
  UploadPhotoInput,
} from './types'

const CHANGE_EVENT = 'yooz:submissions-changed'
/** How often the admin panel re-loads while open, ms. */
const POLL_MS = 20_000

const notify = () => window.dispatchEvent(new Event(CHANGE_EVENT))
const path = (token: string, rest = '') => `/r/${encodeURIComponent(token)}${rest}`
const titleOf = (e: unknown) => (e instanceof ApiError && e.body && typeof e.body === 'object' ? String((e.body as { title?: unknown }).title ?? '') : '')

type ApiReceipt = Omit<SubmitReadingResult, 'submittedAt'> & { submittedAt: string }
const toReceipt = (r: ApiReceipt): SubmitReadingResult => ({ ...r, submittedAt: new Date(r.submittedAt) })

/** Turns the API's error codes into the app's errors; anything else is rethrown. */
function readingError(e: unknown): never {
  const code = titleOf(e)
  if (code === 'link_invalid') throw new LinkError('invalid')
  if (code === 'link_expired') throw new LinkError('expired', !!(e as ApiError & { body: { canRenew?: boolean } }).body?.canRenew)
  if (code === 'subscription_not_found') throw new LinkError('subscription_not_found')
  if (code === 'meter_mismatch' || code === 'meter_code_required' || code === 'meter_not_registered') throw new MeterMismatchError(code)
  if (code === 'already_submitted') throw new AlreadySubmittedError(toReceipt((e as ApiError & { body: { receipt: ApiReceipt } }).body.receipt))
  throw e
}

function adminError(e: unknown): never {
  if (e instanceof ApiError && e.status === 401) throw new AdminAuthError('needed')
  if (e instanceof ApiError && e.status === 503) throw new AdminAuthError('unconfigured')
  throw e
}

// ---------------------------------------------------------------- subscriber

/** Opens a personal link: the subscription behind it, or a LinkError. */
export async function openLink(token: string): Promise<ReadingSession> {
  const res = await api
    // Long timeout: a free host may need about a minute to wake up for the first request.
    .get<{ subscription: Subscription; expiresAt: string; receipt: ApiReceipt | null }>(path(token), { auth: false, timeoutMs: 90_000 })
    .catch(readingError)
  return { token, subscription: res.subscription, expiresAt: new Date(res.expiresAt), receipt: res.receipt ? toReceipt(res.receipt) : null }
}

/** «درخواست لینک جدید»: a new link is sent by SMS to the phone on file. */
export async function renewLink(token: string): Promise<void> {
  await api.post(path(token, '/renew'), undefined, { auth: false }).catch((e: unknown) => {
    const code = titleOf(e)
    if (code === 'no_phone') throw new RenewError('no_phone')
    if (code === 'renew_too_soon' || (e instanceof ApiError && e.status === 429)) throw new RenewError('too_soon')
    if (code === 'link_invalid' || code === 'subscription_not_found') throw new RenewError('invalid')
    throw e
  })
}

/** Does the scanned QR code belong to this subscription's meter? */
export async function verifyMeter(token: string, code: string): Promise<MeterCheck> {
  return api.post<MeterCheck>(path(token, '/meter/verify'), { code }, { auth: false }).catch(readingError)
}

/** Uploads the photo the camera took (multipart); returns its id. */
export async function uploadPhoto(token: string, input: UploadPhotoInput): Promise<string> {
  const form = new FormData()
  form.set('photo', await (await fetch(input.photo)).blob(), 'meter.jpg')
  form.set('clientId', input.clientId)
  form.set('capturedAt', input.capturedAt.toISOString())
  form.set('qrCode', input.qrCode)
  if (input.suggestion) {
    form.set('ocrReading', input.suggestion.reading)
    form.set('ocrConfidence', String(input.suggestion.confidence))
    form.set('ocrEngine', input.suggestion.engine)
    form.set('ocrLevel', input.suggestion.level)
  }
  const res = await api
    .post<{ photoId: string }>(path(token, '/photos'), form, { auth: false, timeoutMs: 60_000 })
    .catch(readingError)
  return res.photoId
}

/** «تأیید و ثبت کنتورخوانی»: returns the receipt (the same one again for a retried confirmation). */
export async function submitReading(token: string, input: SubmitReadingInput): Promise<SubmitReadingResult> {
  const res = await api.post<ApiReceipt>(path(token, '/readings'), input, { auth: false, timeoutMs: 30_000 }).catch(readingError)
  notify()
  return toReceipt(res)
}

/** Best effort: a technical error, for the team to investigate. Never throws. */
export async function reportClientError(report: { token?: string; kind: string; message: string; detail?: string; url?: string }) {
  try {
    await api.post('/client-errors', report, { auth: false, timeoutMs: 10_000, retries: 0 })
  } catch {
    // reporting must never break the app
  }
}

// ---------------------------------------------------------------- staff

type ApiSubmission = Omit<Submission, 'submittedAt' | 'reviewedAt'> & { submittedAt: string }

/** The submissions saved in the database (newest first), with their reviews. */
export async function listSubmissions(): Promise<Submission[]> {
  if (!tokenStore.get()) throw new AdminAuthError('needed')
  const data = await api
    .get<{ submissions: ApiSubmission[]; reviews: Record<string, StoredReview> }>('/admin/submissions', { timeoutMs: 30_000 })
    .catch(adminError)
  const real = data.submissions.map((s): Submission => ({ ...s, photoUrl: s.photoUrl ? absolute(s.photoUrl) : undefined, submittedAt: new Date(s.submittedAt) }))
  return real.map((s) => withReview(s, data.reviews[s.id])).sort(newestFirst)
}

/** Photo links come back as /api/photos/…; make them absolute when the API is on another domain. */
function absolute(url: string): string {
  const base = import.meta.env.VITE_API_BASE_URL as string | undefined
  if (!base || !/^https?:/.test(base)) return url
  return new URL(url, base).toString()
}

export async function reviewSubmission(id: string, review: ReviewInput): Promise<void> {
  await api.post(`/admin/submissions/${encodeURIComponent(id)}/review`, review).catch(adminError)
  notify()
}

type ApiLink = Omit<AdminLink, 'expiresAt' | 'sentAt'> & { expiresAt: string | null; sentAt: string | null }
const toLink = (l: ApiLink): AdminLink => ({ ...l, expiresAt: l.expiresAt ? new Date(l.expiresAt) : null, sentAt: l.sentAt ? new Date(l.sentAt) : null })

/** Each subscription's current reading link and SMS text. */
export async function listLinks(): Promise<AdminLink[]> {
  if (!tokenStore.get()) throw new AdminAuthError('needed')
  return (await api.get<ApiLink[]>('/admin/links', { timeoutMs: 30_000 }).catch(adminError)).map(toLink)
}

/** Issues new links: for the given subscriptions, or every one without an active link. */
export async function issueLinks(options: { subscriptionIds?: string[]; onlyMissing?: boolean; send?: boolean }): Promise<number> {
  const res = await api.post<{ issued: unknown[] }>('/admin/links', options, { timeoutMs: 60_000 }).catch(adminError)
  return res.issued.length
}

/** Re-loads on local changes, when the tab regains focus, and every POLL_MS. */
export function subscribe(listener: () => void): () => void {
  const onVisible = () => {
    if (!document.hidden) listener()
  }
  window.addEventListener(CHANGE_EVENT, listener)
  document.addEventListener('visibilitychange', onVisible)
  const timer = window.setInterval(onVisible, POLL_MS)
  return () => {
    window.removeEventListener(CHANGE_EVENT, listener)
    document.removeEventListener('visibilitychange', onVisible)
    window.clearInterval(timer)
  }
}

/** Nothing is stored in the browser in this mode. */
export function clearLocalData() {
  notify()
}
