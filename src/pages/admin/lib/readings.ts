import type { Submission, SubmissionStatus } from '@/data/types'

/** Reviewer name used for actions taken in this panel. */
export const REVIEWER = 'کارشناس'

export const DISTRICTS = ['ناحیه ۱', 'ناحیه ۲', 'ناحیه ۳', 'ناحیه ۴']

/**
 * Consumption in m³ between the previous reading and `reading` (by default the
 * approved or submitted one). A lower reading only counts as consumption when
 * the subscriber confirmed the counter rolled over; otherwise it is null.
 */
export function consumption(s: Submission, reading: string = s.approvedReading ?? s.reading): number | null {
  if (s.previousReading == null) return null
  const current = Number.parseInt(reading, 10)
  const previous = Number.parseInt(s.previousReading, 10)
  if (current < previous) return s.rolloverAcknowledged ? 10 ** s.digits - previous + current : null
  return current - previous
}

/**
 * One row per subscription and period: when a subscriber submitted again, keep
 * the latest submission and note how many there were. `list` must be newest first.
 */
export function mergeBySubscription(list: Submission[]): Submission[] {
  const rows = new Map<string, Submission>()
  for (const s of list) {
    const key = `${s.subscriptionId}|${s.periodCode}`
    const kept = rows.get(key)
    if (!kept) rows.set(key, s)
    else rows.set(key, { ...kept, attempts: (kept.attempts ?? 1) + 1, earlierIds: [...(kept.earlierIds ?? []), s.id] })
  }
  return [...rows.values()]
}

/** Average consumption of the subscriber's previous periods. */
export function averageConsumption(s: Submission): number {
  return s.history.reduce((sum, n) => sum + n, 0) / Math.max(1, s.history.length)
}

/** No prior record: this is the subscription's first reading (shown as «جدید», not a warning). */
export function isNewRecord(s: Submission): boolean {
  return s.previousReading == null
}

export const NEW_RECORD_LABEL = 'جدید · بدون کنتورخوانی قبلی'

export type Flag = 'lower' | 'high' | 'manual' | 'corrected' | 'lowConfidence'
export type FlagTone = 'danger' | 'warn' | 'brand'

/** Why a submission deserves a closer look (computed from what was submitted). */
export function flagsOf(s: Submission): Flag[] {
  const flags: Flag[] = []
  if (s.previousReading != null && Number.parseInt(s.reading, 10) < Number.parseInt(s.previousReading, 10)) flags.push('lower')
  const used = consumption(s, s.reading)
  // Unusual only compared with the subscriber's own past periods (none while the previous reading is a placeholder).
  if (used !== null && s.history.length > 0 && used > Math.max(40, averageConsumption(s) * 2.5)) flags.push('high')
  if (s.entry === 'manual') flags.push('manual')
  else if (s.ocrReading && s.ocrReading !== s.reading) flags.push('corrected')
  if (s.entry === 'auto' && s.ocrConfidence !== null && s.ocrConfidence < 0.65) flags.push('lowConfidence')
  return flags
}

export const FLAGS: Record<Flag, { label: string; tone: FlagTone }> = {
  lower: { label: 'کمتر از کنتورخوانی قبلی', tone: 'danger' },
  high: { label: 'مصرف غیرعادی', tone: 'warn' },
  manual: { label: 'ورود دستی', tone: 'brand' },
  corrected: { label: 'اصلاح‌شده از سوی مشترک', tone: 'brand' },
  lowConfidence: { label: 'اطمینان پایین OCR', tone: 'warn' },
}

export const FLAG_ORDER = Object.keys(FLAGS) as Flag[]

/** Longer explanation of each flag, shown in the review drawer. */
export const FLAG_EXPLANATIONS: Record<Flag, string> = {
  lower:
    'عدد ثبت‌شده از کنتورخوانی قبلی کمتر است: یا یک رقم اشتباه است، یا کنتور از صفر شروع شده یا تعویض شده.',
  high: 'مصرف این دوره خیلی بیشتر از میانگین دوره‌های قبلی همین مشترک است.',
  manual: 'مشترک عدد را خودش وارد کرده و سامانه آن را از عکس نخوانده است. عدد را با عکس مقایسه کنید.',
  corrected: 'مشترک عددی را که سامانه خوانده بود تغییر داده است.',
  lowConfidence: 'سامانه هنگام خواندن عدد مطمئن نبوده است.',
}

export const REJECT_REASONS = [
  'عکس ناخوانا است',
  'عدد ثبت‌شده با عکس همخوانی ندارد',
  'عکس متعلق به کنتور این اشتراک نیست',
  'عکس از روی صفحه یا عکس دیگر گرفته شده',
  'نیاز به کنتورخوانی حضوری مأمور',
]

export const STATUS_LABELS: Record<SubmissionStatus, string> = {
  pending: 'در انتظار بررسی',
  approved: 'تأییدشده',
  rejected: 'ردشده',
}

/** Status cards double as the main filter; «suspicious» = pending with flags. */
export type StatusFilter = SubmissionStatus | 'all' | 'suspicious'
