/**
 * Backend data source: the ASP.NET Core API (repo sama.reader.api) at
 * VITE_API_BASE_URL (default `/api`). Subscriber calls are addressed by the
 * personal link token; staff calls send the sign-in token (`login`, kept by
 * `tokenStore`) as a bearer token, and a 401 clears it and surfaces as AdminAuthError.
 */
import { api, ApiError, tokenStore } from '@/api'
import {
  AdminAuthError,
  AdminRequestError,
  AlreadySubmittedError,
  deriveVerified,
  LinkError,
  MeterMismatchError,
  newestFirst,
  PlanInactiveError,
  ReadingRangeError,
  RenewError,
  withReview,
  type RawVerifiedReading,
  type ReviewInput,
  type StoredReview,
} from './common'
import type {
  AdminLink,
  AppSettings,
  BlockedReading,
  FinalRequest,
  FinalRequestCreated,
  FinalRequestInput,
  ManagerOverview,
  Organization,
  OrganizationInput,
  OrgPlan,
  OrgState,
  ProgramSettingsInput,
  MeterCheck,
  StaffMe,
  StaffUser,
  StaffUserInput,
  Subscriber,
  SubscriberInput,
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
  if (code === 'service_unavailable') throw new LinkError('unavailable')
  if (code === 'meter_mismatch' || code === 'meter_code_required' || code === 'meter_not_registered') throw new MeterMismatchError(code)
  if (code === 'reading_out_of_range') throw new ReadingRangeError()
  if (code === 'already_submitted') throw new AlreadySubmittedError(toReceipt((e as ApiError & { body: { receipt: ApiReceipt } }).body.receipt))
  throw e
}

function adminError(e: unknown): never {
  if (titleOf(e) === 'plan_inactive') throw new PlanInactiveError(((e as ApiError & { body: { reason?: OrgState } }).body.reason ?? 'expired') as OrgState)
  if (e instanceof ApiError && e.status === 401) throw new AdminAuthError('needed')
  if (e instanceof ApiError && e.status === 503) throw new AdminAuthError('unconfigured')
  if (e instanceof ApiError && e.status === 403) throw new AdminAuthError('forbidden')
  // A refused form (e.g. username_taken): the code, for the panel to explain.
  if (e instanceof ApiError && e.status >= 400 && e.status < 500 && titleOf(e)) throw new AdminRequestError(titleOf(e))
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

/** Signs in; the token is kept for the following staff requests. */
export async function login(username: string, password: string): Promise<StaffMe> {
  const res = await api
    .post<{ token: string; user: ApiMe }>('/admin/login', { username, password }, { auth: false, timeoutMs: 30_000 })
    .catch((e: unknown) => {
      if (e instanceof ApiError && e.status === 401) throw new AdminAuthError('needed')
      if (e instanceof ApiError && e.status === 429) throw new AdminRequestError('too_many_attempts')
      return adminError(e)
    })
  tokenStore.set(res.token)
  return toMe(res.user)
}

type ApiPlan = Omit<OrgPlan, 'startsAt' | 'endsAt'> & { startsAt: string; endsAt: string }
const toPlan = (p: ApiPlan): OrgPlan => ({ ...p, startsAt: new Date(p.startsAt), endsAt: new Date(p.endsAt) })
type ApiMe = Omit<StaffMe, 'org' | 'districts'> & { org?: ApiPlan | null; districts?: string[] }
const toMe = (m: ApiMe): StaffMe => ({ ...m, org: m.org ? toPlan(m.org) : null, districts: m.districts ?? [] })

/** Who is signed in (AdminAuthError('needed') when nobody is). */
export async function getMe(): Promise<StaffMe> {
  if (!tokenStore.get()) throw new AdminAuthError('needed')
  return toMe(await api.get<ApiMe>('/admin/me', { timeoutMs: 90_000 }).catch(adminError))
}

export function logout() {
  tokenStore.clear()
}

export async function changeOwnPassword(currentPassword: string, newPassword: string): Promise<void> {
  const res = await api.post<{ token: string }>('/admin/me/password', { currentPassword, newPassword }).catch(adminError)
  tokenStore.set(res.token)
}

type ApiUser = Omit<StaffUser, 'createdAt' | 'lastLoginAt'> & { createdAt: string; lastLoginAt: string | null }
const toUser = (u: ApiUser): StaffUser => ({ ...u, orgId: u.orgId ?? null, districts: u.districts ?? [], createdAt: new Date(u.createdAt), lastLoginAt: u.lastLoginAt ? new Date(u.lastLoginAt) : null })

export async function listUsers(): Promise<StaffUser[]> {
  return (await api.get<ApiUser[]>('/admin/users').catch(adminError)).map(toUser)
}

export async function createUser(input: StaffUserInput): Promise<StaffUser> {
  return toUser(await api.post<ApiUser>('/admin/users', input).catch(adminError))
}

export async function updateUser(id: number, input: StaffUserInput): Promise<StaffUser> {
  return toUser(await api.post<ApiUser>(`/admin/users/${id}`, input).catch(adminError))
}

type ApiSettings = Omit<AppSettings, 'updatedAt'> & { updatedAt: string | null }
const toSettings = (s: ApiSettings): AppSettings => ({ ...s, updatedAt: s.updatedAt ? new Date(s.updatedAt) : null })

export async function getSettings(): Promise<AppSettings> {
  return toSettings(await api.get<ApiSettings>('/admin/settings').catch(adminError))
}

export async function saveSettings(input: Pick<AppSettings, 'minConsumption' | 'maxConsumption' | 'highUsageM3'>): Promise<AppSettings> {
  return toSettings(await api.post<ApiSettings>('/admin/settings', input).catch(adminError))
}

/** Reading cycles per subscriber type, and reading costs (program.manage). */
export async function saveProgramSettings(input: ProgramSettingsInput): Promise<AppSettings> {
  return toSettings(await api.post<ApiSettings>('/admin/settings/program', input).catch(adminError))
}

type Dates<T, K extends keyof T> = Omit<T, K> & { [P in K]: T[P] extends Date ? string : string | null }
type ApiFinal = Dates<FinalRequest, 'createdAt' | 'sentAt' | 'expiresAt'>
const toFinal = <T extends ApiFinal>(f: T) => ({
  ...f,
  createdAt: new Date(f.createdAt),
  sentAt: f.sentAt ? new Date(f.sentAt) : null,
  expiresAt: f.expiresAt ? new Date(f.expiresAt) : null,
})

export async function listFinalRequests(): Promise<FinalRequest[]> {
  return (await api.get<ApiFinal[]>('/admin/final-requests', { timeoutMs: 30_000 }).catch(adminError)).map(toFinal)
}

/** «ثبت درخواست کنتورخوانی پایانی»: a link for the subscriber's last reading before moving out. */
export async function createFinalRequest(input: FinalRequestInput): Promise<FinalRequestCreated> {
  return toFinal(await api.post<ApiFinal & { sent: boolean; hasPhone: boolean }>('/admin/final-requests', input, { timeoutMs: 30_000 }).catch(adminError))
}

type ApiManager = Omit<ManagerOverview, 'generatedAt' | 'org' | 'organizations' | 'settings' | 'readings' | 'blocked' | 'finalRequests'> & {
  generatedAt: string
  org?: ApiPlan | null
  organizations?: ManagerOverview['organizations']
  settings: ApiSettings
  readings: (Omit<RawVerifiedReading, 'submittedAt' | 'reviewedAt' | 'capturedAt'> & { submittedAt: string; reviewedAt: string | null; capturedAt: string | null })[]
  blocked: (Omit<BlockedReading, 'at'> & { at: string })[]
  finalRequests: ApiFinal[]
}

/**
 * The manager dashboard: verified readings and counts per period (manager.view).
 * `orgId`: staff not bound to an organization may look at one (null = everything).
 */
export async function getManagerOverview(orgId: number | null = null): Promise<ManagerOverview> {
  if (!tokenStore.get()) throw new AdminAuthError('needed')
  const d = await api.get<ApiManager>(orgId == null ? '/admin/manager' : `/admin/manager?org=${orgId}`, { timeoutMs: 90_000 }).catch(adminError)
  return {
    ...d,
    generatedAt: new Date(d.generatedAt),
    org: d.org ? toPlan(d.org) : null,
    organizations: d.organizations ?? [],
    settings: toSettings(d.settings),
    readings: d.readings.map((r) =>
      deriveVerified({
        ...r,
        photoUrl: r.photoUrl ? absolute(r.photoUrl) : null,
        submittedAt: new Date(r.submittedAt),
        reviewedAt: r.reviewedAt ? new Date(r.reviewedAt) : null,
        capturedAt: r.capturedAt ? new Date(r.capturedAt) : null,
      }),
    ),
    blocked: d.blocked.map((b) => ({ ...b, at: new Date(b.at), photoUrl: b.photoUrl ? absolute(b.photoUrl) : null })),
    finalRequests: d.finalRequests.map(toFinal),
  }
}

export async function listSubscribers(): Promise<Subscriber[]> {
  const list = await api.get<Subscriber[]>('/admin/subscriptions', { timeoutMs: 30_000 }).catch(adminError)
  return list.map((s) => ({ ...s, orgId: s.orgId ?? null }))
}

type ApiOrg = Omit<Organization, 'startsAt' | 'endsAt' | 'createdAt'> & { startsAt: string; endsAt: string; createdAt: string }
const toOrg = (o: ApiOrg): Organization => ({ ...o, startsAt: new Date(o.startsAt), endsAt: new Date(o.endsAt), createdAt: new Date(o.createdAt) })

/** Organizations (manager accounts) with their plan and usage (orgs.manage). */
export async function listOrgs(): Promise<Organization[]> {
  return (await api.get<ApiOrg[]>('/admin/orgs', { timeoutMs: 30_000 }).catch(adminError)).map(toOrg)
}

/** Creates (id null) or updates an organization. */
export async function saveOrg(id: number | null, input: OrganizationInput): Promise<Organization> {
  const body = { ...input, startsAt: input.startsAt.toISOString(), endsAt: input.endsAt.toISOString() }
  return toOrg(await api.post<ApiOrg>(id == null ? '/admin/orgs' : `/admin/orgs/${id}`, body).catch(adminError))
}

/** Creates or updates one subscriber (its meter size, previous reading and meters). */
export async function saveSubscriber(input: SubscriberInput): Promise<void> {
  await api.post('/admin/subscriptions', [input], { timeoutMs: 30_000 }).catch(adminError)
}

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
