/**
 * Browser-only data source: no backend. Used by `npm run dev`
 * (VITE_DATA=local). Mirrors the API's rules with two demo links:
 *
 *   /r/demo123456   the sample subscription (meter QR 2599999999, drawn by the demo camera)
 *   /r/expired123   an expired link
 *
 * Any other token is an invalid link. Two demo organizations (manager
 * accounts) are seeded; `?as=<username>` on /manager or /admin signs in as a
 * panel user made in this browser (e.g. an organization's manager) instead of
 * the built-in admin. Submissions and reviews are kept in
 * localStorage, so the admin panel in the same browser shows them next to the
 * demo records. The deployed app uses store.api.ts instead.
 */
import {
  AdminRequestError,
  AlreadySubmittedError,
  DEFAULT_SETTINGS,
  demoSubmissions,
  normalizeReading,
  orgState,
  PlanInactiveError,
  planOpen,
  ReadingRangeError,
  ROLE_PERMISSIONS,
  withinAllowedRange,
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
import { demoBlocked, demoPeriodStats, demoVerifiedReadings } from './demoManager'
import { currentPeriod } from './periods'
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
  UploadPhotoInput,
} from './types'

const STORAGE_KEY = 'yooz.submissions.v2'
const REVIEWS_KEY = 'yooz.reviews.v1'
const PHOTOS_KEY = 'yooz.photos.v1'
const SETTINGS_KEY = 'yooz.settings.v1'
const USERS_KEY = 'yooz.staff.v1'
const SUBSCRIBERS_KEY = 'yooz.subscribers.v1'
const FINALS_KEY = 'yooz.finals.v1'
const BLOCKED_KEY = 'yooz.blocked.v1'
const ORGS_KEY = 'yooz.orgs.v1'
const AS_KEY = 'yooz.localAs'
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

/** The sample subscription's organization must allow readings (same rule as the server). */
async function requireService() {
  const sub = (await listSubscribers()).find((s) => s.id === SAMPLE_SUBSCRIPTION.id)
  const org = readOrgs().find((o) => o.id === sub?.orgId)
  if (!org) return
  const state = orgState(hydrateOrg(org), usedBy(org, readStored().map(hydrate), await listSubscribers()))
  if (state === 'active' || (state === 'limit_reached' && standing())) return
  throw new LinkError('unavailable')
}

export async function openLink(token: string): Promise<ReadingSession> {
  await delay(500)
  requireLink(token)
  await requireService()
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
  await requireService()
  const all = readStored()
  const repeat = all.find((s) => s.idempotencyKey === input.idempotencyKey)
  if (repeat) return receiptOf(repeat)
  const done = standing()
  if (done) throw new AlreadySubmittedError(receiptOf(done))
  const photo = safeGet<StoredPhoto[]>(PHOTOS_KEY, []).find((p) => p.id === input.photoId)
  const sub = SAMPLE_SUBSCRIPTION
  if (!withinAllowedRange(localSettings(), sub.previousReading, input.reading, sub.meterDigits, input.rolloverAcknowledged)) {
    const s = localSettings()
    const blocked: StoredBlocked = {
      id: `B-${Date.now()}`,
      subscriptionId: sub.id,
      district: '—',
      type: sub.type,
      periodCode: currentPeriod(sub.type, s).code,
      reading: input.reading,
      previousReading: sub.previousReading,
      digits: sub.meterDigits,
      consumption: Number(input.reading) - Number(sub.previousReading ?? 0),
      minConsumption: s.minConsumption,
      maxConsumption: s.maxConsumption,
      at: new Date().toISOString(),
      photoUrl: null,
    }
    safeSet(BLOCKED_KEY, [blocked, ...safeGet<StoredBlocked[]>(BLOCKED_KEY, [])].slice(0, 50))
    throw new ReadingRangeError()
  }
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
      smsText: `مشترک گرامی، لطفاً برای ثبت کنتورخوانی آب خود، لینک اختصاصی زیر را باز کنید:\n${url}\n\nYOOZMETERS`,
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

// No sign-in in this mode: the panel is the built-in admin's, or (?as=<username>) a user made in this browser.
const LOCAL_ME: StaffMe = { id: 0, username: 'admin', displayName: 'مدیر سیستم', role: 'admin', builtIn: true, permissions: ROLE_PERMISSIONS.admin, org: null, districts: [] }

function localAs(): string | null {
  try {
    const q = new URLSearchParams(location.search).get('as')
    if (q !== null) sessionStorage.setItem(AS_KEY, q)
    return sessionStorage.getItem(AS_KEY) || null
  } catch {
    return null
  }
}

async function currentMe(): Promise<StaffMe> {
  const as = localAs()
  const user = as ? readUsers().find((u) => u.username === as && u.active) : undefined
  if (!user) return LOCAL_ME
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    builtIn: false,
    permissions: ROLE_PERMISSIONS[user.role],
    org: user.orgId == null ? null : await orgPlan(user.orgId),
    districts: user.districts ?? [],
  }
}

export async function login(): Promise<StaffMe> {
  return currentMe()
}
export async function getMe(): Promise<StaffMe> {
  return currentMe()
}
export function logout() {
  try {
    sessionStorage.removeItem(AS_KEY)
  } catch {
    // ignore
  }
}
export async function changeOwnPassword(): Promise<void> {
  throw new AdminRequestError('builtin_admin')
}

type StoredUser = Omit<StaffUser, 'createdAt' | 'lastLoginAt'> & { createdAt: string }
const readUsers = () => safeGet<StoredUser[]>(USERS_KEY, [])
const hydrateUser = (u: StoredUser): StaffUser => ({ ...u, orgId: u.orgId ?? null, districts: u.districts ?? [], createdAt: new Date(u.createdAt), lastLoginAt: null })

/** A manager's organization and districts (others: none), as the server checks them. */
function scopeOf(input: StaffUserInput, role: StaffUser['role'], current: Pick<StaffUser, 'orgId' | 'districts'> = { orgId: null, districts: [] }) {
  const orgId = input.orgId === undefined ? current.orgId : input.orgId
  if (orgId != null && !readOrgs().some((o) => o.id === orgId)) throw new AdminRequestError('org_invalid')
  const districts = input.districts === undefined ? current.districts : [...new Set(input.districts.map((d) => d.trim()).filter(Boolean))]
  return role === 'manager' ? { orgId: orgId ?? null, districts } : { orgId: null, districts: [] }
}

export async function listUsers(): Promise<StaffUser[]> {
  return readUsers().map(hydrateUser)
}

export async function createUser(input: StaffUserInput): Promise<StaffUser> {
  await delay(300)
  const username = (input.username ?? '').trim().toLowerCase()
  if (!/^[a-z0-9._-]{3,32}$/.test(username) || username === 'admin') throw new AdminRequestError('username_invalid')
  if (!input.displayName?.trim()) throw new AdminRequestError('display_name_required')
  if ((input.password ?? '').length < 8) throw new AdminRequestError('password_too_short')
  const users = readUsers()
  if (users.some((u) => u.username === username)) throw new AdminRequestError('username_taken')
  const role = input.role ?? 'viewer'
  const user: StoredUser = { id: Math.max(0, ...users.map((u) => u.id)) + 1, username, displayName: input.displayName.trim(), role, active: true, createdAt: new Date().toISOString(), ...scopeOf(input, role) }
  safeSet(USERS_KEY, [...users, user])
  return hydrateUser(user)
}

export async function updateUser(id: number, input: StaffUserInput): Promise<StaffUser> {
  await delay(300)
  const users = readUsers()
  const user = users.find((u) => u.id === id)
  if (!user) throw new AdminRequestError('user_not_found')
  if (input.password && input.password.length < 8) throw new AdminRequestError('password_too_short')
  if (input.displayName !== undefined && !input.displayName.trim()) throw new AdminRequestError('display_name_required')
  Object.assign(user, {
    ...scopeOf(input, input.role ?? user.role, { orgId: user.orgId ?? null, districts: user.districts ?? [] }),
    ...(input.role ? { role: input.role } : {}),
    ...(input.active !== undefined ? { active: input.active } : {}),
    ...(input.displayName ? { displayName: input.displayName.trim() } : {}),
  })
  safeSet(USERS_KEY, users)
  return hydrateUser(user)
}

type StoredSettings = Omit<AppSettings, 'updatedAt'> & { updatedAt: string | null }
function localSettings(): AppSettings {
  const s = safeGet<StoredSettings | null>(SETTINGS_KEY, null)
  return s ? { ...DEFAULT_SETTINGS, ...s, updatedAt: s.updatedAt ? new Date(s.updatedAt) : null } : DEFAULT_SETTINGS
}

export async function getSettings(): Promise<AppSettings> {
  return localSettings()
}

export async function saveSettings(input: Pick<AppSettings, 'minConsumption' | 'maxConsumption' | 'highUsageM3'>): Promise<AppSettings> {
  await delay(300)
  if (input.minConsumption != null && input.maxConsumption != null && input.minConsumption > input.maxConsumption) throw new AdminRequestError('limit_order')
  const next: StoredSettings = { ...localSettings(), ...input, updatedAt: new Date().toISOString(), updatedBy: LOCAL_ME.displayName }
  safeSet(SETTINGS_KEY, next)
  return localSettings()
}

export async function saveProgramSettings({ orgId: given, ...input }: ProgramSettingsInput): Promise<AppSettings> {
  await delay(300)
  if (![15, 30, 60].includes(input.defaultCycleDays) || Object.values(input.cycleDaysByType).some((d) => ![15, 30, 60].includes(d))) throw new AdminRequestError('cycle_invalid')
  if ([input.fieldReadingCost, input.digitalReadingCost].some((c) => c != null && (!Number.isInteger(c) || c < 0))) throw new AdminRequestError('cost_invalid')
  const me = await currentMe()
  const orgId = me.org ? me.org.id : (given ?? null)
  if (orgId != null) {
    const orgs = readOrgs()
    const org = orgs.find((o) => o.id === orgId)
    if (!org) throw new AdminRequestError('org_not_found')
    org.program = input
    safeSet(ORGS_KEY, orgs)
    return settingsFor(org)
  }
  const next: StoredSettings = { ...localSettings(), ...input, updatedAt: new Date().toISOString(), updatedBy: me.displayName }
  safeSet(SETTINGS_KEY, next)
  return localSettings()
}

// ---------------------------------------------------------------- organizations

type StoredOrg = Omit<Organization, 'startsAt' | 'endsAt' | 'createdAt' | 'subscribers' | 'managers' | 'readingsUsed' | 'state'> & {
  startsAt: string
  endsAt: string
  createdAt: string
  /** Its own reading cycles and costs, once saved. */
  program?: Pick<AppSettings, 'defaultCycleDays' | 'cycleDaysByType' | 'fieldReadingCost' | 'digitalReadingCost'>
}

/** Two demo customers: a city's water company (a yearly plan) and a region (a monthly plan, nearly used up). */
function seedOrgs(): StoredOrg[] {
  const day = 864e5
  const now = Date.now()
  return [
    { id: 1, name: 'آب و فاضلاب قم', startsAt: new Date(now - 120 * day).toISOString(), endsAt: new Date(now + 245 * day).toISOString(), readingLimit: 5000, active: true, note: 'قرارداد سالانه', createdAt: new Date(now - 120 * day).toISOString() },
    { id: 2, name: 'آبفای منطقه ۳ تهران', startsAt: new Date(now - 22 * day).toISOString(), endsAt: new Date(now + 8 * day).toISOString(), readingLimit: 40, active: true, note: 'حساب آزمایشی یک‌ماهه', createdAt: new Date(now - 22 * day).toISOString() },
  ]
}

function readOrgs(): StoredOrg[] {
  const saved = safeGet<StoredOrg[] | null>(ORGS_KEY, null)
  if (saved) return saved
  const seeded = seedOrgs()
  safeSet(ORGS_KEY, seeded)
  return seeded
}

const hydrateOrg = (o: StoredOrg) => ({ ...o, startsAt: new Date(o.startsAt), endsAt: new Date(o.endsAt), createdAt: new Date(o.createdAt) })

/** Demo subscribers' organization when none was saved: districts 1–2 → Qom, 3 → Tehran region 3, others none. */
function defaultOrgOf(district: string, id: string): number | null {
  if (id === SAMPLE_SUBSCRIPTION.id) return 1
  if (district === 'ناحیه ۱' || district === 'ناحیه ۲') return 1
  if (district === 'ناحیه ۳') return 2
  return null
}

/** Readings counted against the plan: one per subscription and period, submitted while it runs. */
function usedBy(o: StoredOrg, records: Submission[], subscribers: Subscriber[]): number {
  const mine = new Set(subscribers.filter((s) => s.orgId === o.id).map((s) => s.id))
  const from = Date.parse(o.startsAt)
  const to = Date.parse(o.endsAt)
  return new Set(records.filter((r) => mine.has(r.subscriptionId) && r.submittedAt.getTime() >= from && r.submittedAt.getTime() < to).map((r) => `${r.subscriptionId}|${r.periodCode}`)).size
}

async function orgPlan(id: number): Promise<OrgPlan | null> {
  const o = readOrgs().find((x) => x.id === id)
  if (!o) return null
  const used = usedBy(o, await listSubmissions(), await listSubscribers())
  const h = hydrateOrg(o)
  return { id: o.id, name: o.name, startsAt: h.startsAt, endsAt: h.endsAt, readingLimit: o.readingLimit, readingsUsed: used, state: orgState(h, used) }
}

const settingsFor = (o: StoredOrg | undefined): AppSettings => (o?.program ? { ...localSettings(), ...o.program } : localSettings())

export async function listOrgs(): Promise<Organization[]> {
  const records = await listSubmissions()
  const subscribers = await listSubscribers()
  const users = readUsers()
  return readOrgs().map((o) => {
    const used = usedBy(o, records, subscribers)
    const h = hydrateOrg(o)
    return {
      ...h,
      subscribers: subscribers.filter((s) => s.orgId === o.id).length,
      managers: users.filter((u) => u.orgId === o.id && u.active).length,
      readingsUsed: used,
      state: orgState(h, used),
    }
  })
}

export async function saveOrg(id: number | null, input: OrganizationInput): Promise<Organization> {
  await delay(300)
  const name = input.name.trim()
  if (!name) throw new AdminRequestError('org_name_required')
  if (!(input.endsAt > input.startsAt)) throw new AdminRequestError('org_dates_invalid')
  if (input.readingLimit != null && (!Number.isInteger(input.readingLimit) || input.readingLimit < 0)) throw new AdminRequestError('org_limit_invalid')
  const orgs = readOrgs()
  const fields = { name, startsAt: input.startsAt.toISOString(), endsAt: input.endsAt.toISOString(), readingLimit: input.readingLimit, active: input.active, note: input.note?.trim() || null }
  let saved: StoredOrg
  if (id == null) {
    saved = { id: Math.max(0, ...orgs.map((o) => o.id)) + 1, ...fields, createdAt: new Date().toISOString() }
    orgs.push(saved)
  } else {
    const found = orgs.find((o) => o.id === id)
    if (!found) throw new AdminRequestError('org_not_found')
    saved = Object.assign(found, fields)
  }
  safeSet(ORGS_KEY, orgs)
  return (await listOrgs()).find((o) => o.id === saved.id)!
}

type StoredFinal = Omit<FinalRequest, 'createdAt' | 'sentAt' | 'expiresAt'> & { createdAt: string; sentAt: string | null; expiresAt: string | null }
type StoredBlocked = Omit<BlockedReading, 'at'> & { at: string }
const hydrateFinal = (f: StoredFinal): FinalRequest => ({ ...f, createdAt: new Date(f.createdAt), sentAt: f.sentAt ? new Date(f.sentAt) : null, expiresAt: f.expiresAt ? new Date(f.expiresAt) : null })

export async function listFinalRequests(): Promise<FinalRequest[]> {
  return safeGet<StoredFinal[]>(FINALS_KEY, []).map(hydrateFinal)
}

/** In this mode the link is the demo link; nothing is sent. */
export async function createFinalRequest(input: FinalRequestInput): Promise<FinalRequestCreated> {
  await delay(400)
  const sub = (await listSubscribers()).find((s) => s.id === input.subscriptionId.trim())
  if (!sub) throw new AdminRequestError('subscription_not_found')
  const all = safeGet<StoredFinal[]>(FINALS_KEY, []).map((f) => (f.subscriptionId === sub.id && f.status === 'waiting' ? { ...f, status: 'cancelled' as const, url: null, smsText: null } : f))
  const url = `${location.origin}/r/${DEMO_TOKEN}`
  const request: StoredFinal = {
    id: Math.max(0, ...all.map((f) => f.id)) + 1,
    subscriptionId: sub.id,
    district: sub.district,
    type: sub.type,
    note: input.note?.trim() || null,
    requestedBy: LOCAL_ME.displayName,
    createdAt: new Date().toISOString(),
    sentAt: null,
    expiresAt: new Date(Date.now() + 14 * 864e5).toISOString(),
    url,
    smsText: `مشترک گرامی، لطفاً برای ثبت کنتورخوانی پایانی (تخلیه واحد)، لینک اختصاصی زیر را باز کنید:\n${url}\n\nYOOZMETERS`,
    status: 'waiting',
    reading: null,
    trackingCode: null,
  }
  safeSet(FINALS_KEY, [request, ...all])
  return { ...hydrateFinal(request), sent: false, hasPhone: !!sub.phone }
}

/**
 * The manager dashboard from the demo records (and this browser's reviews):
 * the signed-in manager's organization (and districts), or `orgId`'s, or everything.
 */
export async function getManagerOverview(orgId: number | null = null): Promise<ManagerOverview> {
  await delay(300)
  const me = await currentMe()
  if (me.org && !planOpen(me.org.state)) throw new PlanInactiveError(me.org.state)
  const scopeOrg = me.org ? me.org.id : orgId
  const org = scopeOrg == null ? undefined : readOrgs().find((o) => o.id === scopeOrg)
  if (scopeOrg != null && !org) throw new AdminRequestError('org_not_found')
  const settings = settingsFor(org)
  const inScope = (s: { orgId: number | null; district: string }) => (scopeOrg == null || s.orgId === scopeOrg) && (me.districts.length === 0 || me.districts.includes(s.district))
  const subscribers = (await listSubscribers()).filter(inScope)
  const ids = new Set(subscribers.map((s) => s.id))
  const records = (await listSubmissions()).filter((r) => ids.has(r.subscriptionId))
  const readings = demoVerifiedReadings(records)
  const blocked = [
    ...safeGet<StoredBlocked[]>(BLOCKED_KEY, []).map((b) => ({ ...b, at: new Date(b.at) })),
    ...demoBlocked(records, settings.maxConsumption),
  ].filter((b) => ids.has(b.subscriptionId))
  const types = [...new Set(subscribers.map((s) => s.type).filter(Boolean))]
  return {
    generatedAt: new Date(),
    org: scopeOrg == null ? null : await orgPlan(scopeOrg),
    organizations: me.org ? [] : readOrgs().map((o) => ({ id: o.id, name: o.name })),
    settings,
    currentPeriods: types.map((type) => ({ type, ...currentPeriod(type, settings) })),
    subscribers: subscribers.map((s, i) => {
      const submitted = records.some((r) => r.subscriptionId === s.id)
      return { id: s.id, district: s.district, type: s.type, meterDigits: s.meterDigits, hasPhone: !!s.phone || i % 7 !== 3, history: s.history, linkSent: submitted || i % 5 !== 2, linkOpened: submitted || i % 4 === 1 }
    }),
    readings,
    periodStats: demoPeriodStats(readings, records, subscribers.length, blocked),
    blocked,
    finalRequests: (await listFinalRequests()).filter((f) => ids.has(f.subscriptionId)),
  }
}

/** The sample subscription, the demo records' subscriptions, and what was saved in this browser. */
export async function listSubscribers(): Promise<Subscriber[]> {
  const saved = safeGet<Record<string, Subscriber>>(SUBSCRIBERS_KEY, {})
  const byId = new Map<string, Subscriber>()
  const sample = SAMPLE_SUBSCRIPTION
  byId.set(sample.id, { id: sample.id, address: sample.address, district: '—', type: sample.type, phone: null, previousReading: sample.previousReading, previousReadingDate: sample.previousReadingDate, meterDigits: sample.meterDigits, history: SAMPLE_HISTORY, meterSerials: [DEMO_METER_SERIAL], orgId: defaultOrgOf('—', sample.id) })
  for (const d of demoSubmissions())
    if (!byId.has(d.subscriptionId))
      byId.set(d.subscriptionId, { id: d.subscriptionId, address: d.address, district: d.district, type: d.type, phone: null, previousReading: d.previousReading, previousReadingDate: null, meterDigits: d.digits, history: d.history, meterSerials: [], orgId: defaultOrgOf(d.district, d.subscriptionId) })
  for (const s of Object.values(saved)) byId.set(s.id, { ...s, orgId: s.orgId === undefined ? defaultOrgOf(s.district, s.id) : s.orgId })
  return [...byId.values()].sort((a, b) => a.id.localeCompare(b.id))
}

export async function saveSubscriber(input: SubscriberInput): Promise<void> {
  await delay(300)
  if (!/^\d{8}$/.test(input.id)) throw new AdminRequestError('id must be 8 digits')
  const previousReading = normalizeReading(input.previousReading || '0', input.meterDigits)
  if (previousReading === null) throw new AdminRequestError('previous_reading_invalid')
  if (input.orgId != null && !readOrgs().some((o) => o.id === input.orgId)) throw new AdminRequestError('org_invalid')
  const saved = safeGet<Record<string, Subscriber>>(SUBSCRIBERS_KEY, {})
  const current = (await listSubscribers()).find((s) => s.id === input.id)
  saved[input.id] = { ...input, district: input.district || '—', previousReading, history: current?.history ?? [], orgId: input.orgId === undefined ? (current?.orgId ?? null) : input.orgId }
  safeSet(SUBSCRIBERS_KEY, saved)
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
