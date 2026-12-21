/**
 * Reading periods on the Persian calendar (Iran time), the same rules as both
 * servers: 30 days = a month (1405-09), 15 = half a month (1405-09-1 /
 * 1405-09-2), 60 = two months (1405-B5). A final reading (subscriber moving
 * out) has its own period, F-{request id}.
 */
import type { AppSettings, CycleDays } from './types'

const FA_MONTHS = ['فروردین', 'اردیبهشت', 'خرداد', 'تیر', 'مرداد', 'شهریور', 'مهر', 'آبان', 'آذر', 'دی', 'بهمن', 'اسفند']
const faNum = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])
const JALALI = new Intl.DateTimeFormat('en-US-u-ca-persian-nu-latn', { timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric' })
/** Iran time (no daylight saving since 2022). */
const IRAN_OFFSET_MS = 3.5 * 3600e3

export const CYCLE_LABELS: Record<CycleDays, string> = { 15: 'هر ۱۵ روز', 30: 'ماهی یک بار', 60: 'هر دو ماه' }
export const FINAL_PERIOD_LABEL = 'کنتورخوانی پایانی (تخلیه واحد)'
export const isFinalPeriod = (code: string) => code.startsWith('F-')

function jalali(at: Date) {
  const parts = JALALI.formatToParts(new Date(at.getTime() + IRAN_OFFSET_MS))
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value)
  return { y: get('year'), m: get('month'), d: get('day') }
}

export const faDate = (at: Date) => {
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

export type Period = { code: string; label: string; deadline: string; cycleDays: number }

/** The period open at `at` for a cycle of `cycleDays`; deadline = its last day. */
export function periodFor(cycleDays: number, at = new Date()): Period {
  const key = periodKey(cycleDays, at)
  let last = at
  for (let i = 1; i <= 62; i++) {
    const next = new Date(at.getTime() + i * 864e5)
    if (periodKey(cycleDays, next).code !== key.code) break
    last = next
  }
  return { ...key, deadline: faDate(last), cycleDays }
}

export const cycleOf = (type: string, s: AppSettings): CycleDays => s.cycleDaysByType[type] ?? s.defaultCycleDays

/** The period a subscription of this type is in now. */
export const currentPeriod = (type: string, s: AppSettings) => periodFor(cycleOf(type, s))

/** Days in a period, from its code (null for a final reading or an unknown code). */
export function periodCycleDays(code: string): CycleDays | null {
  if (/^\d{4}-\d{2}-[12]$/.test(code)) return 15
  if (/^\d{4}-B[1-6]$/.test(code)) return 60
  if (/^\d{4}-\d{2}$/.test(code)) return 30
  return null
}

/**
 * The calendar month a period belongs to (two-month periods: their second
 * month), for monthly trends across cycles. null for a final reading.
 */
export function monthOfPeriod(code: string): { key: string; label: string } | null {
  const m = code.match(/^(\d{4})-(?:B([1-6])|(\d{2}))(?:-[12])?$/)
  if (!m) return null
  const month = m[2] ? Number(m[2]) * 2 : Number(m[3])
  if (month < 1 || month > 12) return null
  return { key: `${m[1]}-${String(month).padStart(2, '0')}`, label: `${FA_MONTHS[month - 1]} ${faNum(Number(m[1]))}` }
}

/** The month (key, label) `at` falls in. */
export function monthAt(at: Date): { key: string; label: string } {
  return monthOfPeriod(periodFor(30, at).code)!
}
