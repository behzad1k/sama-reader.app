/**
 * Browser-only demo of the manager dashboard (VITE_DATA=local): the demo
 * records' approved readings in the current month, plus five earlier months
 * worked back from each demo subscriber's consumption history, so trends and
 * the photo gallery have something to show. Deterministic.
 */
import { consumptionSince, deriveVerified, type RawVerifiedReading } from './common'
import { periodFor } from './periods'
import type { BlockedReading, PeriodStat, Submission, VerifiedReading } from './types'

function seededRandom(seed: number): () => number {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

const MONTH_MS = 30.4 * 864e5

/** The current period's approved records, moved to this month (the demo records' own period is a fixed sample). */
function current(records: Submission[]): VerifiedReading[] {
  const period = periodFor(30)
  const approved = records.filter((s) => s.status === 'approved')
  // The sample's own dates are fixed: move them so the newest is a few hours ago.
  const newest = Math.max(0, ...approved.map((s) => s.submittedAt.getTime()))
  const shift = newest ? Date.now() - 3 * 36e5 - newest : 0
  const moved = (d: Date) => new Date(d.getTime() + shift)
  return approved
    .map((s) =>
      deriveVerified({
        id: s.id,
        subscriptionId: s.subscriptionId,
        district: s.district,
        type: s.type,
        periodCode: s.periodCode.startsWith('F-') ? s.periodCode : period.code,
        periodLabel: s.periodCode.startsWith('F-') ? s.periodLabel : period.label,
        submittedAt: moved(s.submittedAt),
        reviewedAt: s.reviewedAt ? moved(s.reviewedAt) : null,
        capturedAt: moved(s.submittedAt),
        digits: s.digits,
        previousReading: s.previousReading,
        reading: s.approvedReading ?? s.reading,
        submittedReading: s.reading,
        rolloverAcknowledged: s.rolloverAcknowledged,
        ocrReading: s.ocrReading,
        ocrConfidence: s.ocrConfidence,
        entry: s.entry,
        meterVerified: s.meterVerified ?? true,
        photoUrl: s.photoUrl ?? null,
        photoReading: s.photoReading,
      }),
    )
}

/** Five earlier months per demo subscriber, from its history; more subscribers take part each month. */
function earlier(records: Submission[], now: Date): VerifiedReading[] {
  const rand = seededRandom(14050901)
  const out: VerifiedReading[] = []
  const subs = new Map<string, Submission>()
  for (const s of records) if (!subs.has(s.subscriptionId) && s.history.length && s.previousReading) subs.set(s.subscriptionId, s)
  for (const s of subs.values()) {
    const prev = Number(s.previousReading)
    const modulus = 10 ** s.digits
    const n = s.history.length
    for (let k = 0; k < n; k++) {
      // month index back from the current one: history[n-1] is last month
      const back = n - k
      const share = 0.45 + 0.1 * (5 - back)
      if (rand() > share) continue
      const after = s.history.slice(k + 1).reduce((a, b) => a + b, 0)
      const end = prev - after
      const start = end - s.history[k]
      if (start <= 0) continue
      const at = new Date(now.getTime() - back * MONTH_MS - rand() * 6 * 864e5)
      const period = periodFor(30, at)
      const pad = (v: number) => String(((v % modulus) + modulus) % modulus).padStart(s.digits, '0')
      const reading = pad(end)
      const manual = rand() < 0.14
      const misread = !manual && rand() < 0.08
      const raw: RawVerifiedReading = {
        id: `H-${s.subscriptionId}-${period.code}`,
        subscriptionId: s.subscriptionId,
        district: s.district,
        type: s.type,
        periodCode: period.code,
        periodLabel: period.label,
        submittedAt: at,
        reviewedAt: new Date(at.getTime() + (2 + rand() * 30) * 36e5),
        capturedAt: at,
        digits: s.digits,
        previousReading: pad(start),
        reading,
        submittedReading: reading,
        rolloverAcknowledged: false,
        ocrReading: manual ? null : misread ? pad(end + 7) : reading,
        ocrConfidence: manual ? null : Math.round((misread ? 0.6 : 0.82 + rand() * 0.17) * 100) / 100,
        entry: manual ? 'manual' : 'auto',
        meterVerified: true,
        photoUrl: null,
        photoReading: reading,
      }
      out.push(deriveVerified(raw))
    }
  }
  return out
}

export function demoVerifiedReadings(records: Submission[], now = new Date()): VerifiedReading[] {
  return [...current(records), ...earlier(records, now)].sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())
}

/** Counts per period: links sent, opened, submitted, approved (the earlier months are made up from the readings). */
export function demoPeriodStats(readings: VerifiedReading[], records: Submission[], subscriberCount: number, blocked: BlockedReading[]): PeriodStat[] {
  const rand = seededRandom(7)
  const byPeriod = new Map<string, PeriodStat>()
  const now = periodFor(30)
  for (const r of readings) {
    let p = byPeriod.get(r.periodCode)
    if (!p) byPeriod.set(r.periodCode, (p = { periodCode: r.periodCode, periodLabel: r.periodLabel, linksIssued: 0, linksSent: 0, linksOpened: 0, submitted: 0, approved: 0, rejected: 0, blocked: 0 }))
    p.approved++
  }
  for (const p of byPeriod.values()) {
    if (p.periodCode === now.code) {
      p.submitted = new Set(records.map((s) => s.subscriptionId)).size
      p.rejected = records.filter((s) => s.status === 'rejected').length
    } else {
      p.rejected = Math.round(p.approved * (0.04 + rand() * 0.04))
      p.submitted = p.approved + p.rejected
    }
    p.linksIssued = subscriberCount
    p.linksSent = Math.round(subscriberCount * (0.9 + rand() * 0.08))
    p.linksOpened = Math.max(p.submitted, Math.round(p.linksSent * (0.7 + rand() * 0.15)))
  }
  for (const b of blocked) {
    const p = byPeriod.get(b.periodCode)
    if (p) p.blocked++
  }
  return [...byPeriod.values()]
}

/** A few refused readings (typed digits that would mean an impossible consumption). */
export function demoBlocked(records: Submission[], maxConsumption: number | null): BlockedReading[] {
  const period = periodFor(30)
  return records
    .filter((s) => s.previousReading && Number(s.previousReading) > 0)
    .slice(3, 9)
    .map((s, i) => {
      const prev = Number(s.previousReading)
      const typed = i % 3 === 0 ? prev - 40 : prev + (maxConsumption ?? 200) + 150 + i * 37
      const reading = String(Math.max(0, typed) % 10 ** s.digits).padStart(s.digits, '0')
      return {
        id: `B-${i}`,
        subscriptionId: s.subscriptionId,
        district: s.district,
        type: s.type,
        periodCode: period.code,
        reading,
        previousReading: s.previousReading,
        digits: s.digits,
        consumption: consumptionSince(s.previousReading, reading, s.digits, false) ?? 0,
        minConsumption: 0,
        maxConsumption,
        // Spread over this period, before today.
        at: new Date(Date.now() - (6 + i * 31) * 36e5),
        photoUrl: null,
      }
    })
}
