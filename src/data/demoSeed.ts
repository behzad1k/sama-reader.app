import { toFa } from '@/lib/fa'
import { METER_DIGITS, type EntryMethod, type Submission, type SubmissionStatus } from './types'

/**
 * Deterministic demo records for the admin panel (port of the design's `ym`
 * generator). Same seed and same random sequence as the design, except that
 * every meter has a fixed METER_DIGITS-digit counter (the design picked 5 or 6).
 */

const STREETS = [
  'بلوار امین',
  'خیابان صفائیه',
  'بلوار جمهوری اسلامی',
  'خیابان ساحلی',
  'بلوار پیامبر اعظم',
  'خیابان سمیه',
  'بلوار شهید صدوقی',
  'خیابان چهارمردان',
  'بلوار الغدیر',
  'خیابان باجک',
  'بلوار عمار یاسر',
  'شهرک پردیسان',
]

const DISTRICTS = ['ناحیه ۱', 'ناحیه ۲', 'ناحیه ۳', 'ناحیه ۴']

/** Park–Miller minimal standard generator, returns values in (0, 1). */
function seededRandom(seed: number): () => number {
  let state = seed
  return () => (state = (state * 16807) % 2147483647) / 2147483647
}

/** The kind of problem a demo record is generated with. */
type Scenario = 'normal' | 'high' | 'lowerTypo' | 'rollover' | 'mismatch' | 'manual' | 'corrected' | 'lowConf'

function pickScenario(r: number): Scenario {
  if (r < 0.07) return 'high'
  if (r < 0.11) return 'lowerTypo'
  if (r < 0.13) return 'rollover'
  if (r < 0.17) return 'mismatch'
  if (r < 0.29) return 'manual'
  if (r < 0.37) return 'corrected'
  if (r < 0.43) return 'lowConf'
  return 'normal'
}

export function generateDemoSubmissions(count = 64): Submission[] {
  const rand = seededRandom(20261102)
  const pick = <T,>(items: T[]): T => items[Math.floor(rand() * items.length)]
  const now = new Date('2026-11-02T13:00:00+03:30').getTime()
  const records: Submission[] = []

  for (let i = 0; i < count; i++) {
    // The design chose 5 or 6 digits here; keep consuming the random number so
    // the rest of the sequence (addresses, statuses, …) matches the design.
    rand()
    const digits = METER_DIGITS
    const commercial = rand() < 0.12
    const base = commercial ? 60 + rand() * 80 : 12 + rand() * 30
    const history = Array.from({ length: 5 }, () => Math.max(3, Math.round(base * (0.75 + rand() * 0.5))))
    const start = Math.floor(200 + rand() * 9e3)
    let usage = Math.max(1, Math.round(base * (0.8 + rand() * 0.45)))
    const scenario = pickScenario(rand())
    if (scenario === 'high') usage = Math.round(base * (3 + rand() * 3))

    const modulus = 10 ** digits
    const previous = scenario === 'rollover' ? modulus - Math.round(usage / 2) : start
    const pad = (n: number) => String(n).padStart(digits, '0')
    const actual = pad((previous + usage) % modulus)

    let ocrReading: string | null = actual
    let ocrConfidence: number | null = Math.round((0.8 + rand() * 0.19) * 100) / 100
    let entry: EntryMethod = 'auto'
    let reading = actual
    let rolloverAcknowledged = false

    switch (scenario) {
      case 'lowerTypo': {
        // The model misread one digit too low and the subscriber kept it.
        const chars = actual.split('')
        const at = Math.max(0, digits - 4)
        chars[at] = String(Math.max(0, Number(chars[at]) - 1 - Math.floor(rand() * 3)))
        reading = ocrReading = chars.join('')
        ocrConfidence = 0.58
        break
      }
      case 'rollover':
        rolloverAcknowledged = true
        break
      case 'mismatch':
        entry = 'manual'
        ocrReading = null
        ocrConfidence = null
        reading = pad(Math.max(previous + 1, (previous + usage) % modulus - Math.round(usage * 0.6)) % modulus)
        break
      case 'manual':
        entry = 'manual'
        ocrReading = null
        ocrConfidence = null
        break
      case 'corrected': {
        // The model misread the last digit and the subscriber fixed it.
        const chars = actual.split('')
        const at = digits - 1
        chars[at] = String((Number(chars[at]) + 3) % 10)
        ocrReading = chars.join('')
        ocrConfidence = 0.62
        break
      }
      case 'lowConf':
        ocrConfidence = Math.round((0.45 + rand() * 0.15) * 100) / 100
        break
      case 'normal':
      case 'high':
        break
    }

    const status: SubmissionStatus = i % 9 === 0 ? 'approved' : i % 23 === 5 ? 'rejected' : 'pending'
    const submittedAt = new Date(now - Math.floor(rand() * 6 * 24 * 3600 * 1e3))

    records.push({
      id: `R-${1000 + i}`,
      subscriptionId: String(41e6 + Math.floor(rand() * 8999999)),
      address: `قم، ${pick(STREETS)}، کوچه ${toFa(Math.ceil(rand() * 48))}، پلاک ${toFa(Math.ceil(rand() * 120))}`,
      district: pick(DISTRICTS),
      type: commercial ? 'تجاری' : 'خانگی',
      periodCode: '1405-05',
      periodLabel: 'مهر و آبان ۱۴۰۵',
      submittedAt,
      digits,
      previousReading: pad(previous),
      history,
      photoReading: actual,
      ocrReading,
      ocrConfidence,
      entry,
      reading,
      rolloverAcknowledged,
      status,
      ...(status === 'approved' ? { reviewedAt: new Date(submittedAt.getTime() + 36e5), reviewer: 'سیستم' } : {}),
      ...(status === 'rejected'
        ? {
            reviewedAt: new Date(submittedAt.getTime() + 72e5),
            reviewer: 'کارشناس نمونه',
            rejectReason: 'عکس ناخوانا است',
          }
        : {}),
    })
  }

  return records.sort((a, b) => b.submittedAt.getTime() - a.submittedAt.getTime())
}
