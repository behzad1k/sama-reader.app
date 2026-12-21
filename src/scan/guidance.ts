/**
 * The camera's live instruction: one message for the most important problem
 * right now (pure, so it can be tested). Wording from the client's brief.
 *
 * Continuing needs BOTH: the meter's QR code read and matching the
 * subscription, and a number seen in / near the orange box (any number, by the
 * image detector or either OCR model). Light and sharpness only give hints;
 * they never hold the photo back.
 */

/** QR: read and matching (ok) / being checked / another meter / seen a moment ago but not now / not seen. */
export type QrCondition = 'ok' | 'checking' | 'mismatch' | 'unclear' | 'missing'
/** Digits: inside the box / outside / too close / too far / tilted / not found. */
export type DigitsCondition = 'ok' | 'outside' | 'tooClose' | 'tooFar' | 'tilted' | 'missing'
export type QualityCondition = 'ok' | 'dark' | 'blurry' | 'dirtyLens'

export type Conditions = { qr: QrCondition; digits: DigitsCondition; quality: QualityCondition }

export type Guidance =
  | 'start'
  | 'dark'
  | 'dirtyLens'
  | 'blurry'
  | 'tooClose'
  | 'tooFar'
  | 'tilted'
  | 'digitsOutside'
  | 'qrMismatch'
  | 'qrChecking'
  | 'qrUnclear'
  | 'qrMissing'
  | 'ready'

export const GUIDANCE_TEXT: Record<Guidance, string> = {
  start: 'کادر نارنجی را روی ارقام کنتور بگذارید.',
  dark: 'نور کم است؛ لطفاً چراغ محیط را روشن کنید.',
  dirtyLens: 'لطفاً لنز دوربین گوشی را تمیز کنید.',
  blurry: 'گوشی را ثابت نگه دارید تا تصویر واضح شود.',
  tooClose: 'گوشی را کمی از کنتور دورتر ببرید.',
  tooFar: 'گوشی را کمی به کنتور نزدیک‌تر کنید.',
  tilted: 'لطفاً گوشی را روبه‌روی کنتور و صاف نگه دارید.',
  digitsOutside: 'لطفاً ارقام کنتور را داخل کادر نارنجی قرار دهید.',
  qrMismatch: 'این کنتور با شماره اشتراک شما همخوانی ندارد. لطفاً کنتور درست را بررسی کنید.',
  qrChecking: 'در حال بررسی QR Code…',
  qrUnclear: 'گوشی را کمی نزدیک‌تر کنید تا QR Code واضح شود.',
  qrMissing: 'لطفاً برچسب QR Code را مقابل دوربین قرار دهید.',
  ready: 'عالیه! تصویر تأیید شد. لطفاً گوشی را ثابت نگه دارید.',
}

/** Both mandatory conditions hold: the countdown may run (picture quality is advisory). */
export const isReady = (c: Conditions) => c.qr === 'ok' && c.digits === 'ok'

/** The one instruction to show for these conditions, most important first. */
export function guidanceFor(c: Conditions): Guidance {
  if (c.quality === 'dark') return 'dark'
  if (c.quality === 'dirtyLens') return 'dirtyLens'
  if (c.quality === 'blurry') return 'blurry'
  if (c.digits === 'missing' && c.qr === 'missing') return 'start'
  if (c.qr === 'mismatch') return 'qrMismatch'
  if (c.digits === 'tooClose') return 'tooClose'
  if (c.digits === 'tooFar') return 'tooFar'
  if (c.digits === 'tilted') return 'tilted'
  if (c.digits === 'outside' || c.digits === 'missing') return 'digitsOutside'
  if (c.qr === 'unclear') return 'qrUnclear'
  if (c.qr === 'checking') return 'qrChecking'
  if (c.qr === 'missing') return 'qrMissing'
  return 'ready'
}
