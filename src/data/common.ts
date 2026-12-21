/** Pieces shared by both data sources (store.local.ts and store.api.ts). */
import { generateDemoSubmissions } from './demoSeed'
import { PLACEHOLDER_PREVIOUS_READING } from './fakeAddress'
import { ApiError } from '@/api'
import { isFinalPeriod } from './periods'
import {
  METER_DIGITS,
  type AppSettings,
  type LinkProblem,
  type OrgState,
  type Permission,
  type Role,
  type Submission,
  type SubmissionStatus,
  type SubmitReadingResult,
  type Subscription,
  type VerifiedReading,
} from './types'

/** The designs' sample subscription, with the counter fixed at 5 digits. */
export const SAMPLE_SUBSCRIPTION: Subscription = {
  id: '48271569',
  address: 'قم، بلوار امین، کوچه ۲۴، پلاک ۱۸، واحد ۲',
  utilityName: 'شرکت آب و فاضلاب',
  type: 'خانگی',
  period: { label: 'مهر و آبان ۱۴۰۵', code: '1405-05' },
  status: 'pending',
  deadline: '۲۰ آبان ۱۴۰۵',
  previousReading: PLACEHOLDER_PREVIOUS_READING,
  previousReadingDate: 'شهریور ۱۴۰۵',
  meterDigits: METER_DIGITS,
}

/** Consumption of the sample subscription's last periods (m³), oldest first (none: the previous reading is a placeholder zero). */
export const SAMPLE_HISTORY: number[] = []

/** The personal link can't be used: unknown or replaced, expired, or its subscription is not defined. */
export class LinkError extends Error {
  readonly problem: LinkProblem
  /** Expired links: a new one can be sent to the phone on file. */
  readonly canRenew: boolean
  constructor(problem: LinkProblem, canRenew = false) {
    super(`link_${problem}`)
    this.name = 'LinkError'
    this.problem = problem
    this.canRenew = canRenew
  }
}

/** «درخواست لینک جدید» refused: no phone on file, or asked again too soon. */
export class RenewError extends Error {
  readonly reason: 'no_phone' | 'too_soon' | 'invalid'
  constructor(reason: 'no_phone' | 'too_soon' | 'invalid') {
    super(`renew_${reason}`)
    this.name = 'RenewError'
    this.reason = reason
  }
}

/** This period's reading was already submitted; carries its receipt. */
export class AlreadySubmittedError extends Error {
  readonly receipt: SubmitReadingResult
  constructor(receipt: SubmitReadingResult) {
    super('already_submitted')
    this.name = 'AlreadySubmittedError'
    this.receipt = receipt
  }
}

/** No answer from the server (offline, timeout): nothing was confirmed, try again. */
export function isConnectionError(e: unknown): boolean {
  return (e instanceof ApiError && (e.kind === 'network' || e.kind === 'timeout' || e.isServerError)) || (e instanceof TypeError && /fetch/i.test(e.message))
}

/**
 * The admin panel needs a sign-in (`needed`), the server has no admin access
 * configured at all (`unconfigured`), or the user's role doesn't allow it (`forbidden`).
 */
export class AdminAuthError extends Error {
  readonly reason: 'needed' | 'unconfigured' | 'forbidden'
  constructor(reason: 'needed' | 'unconfigured' | 'forbidden') {
    super(`admin_${reason}`)
    this.name = 'AdminAuthError'
    this.reason = reason
  }
}

export type ReviewInput = { status: SubmissionStatus; reviewer?: string; rejectReason?: string; approvedReading?: string }
export type StoredReview = Pick<Submission, 'status' | 'reviewer' | 'rejectReason' | 'approvedReading'> & { reviewedAt: string }

/** Applies a review over a record. A review replaces every review field, so nothing stale survives. */
export function withReview(s: Submission, r: StoredReview | undefined): Submission {
  if (!r) return s
  const pending = r.status === 'pending'
  return {
    ...s,
    status: r.status,
    reviewer: pending ? undefined : r.reviewer,
    reviewedAt: pending ? undefined : new Date(r.reviewedAt),
    rejectReason: r.status === 'rejected' ? r.rejectReason : undefined,
    approvedReading: r.status === 'approved' ? r.approvedReading : undefined,
  }
}

let demoCache: Submission[] | null = null
/** The admin panel's fixed demo records (generated in the browser). */
export function demoSubmissions(): Submission[] {
  return (demoCache ??= generateDemoSubmissions(64))
}

export const newestFirst = (a: Submission, b: Submission) => b.submittedAt.getTime() - a.submittedAt.getTime()

/** The scanned QR code is another meter's, missing, or the subscription has no meter to check against. */
export class MeterMismatchError extends Error {
  readonly reason: 'meter_mismatch' | 'meter_code_required' | 'meter_not_registered'
  constructor(reason: 'meter_mismatch' | 'meter_code_required' | 'meter_not_registered') {
    super(reason)
    this.name = 'MeterMismatchError'
    this.reason = reason
  }
}

/** Same rule as the server: all digits → as is; else the longest run of 6+ digits; else the text. */
export function extractSerial(code: string): string | null {
  const text = code
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .trim()
  if (!text) return null
  if (/^\d+$/.test(text)) return text.slice(0, 64)
  const runs = (text.match(/\d{6,}/g) ?? []).sort((a, b) => b.length - a.length)
  return (runs[0] ?? text).slice(0, 64)
}

/**
 * «شرط جلوگیری»: the consumption since the previous reading is outside the
 * allowed range, so the reading was not saved. The subscriber should check the digits.
 */
export class ReadingRangeError extends Error {
  constructor() {
    super('reading_out_of_range')
    this.name = 'ReadingRangeError'
  }
}

/**
 * The signed-in manager's organization plan is not running (expired, not
 * started yet or suspended): the dashboard is closed until it is renewed.
 */
export class PlanInactiveError extends Error {
  readonly reason: OrgState
  constructor(reason: OrgState) {
    super('plan_inactive')
    this.name = 'PlanInactiveError'
    this.reason = reason
  }
}

/** Where an organization's plan stands at `now` (same rule as the servers). */
export function orgState(o: { active: boolean; startsAt: Date; endsAt: Date; readingLimit: number | null }, used: number, now = Date.now()): OrgState {
  if (!o.active) return 'suspended'
  if (now < o.startsAt.getTime()) return 'not_started'
  if (now >= o.endsAt.getTime()) return 'expired'
  if (o.readingLimit != null && used >= o.readingLimit) return 'limit_reached'
  return 'active'
}

/** The manager dashboard is open while the plan runs (also once its readings are used up). */
export const planOpen = (state: OrgState) => state === 'active' || state === 'limit_reached'

/** A staff request the server refused, with its error code (e.g. username_taken). */
export class AdminRequestError extends Error {
  readonly code: string
  constructor(code: string) {
    super(code)
    this.name = 'AdminRequestError'
    this.code = code
  }
}

/** What each role may do — the same table as the server's. */
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  admin: [
    'dashboard', 'readings.view', 'readings.review', 'subscribers.view', 'subscribers.manage', 'links.manage', 'settings.manage', 'users.manage',
    'manager.view', 'program.manage', 'final.request', 'orgs.manage',
  ],
  reviewer: ['dashboard', 'readings.view', 'readings.review', 'subscribers.view'],
  operator: ['dashboard', 'readings.view', 'subscribers.view', 'subscribers.manage', 'links.manage', 'final.request'],
  viewer: ['dashboard', 'readings.view', 'subscribers.view'],
  manager: ['manager.view', 'program.manage', 'final.request'],
}

/** Default rules (also the server's defaults). */
export const DEFAULT_SETTINGS: AppSettings = {
  minConsumption: 0,
  maxConsumption: 200,
  highUsageM3: 60,
  defaultCycleDays: 30,
  cycleDaysByType: {},
  fieldReadingCost: null,
  digitalReadingCost: null,
  updatedAt: null,
  updatedBy: null,
}

/** m³ since `previous` (null when there is nothing to compare: none, or zero = a new meter). Same rule as the server. */
export function consumptionSince(previous: string | null, reading: string, digits: number, rollover: boolean): number | null {
  if (previous == null || !/^\d+$/.test(previous)) return null
  const prev = Number(previous)
  if (prev === 0) return null
  const cur = Number(reading)
  if (cur >= prev) return cur - prev
  return rollover ? 10 ** digits - prev + cur : cur - prev
}

/** «شرط جلوگیری», as the server applies it. */
export function withinAllowedRange(settings: AppSettings, previous: string | null, reading: string, digits: number, rollover: boolean): boolean {
  const used = consumptionSince(previous, reading, digits, rollover)
  if (used === null) return true
  if (used < 0) return false
  return (settings.minConsumption == null || used >= settings.minConsumption) && (settings.maxConsumption == null || used <= settings.maxConsumption)
}

/** A reading typed by staff, made `digits` long: '0' → '0000'. null when it doesn't fit. */
export function normalizeReading(value: string, digits: number): string | null {
  const v = value.replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776)).trim()
  if (!/^\d+$/.test(v)) return null
  const n = v.replace(/^0+/, '')
  return n.length > digits ? null : n.padStart(digits, '0')
}

/** A verified reading as the server sends it; the rest is worked out here (same rules everywhere). */
export type RawVerifiedReading = Omit<VerifiedReading, 'consumption' | 'aiConfirmed' | 'corrected' | 'final'>

export function deriveVerified(r: RawVerifiedReading): VerifiedReading {
  return {
    ...r,
    consumption: consumptionSince(r.previousReading, r.reading, r.digits, r.rolloverAcknowledged),
    aiConfirmed: r.ocrReading != null && r.ocrReading === r.reading,
    corrected: r.reading !== r.submittedReading,
    final: isFinalPeriod(r.periodCode),
  }
}
