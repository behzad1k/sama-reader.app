/**
 * What the manager dashboard shows, worked out from verified readings only
 * (ManagerOverview). Periods of different cycles (15 / 30 / 60 days) are
 * grouped by calendar month; comparisons of consumption use a 30-day
 * equivalent, so a 15-day reading is not «low» next to a monthly one.
 */
import { monthAt, monthOfPeriod, periodCycleDays } from '@/data/periods'
import { formatNumber, toFa } from '@/lib/fa'
import type { AppSettings, BlockedReading, ManagerOverview, ManagerSubscriber, PeriodStat, VerifiedReading } from '@/data/types'

/** Why a verified reading may still be wrong («مشکوک به کنتورخوانی اشتباه»), or its consumption is unusual. */
export type Flag = 'blocked' | 'aiMismatch' | 'corrected' | 'rollover' | 'high' | 'spike' | 'drop' | 'zero' | 'peer'

export const FLAGS: Record<Flag, { label: string; hint: string; group: 'wrong' | 'usage' }> = {
  blocked: { label: 'عدد ناممکن', hint: 'پیش از این کنتورخوانی، عددی وارد کرده بود که «شرط جلوگیری» نپذیرفت', group: 'wrong' },
  aiMismatch: { label: 'ناهمخوان با هوش مصنوعی', hint: 'هوش مصنوعی از عکس عدد دیگری خوانده است', group: 'wrong' },
  corrected: { label: 'اصلاح کارشناس', hint: 'کارشناس عدد اعلام‌شده را اصلاح و تأیید کرده است', group: 'wrong' },
  rollover: { label: 'دور کامل کنتور', hint: 'کنتور از صفر دوباره شروع کرده یا تعویض شده است', group: 'wrong' },
  high: { label: 'پرمصرف', hint: 'مصرف (معادل ماهانه) از سقف پرمصرفی بیشتر است', group: 'usage' },
  spike: { label: 'جهش مصرف', hint: 'بیش از دو برابر میانگین خود مشترک', group: 'usage' },
  drop: { label: 'افت شدید', hint: 'کمتر از ۴۰٪ میانگین خود مشترک', group: 'usage' },
  zero: { label: 'بدون مصرف', hint: 'مصرف صفر، در حالی که معمولاً مصرف دارد', group: 'usage' },
  peer: { label: 'بالاتر از هم‌گروه', hint: 'بیش از سه برابر میانه مشترکین هم‌نوع', group: 'usage' },
}
export const FLAG_ORDER = Object.keys(FLAGS) as Flag[]

export type Row = VerifiedReading & {
  month: string | null
  monthLabel: string | null
  /** m³ per 30 days (null: nothing to compare with). */
  monthly: number | null
  /** The subscriber's own usual consumption per 30 days (null: no history). */
  baseline: number | null
  flags: Flag[]
}

export type Month = { key: string; label: string }

export type MonthStat = {
  key: string
  label: string
  readings: number
  subscribers: number
  withUsage: number
  total: number
  average: number
  aiConfirmed: number
  /** verified subscribers ÷ all subscribers */
  coverage: number
  high: number
  suspicious: number
  blocked: number
  linksIssued: number
  linksSent: number
  linksOpened: number
  submitted: number
  approved: number
  rejected: number
  /** Estimated fall in reading cost against reading everyone with an agent, 0–1 (null: costs not set). */
  costReduction: number | null
  /** Rial saved this month (null: costs not set). */
  saved: number | null
}

export type GroupStat = { key: string; readings: number; total: number; average: number; high: number }

export type Segment = 'noPhone' | 'notSent' | 'notOpened' | 'noReading'
export const SEGMENTS: Record<Segment, { label: string; action: string }> = {
  noPhone: { label: 'شماره همراه ثبت نشده', action: 'گرفتن شماره همراه (هنگام پرداخت قبض، تماس یا آخرین مراجعه مأمور)' },
  notSent: { label: 'هنوز پیامکی نگرفته', action: 'ارسال لینک پیامکی از «لینک‌های پیامک»' },
  notOpened: { label: 'پیامک را باز نکرده', action: 'پیامک یادآوری و تماس تلفنی کوتاه' },
  noReading: { label: 'لینک را باز کرده، کنتورخوانی تأییدشده ندارد', action: 'راهنمایی برای عکس‌برداری؛ پیگیری کنتورخوانی‌های ردشده' },
}
export const SEGMENT_ORDER = Object.keys(SEGMENTS) as Segment[]

export const median = (xs: number[]) => {
  if (!xs.length) return 0
  const s = [...xs].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const round1 = (n: number) => Math.round(n * 10) / 10

/** Consumption per 30 days for a reading of this period. */
const per30 = (consumption: number | null, periodCode: string) => {
  if (consumption == null) return null
  const days = periodCycleDays(periodCode)
  return days ? (consumption * 30) / days : consumption
}

/** Every verified reading with its month, 30-day consumption, the subscriber's baseline and its flags. */
export function analyse(o: ManagerOverview): Row[] {
  const subs = new Map(o.subscribers.map((s) => [s.id, s]))
  const blockedKeys = new Set(o.blocked.map((b) => `${b.subscriptionId}|${b.periodCode}`))
  const byPeriodType = new Map<string, number[]>()
  const bySub = new Map<string, VerifiedReading[]>()
  for (const r of o.readings) {
    const m = per30(r.consumption, r.periodCode)
    if (m != null && m >= 0) {
      const k = `${r.periodCode}|${r.type}`
      byPeriodType.set(k, [...(byPeriodType.get(k) ?? []), m])
    }
    bySub.set(r.subscriptionId, [...(bySub.get(r.subscriptionId) ?? []), r])
  }
  const high = o.settings.highUsageM3

  return o.readings.map((r) => {
    const month = monthOfPeriod(r.periodCode)
    const monthly = per30(r.consumption, r.periodCode)
    // The subscriber's usual consumption: its earlier verified readings, else the history on file.
    const earlier = (bySub.get(r.subscriptionId) ?? [])
      .filter((x) => x.submittedAt < r.submittedAt && !x.final)
      .map((x) => per30(x.consumption, x.periodCode))
      .filter((x): x is number => x != null && x >= 0)
    const history = subs.get(r.subscriptionId)?.history ?? []
    // Approving a reading adds it to the history: leave it out.
    const own = history.length && history[history.length - 1] === r.consumption ? history.slice(0, -1) : history
    const base = earlier.length >= 2 ? earlier : own
    const baseline = base.length ? mean(base) : null

    const flags: Flag[] = []
    if (blockedKeys.has(`${r.subscriptionId}|${r.periodCode}`)) flags.push('blocked')
    if (r.ocrReading != null && r.ocrReading !== r.reading) flags.push('aiMismatch')
    if (r.corrected) flags.push('corrected')
    if (r.rolloverAcknowledged) flags.push('rollover')
    if (monthly != null && !r.final) {
      if (monthly >= high) flags.push('high')
      if (baseline != null && baseline > 0) {
        if (monthly > baseline * 2 && monthly - baseline >= 10) flags.push('spike')
        else if (monthly === 0 && baseline >= 3) flags.push('zero')
        else if (monthly < baseline * 0.4 && baseline >= 5) flags.push('drop')
      }
      const peers = byPeriodType.get(`${r.periodCode}|${r.type}`) ?? []
      if (peers.length >= 5 && monthly > median(peers) * 3 && monthly >= 15) flags.push('peer')
    }
    return { ...r, month: month?.key ?? null, monthLabel: month?.label ?? null, monthly, baseline, flags }
  })
}

const isWrong = (r: Row) => r.flags.some((f) => FLAGS[f].group === 'wrong')
export const isSuspicious = isWrong
export const isUnusual = (r: Row) => r.flags.some((f) => FLAGS[f].group === 'usage')

/** Months that have data, oldest first. */
export function monthsOf(rows: Row[], stats: PeriodStat[], blocked: BlockedReading[]): Month[] {
  const all = new Map<string, string>()
  const add = (code: string) => {
    const m = monthOfPeriod(code)
    if (m) all.set(m.key, m.label)
  }
  for (const r of rows) add(r.periodCode)
  for (const s of stats) add(s.periodCode)
  for (const b of blocked) add(b.periodCode)
  return [...all].map(([key, label]) => ({ key, label })).sort((a, b) => a.key.localeCompare(b.key))
}

export type Filter = { district: string; type: string }
export const matches = (f: Filter, x: { district: string; type: string }) => (!f.district || x.district === f.district) && (!f.type || x.type === f.type)

/** One month's figures (verified readings in `rows`, already filtered). */
export function monthStat(month: Month, rows: Row[], o: ManagerOverview, subscribers: ManagerSubscriber[], f: Filter): MonthStat {
  const inMonth = rows.filter((r) => r.month === month.key && !r.final)
  const withUsage = inMonth.filter((r) => r.consumption != null && r.consumption >= 0)
  const total = withUsage.reduce((a, r) => a + (r.consumption ?? 0), 0)
  const subs = new Set(inMonth.map((r) => r.subscriptionId)).size
  // Counts per period are not split by district or type: shown only without those filters.
  const stats = !f.district && !f.type ? o.periodStats.filter((s) => monthOfPeriod(s.periodCode)?.key === month.key) : []
  const sum = (k: keyof PeriodStat) => stats.reduce((a, s) => a + (s[k] as number), 0)
  const blocked = o.blocked.filter((b) => monthOfPeriod(b.periodCode)?.key === month.key && matches(f, b)).length
  const coverage = subscribers.length ? Math.min(1, subs / subscribers.length) : 0
  const { fieldReadingCost: field, digitalReadingCost: digital } = o.settings
  const costReduction = field ? coverage * (1 - (digital ?? 0) / field) : null
  const saved = field ? subs * (field - (digital ?? 0)) : null
  return {
    key: month.key,
    label: month.label,
    readings: inMonth.length,
    subscribers: subs,
    withUsage: withUsage.length,
    total,
    average: withUsage.length ? round1(total / withUsage.length) : 0,
    aiConfirmed: inMonth.filter((r) => r.aiConfirmed).length,
    coverage,
    high: inMonth.filter((r) => r.flags.includes('high')).length,
    suspicious: inMonth.filter(isWrong).length,
    blocked,
    linksIssued: sum('linksIssued'),
    linksSent: sum('linksSent'),
    linksOpened: sum('linksOpened'),
    submitted: sum('submitted'),
    approved: sum('approved'),
    rejected: sum('rejected'),
    costReduction,
    saved,
  }
}

/** Totals by district or by type for a month. */
export function groupBy(rows: Row[], key: 'district' | 'type', highUsage: number): GroupStat[] {
  const groups = new Map<string, Row[]>()
  for (const r of rows) groups.set(r[key] || '—', [...(groups.get(r[key] || '—') ?? []), r])
  return [...groups]
    .map(([k, rs]) => {
      const used = rs.filter((r) => r.consumption != null && r.consumption >= 0)
      const total = used.reduce((a, r) => a + (r.consumption ?? 0), 0)
      return { key: k, readings: rs.length, total, average: used.length ? round1(total / used.length) : 0, high: rs.filter((r) => (r.monthly ?? 0) >= highUsage).length }
    })
    .sort((a, b) => b.total - a.total)
}

/** Subscribers without a verified reading this month, by what would bring them in. */
export function adoption(month: Month, rows: Row[], subscribers: ManagerSubscriber[]) {
  const done = new Set(rows.filter((r) => r.month === month.key).map((r) => r.subscriptionId))
  const out: Record<Segment, ManagerSubscriber[]> = { noPhone: [], notSent: [], notOpened: [], noReading: [] }
  for (const s of subscribers) {
    if (done.has(s.id)) continue
    const seg: Segment = !s.hasPhone ? 'noPhone' : !s.linkSent ? 'notSent' : !s.linkOpened ? 'notOpened' : 'noReading'
    out[seg].push(s)
  }
  return { done: done.size, segments: out }
}

/** A subscriber's verified readings, oldest first (by period; a final reading by the month it was sent). */
export const timelineOf = (rows: Row[], id: string) => {
  const key = (r: Row) => r.month ?? monthAt(r.submittedAt).key
  return rows
    .filter((r) => r.subscriptionId === id)
    .sort((a, b) => key(a).localeCompare(key(b)) || a.periodCode.localeCompare(b.periodCode) || a.submittedAt.getTime() - b.submittedAt.getTime())
}

export const describeRange = (s: Pick<AppSettings, 'minConsumption' | 'maxConsumption'>) =>
  s.minConsumption == null && s.maxConsumption == null
    ? 'بدون محدودیت'
    : s.minConsumption != null && s.maxConsumption != null
      ? `از ${s.minConsumption} تا ${s.maxConsumption} مترمکعب`
      : s.maxConsumption != null
        ? `حداکثر ${s.maxConsumption} مترمکعب`
        : `حداقل ${s.minConsumption} مترمکعب`

/** «۴۲٪» */
export const pct = (x: number) => `${toFa(Math.round(x * 100))}٪`
/** «۱۲٫۵ م³» */
export const m3 = (n: number) => `${formatNumber(Math.round(n * 10) / 10)} م³`
