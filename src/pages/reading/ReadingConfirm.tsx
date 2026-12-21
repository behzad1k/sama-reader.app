import { useState } from 'react'
import { cn, toFa } from '@/lib/fa'
import type { ReadingSuggestion, Subscription } from '@/data/types'
import { Button } from './components/Button'
import { DigitWheels } from './DigitWheels'
import { CheckIcon, SparklesIcon, TriangleAlertIcon } from './icons'
import { checkReading } from './reading'

type Props = {
  /** The cells were filled with the system's suggestion (not typed). */
  fromSuggestion?: boolean
  /** What the app read from the photo (null: nothing could be read). Only ever a suggestion. */
  suggestion: ReadingSuggestion | null
  /** «استفاده از این عدد»: put the suggestion into the cells. */
  onUseSuggestion: () => void
  /** Why the last «تأیید و ثبت کنتورخوانی» failed (e.g. offline); the data is kept for another try. */
  submitError?: string | null
  /** The error is a failed send (the button then reads «تلاش دوباره»); false: the number itself was refused. */
  submitErrorIsRetry?: boolean
  subscription: Subscription
  /** The meter photo (crop), shown so the digits can be copied from it. */
  photo: string
  /** Current digits, one per cell (spaces for empty cells). */
  value: string
  rolloverAck: boolean
  submitting: boolean
  /** Why submitting is not possible yet (e.g. the meter's QR code is missing or wrong). */
  blockedReason?: string | null
  agreed: boolean
  onChange: (value: string) => void
  onRolloverAck: (ack: boolean) => void
  onAgree: (agreed: boolean) => void
  onOpenTerms: () => void
  onSubmit: () => void
}

/**
 * Step 2 (result page): the photo, «عدد پیشنهادی ما» (confident / to check /
 * couldn't detect — filled in only when tapped), the digit cells, terms, and
 * «تأیید و ثبت کنتورخوانی».
 */
export function ReadingConfirm(props: Props) {
  const { subscription, value, rolloverAck, submitting, agreed } = props
  const complete = !value.includes(' ')
  const check = checkReading(complete ? value : '', subscription.previousReading)
  const [photoLarge, setPhotoLarge] = useState(false)
  /** Put the cursor in the first empty cell when the step opens (not again while typing). */
  const [initialFocus] = useState(() => (value.includes(' ') ? value.indexOf(' ') : undefined))
  const submitDisabled = !complete || (check.lowerThanPrevious && !rolloverAck) || !agreed || !!props.blockedReason

  return (
    <section aria-label="ثبت عدد کنتور" className="anim-rise flex flex-1 flex-col">
      <button
        type="button"
        onClick={() => setPhotoLarge((v) => !v)}
        aria-label={photoLarge ? 'کوچک کردن عکس' : 'بزرگ کردن عکس'}
        className={cn(
          'relative w-full shrink-0 overflow-hidden rounded-[14px] bg-ink-950 transition-[height] duration-200',
          photoLarge ? 'h-[min(86vw,340px)]' : 'h-[clamp(72px,calc(100dvh-640px),140px)]',
        )}
      >
        <img src={props.photo} alt="عکس کنتور" className="h-full w-full object-cover object-[50%_42%]" />
        <span className="absolute bottom-2 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[11px] text-white">
          {photoLarge ? 'کوچک کن' : 'بزرگ کن'}
        </span>
      </button>

      <Suggestion suggestion={props.suggestion} used={!!props.fromSuggestion && value === props.suggestion?.reading} onUse={props.onUseSuggestion} />

      <p className="mt-3 text-center text-[15px] font-bold text-ink">عدد کنتور</p>
      <p className="mt-0.5 text-center text-[12px] text-mute">
        {props.fromSuggestion ? 'با عکس مقایسه و در صورت نیاز اصلاح کنید' : `فقط ${toFa(subscription.meterDigits)} رقم سیاه، از چپ به راست (ارقام قرمز را وارد نکنید)`}
      </p>
      <div className="mt-3">
        <DigitWheels value={value} editable onChange={props.onChange} autoFocusIndex={initialFocus} />
      </div>

      {check.lowerThanPrevious && (
        <label className="mt-3 flex cursor-pointer items-start gap-2.5 rounded-[10px] bg-amber-50 p-3 text-[12.5px] leading-6 text-[#6B4A06]" role="alert">
          <input
            type="checkbox"
            checked={rolloverAck}
            onChange={(e) => props.onRolloverAck(e.target.checked)}
            className="mt-1 h-[17px] w-[17px] shrink-0 accent-[#D4591A]"
          />
          <span>
            <TriangleAlertIcon size={14} className="me-1 inline text-amber" />
            از کنتورخوانی قبلی کمتر است. اگر کنتور تعویض شده، تیک بزنید.
          </span>
        </label>
      )}

      {props.blockedReason && (
        <p className="mt-3 rounded-[10px] bg-brand-50 px-3 py-2 text-center text-[12.5px] font-medium leading-6 text-[#8A3A0E]">
          {props.blockedReason}
        </p>
      )}

      <div className="mt-auto pt-3">
        {props.submitError && (
          <p role="alert" className="mb-2 rounded-[10px] bg-danger-50 px-3 py-2 text-center text-[12.5px] leading-6 text-danger">
            {props.submitError}
          </p>
        )}
        <label className="flex cursor-pointer items-center gap-2.5 py-2 text-[13px] text-ink">
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => props.onAgree(e.target.checked)}
            className="h-5 w-5 shrink-0 accent-[#D4591A]"
          />
          <span>
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault()
                props.onOpenTerms()
              }}
              className="font-semibold text-brand underline decoration-brand/40 underline-offset-4"
            >
              شرایط و قوانین
            </button>{' '}
            را می‌پذیرم.
          </span>
        </label>
        <Button
          onClick={props.onSubmit}
          disabled={submitDisabled}
          loading={submitting}
          icon={<CheckIcon size={20} strokeWidth={2.4} />}
          className="mt-2"
        >
          {submitting ? 'در حال ثبت…' : props.submitError && props.submitErrorIsRetry !== false ? 'تلاش دوباره' : 'تأیید و ثبت کنتورخوانی'}
        </Button>
        {!complete && value.trim() !== '' && (
          <p className="mt-1.5 text-center text-[12px] text-mute">
            همه {toFa(value.length)} رقم را وارد کنید.
          </p>
        )}
      </div>
    </section>
  )
}

/** «عدد پیشنهادی ما»: the number read from the photo, or that it couldn't be read. */
function Suggestion({ suggestion, used, onUse }: { suggestion: ReadingSuggestion | null; used: boolean; onUse: () => void }) {
  if (!suggestion) {
    return (
      <p className="mt-3 flex items-center justify-center gap-1.5 rounded-[12px] border border-dashed border-line bg-white px-3 py-2.5 text-center text-[12.5px] text-[#5B5F61]">
        <SparklesIcon size={15} className="shrink-0 text-mute" />
        امکان تشخیص خودکار عدد وجود نداشت؛ عدد را خودتان وارد کنید.
      </p>
    )
  }
  const low = suggestion.level === 'low'
  return (
    <div className={cn('mt-3 rounded-[12px] border px-3.5 py-2', low ? 'border-amber/30 bg-amber-50' : 'border-navy/15 bg-navy-50')}>
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className={cn('flex items-center gap-1 text-[12px]', low ? 'text-[#8A5A06]' : 'text-navy')}>
            <SparklesIcon size={14} className="shrink-0" /> عدد پیشنهادی ما
          </p>
          <p dir="ltr" className="num text-end text-[22px] font-bold leading-tight tracking-[0.16em] text-ink">
            {toFa(suggestion.reading)}
          </p>
        </div>
        {used ? (
          <span className="inline-flex shrink-0 items-center gap-1 text-[12.5px] font-semibold text-success">
            <CheckIcon size={15} strokeWidth={2.6} /> وارد شد
          </span>
        ) : (
          <Button variant="secondary" onClick={onUse} block={false} icon={<CheckIcon size={16} strokeWidth={2.4} />} className="h-10 shrink-0 gap-1.5 whitespace-nowrap px-3 text-[13px]">
            استفاده از این عدد
          </Button>
        )}
      </div>
      {low && <p className="mt-0.5 text-[11.5px] leading-5 text-[#8A5A06]">از درستی آن مطمئن نیستیم؛ لطفاً با عکس مقایسه کنید.</p>}
    </div>
  )
}
