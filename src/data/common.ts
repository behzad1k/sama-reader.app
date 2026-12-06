/** Pieces shared by both data sources (store.local.ts and store.api.ts). */
import { generateDemoSubmissions } from './demoSeed'
import { PLACEHOLDER_PREVIOUS_READING } from './fakeAddress'
import { ApiError } from '@/api'
import { METER_DIGITS, type LinkProblem, type Submission, type SubmissionStatus, type SubmitReadingResult, type Subscription } from './types'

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
 * The admin panel needs the staff password (`needed`), or the server has no
 * password configured at all (`unconfigured`).
 */
export class AdminAuthError extends Error {
  readonly reason: 'needed' | 'unconfigured'
  constructor(reason: 'needed' | 'unconfigured') {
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
