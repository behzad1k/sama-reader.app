/**
 * Dashboard figures, computed in the browser from the period's readings (one
 * row per subscription: mergeBySubscription), the subscriber list and the
 * rules (settings). Consumption counts only readings that stand (pending or
 * approved), and only when there is a real previous reading: a previous
 * reading of zero is a new meter, so its «consumption» would be the whole counter.
 */
import type { AppSettings, Submission, Subscriber } from '@/data/types'
import { averageConsumption, consumption } from './readings'

/** Why a reading stands out in the dashboard. */
export type Anomaly = 'high' | 'spike' | 'drop' | 'zero' | 'lower' | 'peer' | 'rollover'

export const ANOMALIES: Record<Anomaly, { label: string; hint: string; tone: 'danger' | 'warn' | 'brand' }> = {
  high: { label: 'پرمصرف', hint: 'مصرف دوره بیشتر از سقف پرمصرفی (تنظیمات)', tone: 'danger' },
  spike: { label: 'جهش مصرف', hint: 'بیش از ۲ برابر میانگین دوره‌های قبلی همین مشترک', tone: 'danger' },
  peer: { label: 'بالاتر از هم‌گروه', hint: 'بیش از میانگین + ۲ انحراف معیار مشترکین هم‌نوع (خانگی/تجاری)', tone: 'warn' },
  drop: { label: 'افت شدید مصرف', hint: 'کمتر از ۳۰٪ میانگین دوره‌های قبلی؛ احتمال خرابی یا دستکاری کنتور', tone: 'warn' },
  zero: { label: 'بدون مصرف', hint: 'عدد کنتور تغییر نکرده: ملک خالی یا کنتور متوقف', tone: 'warn' },
  lower: { label: 'کمتر از قبلی', hint: 'عدد از کنتورخوانی قبلی کمتر است و دور کامل کنتور تأیید نشده', tone: 'danger' },
  rollover: { label: 'دور کامل / تعویض کنتور', hint: 'مشترک اعلام کرده کنتور از صفر شروع شده یا تعویض شده', tone: 'brand' },
}
export const ANOMALY_ORDER = Object.keys(ANOMALIES) as Anomaly[]

/** m³ this period, or null when unknown (no real previous reading, or lower without a confirmed rollover). */
export function periodUsage(s: Submission): number | null {
  if (s.previousReading == null || Number(s.previousReading) === 0) return null
  return consumption(s)
}

export type UsageRow = { s: Submission; usage: number | null; anomalies: Anomaly[] }

export type GroupStat = { key: string; readings: number; subscribers: number | null; withUsage: number; total: number; average: number; high: number; anomalies: number; pending: number }

export type Dashboard = {
  periods: { code: string; label: string }[]
  rows: UsageRow[]
  standing: UsageRow[]
  counts: { subscribers: number | null; readings: number; standing: number; pending: number; approved: number; rejected: number; resubmitted: number }
  coverage: number | null
  usage: { total: number; average: number; median: number; known: number; max: UsageRow | null }
  high: UsageRow[]
  anomalous: UsageRow[]
  anomalyCounts: Record<Anomaly, number>
  entry: { auto: number; manual: number; corrected: number; averageConfidence: number | null }
  daily: { day: string; date: Date; count: number }[]
  histogram: { label: string; from: number; to: number | null; count: number }[]
  byDistrict: GroupStat[]
  byType: GroupStat[]
  meterSizes: { four: number; five: number }
  missing: Subscriber[]
  rejectReasons: { reason: string; count: number }[]
}

const HISTOGRAM_EDGES = [0, 10, 20, 30, 40, 60, 80, 100, 150, 200]

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const median = (xs: number[]) => {
  if (!xs.length) return 0
  const v = [...xs].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

/** Periods present in the readings, newest first. */
export function periodsOf(records: Submission[]): { code: string; label: string }[] {
  const seen = new Map<string, string>()
  for (const s of records) if (!seen.has(s.periodCode)) seen.set(s.periodCode, s.periodLabel)
  return [...seen].map(([code, label]) => ({ code, label })).sort((a, b) => b.code.localeCompare(a.code))
}

/** `records`: one row per subscription and period (mergeBySubscription). */
export function buildDashboard(records: Submission[], subscribers: Subscriber[] | null, settings: AppSettings, periodCode: string): Dashboard {
  const inPeriod = records.filter((s) => s.periodCode === periodCode)

  // Peer groups (by type) for the «higher than peers» rule.
  const usages = inPeriod.map((s) => (s.status === 'rejected' ? null : periodUsage(s)))
  const peers = new Map<string, { mean: number; sd: number; n: number }>()
  const byTypeUsage = new Map<string, number[]>()
  inPeriod.forEach((s, i) => {
    const u = usages[i]
    if (u !== null) byTypeUsage.set(s.type || '—', [...(byTypeUsage.get(s.type || '—') ?? []), u])
  })
  for (const [type, xs] of byTypeUsage) {
    const m = mean(xs)
    peers.set(type, { mean: m, sd: Math.sqrt(mean(xs.map((x) => (x - m) ** 2))), n: xs.length })
  }

  const rows: UsageRow[] = inPeriod.map((s, i) => {
    const usage = usages[i]
    const a: Anomaly[] = []
    if (s.status !== 'rejected') {
      const prev = s.previousReading == null ? null : Number(s.previousReading)
      if (usage !== null) {
        const avg = s.history.length ? averageConsumption(s) : null
        if (usage > settings.highUsageM3) a.push('high')
        if (avg !== null && usage > avg * 2 && usage - avg >= 10) a.push('spike')
        const p = peers.get(s.type || '—')
        if (p && p.n >= 5 && p.sd > 0 && usage > p.mean + 2 * p.sd) a.push('peer')
        if (avg !== null && avg >= 5 && usage > 0 && usage < avg * 0.3) a.push('drop')
        if (usage === 0) a.push('zero')
      } else if (prev && Number(s.approvedReading ?? s.reading) < prev && !s.rolloverAcknowledged) a.push('lower')
      if (s.rolloverAcknowledged) a.push('rollover')
    }
    return { s, usage, anomalies: a }
  })

  const standing = rows.filter((r) => r.s.status !== 'rejected')
  const known = standing.filter((r) => r.usage !== null)
  const values = known.map((r) => r.usage!)
  const anomalyCounts = Object.fromEntries(ANOMALY_ORDER.map((k) => [k, 0])) as Record<Anomaly, number>
  for (const r of standing) for (const k of r.anomalies) anomalyCounts[k]++

  // Submissions per day (local calendar day).
  const days = new Map<string, { date: Date; count: number }>()
  for (const r of rows) {
    const d = new Date(r.s.submittedAt)
    d.setHours(0, 0, 0, 0)
    const key = d.toISOString()
    days.set(key, { date: d, count: (days.get(key)?.count ?? 0) + 1 })
  }

  const histogram = HISTOGRAM_EDGES.map((from, i) => {
    const to = HISTOGRAM_EDGES[i + 1] ?? null
    return { from, to, label: to === null ? `${from}+` : `${from}–${to}`, count: values.filter((v) => v >= from && (to === null || v < to)).length }
  })

  const group = (keyOf: (s: { district: string; type: string }) => string): GroupStat[] => {
    const out = new Map<string, GroupStat>()
    const get = (key: string) => {
      let g = out.get(key)
      if (!g) out.set(key, (g = { key, readings: 0, subscribers: subscribers ? 0 : null, withUsage: 0, total: 0, average: 0, high: 0, anomalies: 0, pending: 0 }))
      return g
    }
    for (const sub of subscribers ?? []) get(keyOf(sub)).subscribers!++
    for (const r of standing) {
      const g = get(keyOf(r.s))
      g.readings++
      if (r.s.status === 'pending') g.pending++
      if (r.usage !== null) {
        g.withUsage++
        g.total += r.usage
      }
      if (r.anomalies.includes('high')) g.high++
      if (r.anomalies.length) g.anomalies++
    }
    for (const g of out.values()) g.average = g.withUsage ? g.total / g.withUsage : 0
    return [...out.values()].sort((a, b) => b.total - a.total || b.readings - a.readings)
  }

  const submittedIds = new Set(standing.map((r) => r.s.subscriptionId))
  const reasons = new Map<string, number>()
  for (const r of rows)
    if (r.s.status === 'rejected') {
      const reason = (r.s.rejectReason ?? 'بدون دلیل').split(' — ')[0]
      reasons.set(reason, (reasons.get(reason) ?? 0) + 1)
    }

  const auto = standing.filter((r) => r.s.entry === 'auto')
  const confidences = auto.map((r) => r.s.ocrConfidence).filter((c): c is number => c != null)

  return {
    periods: periodsOf(records),
    rows,
    standing,
    counts: {
      subscribers: subscribers?.length ?? null,
      readings: rows.length,
      standing: standing.length,
      pending: rows.filter((r) => r.s.status === 'pending').length,
      approved: rows.filter((r) => r.s.status === 'approved').length,
      rejected: rows.filter((r) => r.s.status === 'rejected').length,
      resubmitted: rows.filter((r) => (r.s.attempts ?? 1) > 1).length,
    },
    coverage: subscribers?.length ? submittedIds.size / subscribers.length : null,
    usage: {
      total: values.reduce((a, b) => a + b, 0),
      average: mean(values),
      median: median(values),
      known: values.length,
      max: known.reduce<UsageRow | null>((m, r) => (!m || r.usage! > m.usage! ? r : m), null),
    },
    high: known.filter((r) => r.anomalies.includes('high')).sort((a, b) => b.usage! - a.usage!),
    anomalous: standing
      .filter((r) => r.anomalies.length > 0)
      .sort((a, b) => b.anomalies.length - a.anomalies.length || (b.usage ?? -1) - (a.usage ?? -1)),
    anomalyCounts,
    entry: {
      auto: auto.length,
      manual: standing.length - auto.length,
      corrected: standing.filter((r) => r.s.ocrReading && r.s.ocrReading !== r.s.reading).length,
      averageConfidence: confidences.length ? mean(confidences) : null,
    },
    daily: [...days.values()].sort((a, b) => a.date.getTime() - b.date.getTime()).map((d) => ({ day: d.date.toISOString(), date: d.date, count: d.count })),
    histogram,
    byDistrict: group((s) => s.district || '—'),
    byType: group((s) => s.type || 'نامشخص'),
    meterSizes: { four: (subscribers ?? []).filter((s) => s.meterDigits === 4).length, five: (subscribers ?? []).filter((s) => s.meterDigits !== 4).length },
    missing: (subscribers ?? []).filter((s) => !submittedIds.has(s.id)),
    rejectReasons: [...reasons].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count),
  }
}
