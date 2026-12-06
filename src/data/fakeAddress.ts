/**
 * Placeholder details for subscriptions until the real subscriber list is
 * imported: every subscription gets a made-up address in Qom (always the same
 * one for the same number) and a previous reading of zero.
 *
 * The server (netlify/functions/api.mts) has a copy of this rule — keep them the same.
 */

/** Previous reading of every subscription for now (METER_DIGITS zeros). */
export const PLACEHOLDER_PREVIOUS_READING = '00000'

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

const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])

/** «قم، بلوار امین، کوچه ۱۲، پلاک ۴۵» — derived from the subscription number. */
export function fakeQomAddress(subscriptionId: string): string {
  const n = Number.parseInt(subscriptionId.replace(/\D/g, '') || '0', 10)
  const street = STREETS[n % STREETS.length]
  const alley = (Math.floor(n / 12) % 48) + 1
  const plaque = (Math.floor(n / 576) % 120) + 1
  return `قم، ${street}، کوچه ${fa(alley)}، پلاک ${fa(plaque)}`
}
