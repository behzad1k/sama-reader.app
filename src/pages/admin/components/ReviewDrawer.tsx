import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Submission } from '@/data/types'
import { cn, formatDate, formatNumber, formatTime, toEn, toFa } from '@/lib/fa'
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, PencilIcon, RotateCcwIcon, XIcon } from '../icons'
import { averageConsumption, consumption, FLAG_EXPLANATIONS, flagsOf, isNewRecord, NEW_RECORD_LABEL, REJECT_REASONS } from '../lib/readings'
import { FlagBadge, StatusBadge } from './Badges'
import { MeterPhoto } from './MeterPhoto'

type Props = {
  reading: Submission
  position: { index: number; total: number }
  onClose: () => void
  onPrev: () => void
  onNext: () => void
  /** `correctedReading` is set when the reviewer fixed the number. */
  onApprove: (correctedReading?: string) => void
  onReject: (reason: string, note?: string) => void
  onReopen: () => void
  /** The signed-in role may approve / reject (otherwise the drawer is read-only). */
  canReview?: boolean
}

type Mode = 'idle' | 'correct' | 'reject'

/** Side drawer to review one submission: photo, numbers, flags, history, actions. */
export function ReviewDrawer({ reading: s, position, onClose, onPrev, onNext, onApprove, onReject, onReopen, canReview = true }: Props) {
  const [mode, setMode] = useState<Mode>('idle')
  const [corrected, setCorrected] = useState(s.reading)
  const [reason, setReason] = useState(REJECT_REASONS[0])
  const [note, setNote] = useState('')
  const panelRef = useRef<HTMLDivElement>(null)

  // Moving to another record resets the actions and scrolls back to the top.
  const recordKey = `${s.id}:${s.reading}`
  const [shownKey, setShownKey] = useState(recordKey)
  if (shownKey !== recordKey) {
    setShownKey(recordKey)
    setMode('idle')
    setCorrected(s.reading)
    setNote('')
  }
  useEffect(() => {
    panelRef.current?.scrollTo({ top: 0 })
  }, [recordKey])

  // Keyboard: Esc closes, ←/→ move (RTL), A approves, R opens «reject».
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof Element && e.target.closest('input, textarea, select')) return
      if (e.key === 'Escape') onClose()
      else if (e.key === 'ArrowLeft') onNext()
      else if (e.key === 'ArrowRight') onPrev()
      else if (canReview && s.status === 'pending' && (e.key === 'a' || e.key === 'A' || e.key === 'ش')) onApprove()
      else if (canReview && s.status === 'pending' && (e.key === 'r' || e.key === 'R' || e.key === 'ق')) setMode('reject')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [s.status, onClose, onNext, onPrev, onApprove, canReview])

  const flags = flagsOf(s)
  const used = consumption(s)
  const average = averageConsumption(s)
  const bars = [...s.history, used ?? 0]
  const maxBar = Math.max(...bars, 1)
  const canSaveCorrection = /^\d{4,8}$/.test(corrected) && corrected !== s.reading

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label={`بررسی کنتورخوانی اشتراک ${s.subscriptionId}`}
    >
      <div className="anim-fade absolute inset-0 bg-ink-950/40" onClick={onClose} aria-hidden="true" />
      <div
        ref={panelRef}
        className="drawer-in relative flex h-full w-full max-w-[560px] flex-col overflow-y-auto bg-paper shadow-2xl"
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border-b border-line bg-white px-5 py-3">
          <div className="min-w-0">
            <p dir="ltr" className="num text-end text-[18px] font-bold text-ink">
              {toFa(s.subscriptionId)}
            </p>
            <p className="truncate text-[12px] text-mute">{s.address}</p>
            {s.attempts && s.attempts > 1 && (
              <p className="truncate text-[11px] text-mute">
                این دوره {toFa(s.attempts)} بار ثبت شده؛ آخرین ثبت نمایش داده می‌شود.
              </p>
            )}
            {s.trackingCode && (
              <p className="truncate text-[11px] text-mute">
                کد پیگیری:{' '}
                <span dir="ltr" className="num">
                  {toFa(s.trackingCode)}
                </span>
              </p>
            )}
            {s.trackingCode && (
              <p
                className={cn(
                  'truncate text-[11px]',
                  s.meterVerified === true ? 'text-success' : s.meterSerial ? 'text-mute' : 'text-amber',
                )}
              >
                سریال کنتور (QR):{' '}
                {s.meterSerial ? (
                  <>
                    <span dir="ltr" className="num">
                      {toFa(s.meterSerial)}
                    </span>
                    {s.meterVerified === true ? ' · تأییدشده' : ' · سریالی برای این اشتراک ثبت نشده'}
                  </>
                ) : (
                  'اسکن نشده'
                )}
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <IconButton label="مورد قبلی" onClick={onPrev}>
              <ArrowRightIcon size={18} />
            </IconButton>
            <span className="num min-w-[56px] text-center text-[12px] text-mute">
              {toFa(position.index + 1)} از {toFa(position.total)}
            </span>
            <IconButton label="مورد بعدی" onClick={onNext}>
              <ArrowLeftIcon size={18} />
            </IconButton>
            <IconButton label="بستن" onClick={onClose}>
              <XIcon size={19} />
            </IconButton>
          </div>
        </div>

        <div className="space-y-4 p-5">
          <div className="grid grid-cols-[1fr_1.05fr] gap-4">
            <figure className="overflow-hidden rounded-[12px] border border-line bg-ink-950">
              <MeterPhoto submission={s} size={520} alt="عکس ثبت‌شده کنتور" className="aspect-square w-full" />
              <figcaption className="bg-ink-950 px-2 py-1.5 text-center text-[10.5px] text-white/60">
                {formatDate(s.submittedAt)} · ساعت <span className="num">{formatTime(s.submittedAt)}</span>
              </figcaption>
            </figure>
            <div className="flex flex-col gap-2.5">
              <ReadingField label="عدد ثبت‌شده از سوی مشترک" value={s.approvedReading ?? s.reading} strong />
              <ReadingField
                label="پیشنهاد سامانه"
                value={s.ocrReading ?? '—'}
                hint={s.ocrConfidence !== null ? `اطمینان ${toFa(Math.round(s.ocrConfidence * 100))}٪` : 'ورود دستی'}
                muted={!s.ocrReading}
                footer={s.ocrEngine}
              />
              {isNewRecord(s) ? (
                <div className="rounded-[10px] border border-brand-100 bg-brand-50 px-3 py-2">
                  <p className="text-[11px] text-mute">کنتورخوانی قبلی</p>
                  <p className="mt-0.5 text-[13px] font-semibold text-brand">{NEW_RECORD_LABEL}</p>
                  <p className="text-[11px] text-mute">اولین کنتورخوانی ثبت‌شده برای این اشتراک است.</p>
                </div>
              ) : (
                <ReadingField label="کنتورخوانی قبلی" value={s.previousReading ?? ''} />
              )}
              <div className="rounded-[10px] border border-line bg-white px-3 py-2">
                <p className="text-[11px] text-mute">مصرف این دوره</p>
                <p className="mt-0.5 text-[16px] font-bold text-ink">
                  {used === null ? '—' : formatNumber(used)}{' '}
                  <span className="text-[11px] font-normal text-mute">متر مکعب</span>
                </p>
                {s.history.length > 0 && (
                  <p className="text-[11px] text-mute">میانگین دوره‌های قبل: {formatNumber(Math.round(average))}</p>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-[12px] border border-line bg-white p-4">
            <div className="flex items-center justify-between">
              <p className="text-[13px] font-semibold text-ink">وضعیت</p>
              <StatusBadge status={s.status} />
            </div>
            {flags.length > 0 ? (
              <ul className="mt-3 space-y-2">
                {flags.map((flag) => (
                  <li key={flag} className="flex items-start gap-2.5">
                    <FlagBadge flag={flag} />
                    <span className="text-[12px] leading-6 text-[#5B5F61]">{FLAG_EXPLANATIONS[flag]}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-[12.5px] text-success">هیچ هشداری ندارد.</p>
            )}
            {s.rolloverAcknowledged && (
              <p className="mt-2 text-[12px] text-[#6B4A06]">
                مشترک تأیید کرده که کنتور از صفر شروع شده یا تعویض شده است.
              </p>
            )}
          </div>

          <div className="rounded-[12px] border border-line bg-white p-4">
            <p className="text-[13px] font-semibold text-ink">مصرف ۶ دوره اخیر (متر مکعب)</p>
            <div className="mt-3 flex h-[96px] items-end gap-2" aria-label="نمودار مصرف دوره‌ها">
              {bars.map((value, i) => {
                const current = i === bars.length - 1
                return (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <span className="num text-[10.5px] text-mute">{toFa(value)}</span>
                    <div
                      className={cn(
                        'w-full rounded-t-[4px]',
                        current ? (flags.includes('high') ? 'bg-amber' : 'bg-brand') : 'bg-[#D9D5D1]',
                      )}
                      style={{ height: `${Math.max(4, (value / maxBar) * 70)}px` }}
                    />
                    <span className="text-[10px] text-mute">{current ? 'این دوره' : `دوره ${toFa(i + 1)}`}</span>
                  </div>
                )
              })}
            </div>
          </div>

          {s.status !== 'pending' && (
            <div
              className={cn(
                'rounded-[12px] border p-4',
                s.status === 'approved' ? 'border-success/25 bg-[#EAF5F1]' : 'border-danger/20 bg-danger-50',
              )}
            >
              <p className="text-[13px] font-semibold text-ink">
                {s.status === 'approved' ? 'تأیید شد' : 'رد شد'} از سوی {s.reviewer}
                {s.reviewedAt && <span className="font-normal text-mute"> · {formatDate(s.reviewedAt)}</span>}
              </p>
              {s.approvedReading && s.approvedReading !== s.reading && (
                <p className="mt-1 text-[12.5px] text-ink">
                  عدد اصلاح شد:{' '}
                  <span dir="ltr" className="num">
                    {toFa(s.reading)}
                  </span>
                  {' ← '}
                  <span dir="ltr" className="num font-semibold">
                    {toFa(s.approvedReading)}
                  </span>
                </p>
              )}
              {s.rejectReason && <p className="mt-1 text-[12.5px] text-[#5B5F61]">{s.rejectReason}</p>}
              {canReview && <button
                type="button"
                onClick={onReopen}
                className="mt-3 inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[12.5px] font-medium text-ink"
              >
                <RotateCcwIcon size={14} /> بازگرداندن به «در انتظار بررسی»
              </button>}
            </div>
          )}
        </div>

        {s.status === 'pending' && canReview && (
          <div className="sticky bottom-0 mt-auto border-t border-line bg-white p-4">
            {mode === 'idle' && (
              <>
                <div className="grid grid-cols-[1.4fr_1fr_1fr] gap-2">
                  <ActionButton tone="success" onClick={() => onApprove()} icon={<CheckIcon size={18} strokeWidth={2.5} />}>
                    تأیید
                  </ActionButton>
                  <ActionButton tone="neutral" onClick={() => setMode('correct')} icon={<PencilIcon size={16} />}>
                    اصلاح عدد
                  </ActionButton>
                  <ActionButton tone="danger" onClick={() => setMode('reject')} icon={<XIcon size={18} />}>
                    رد
                  </ActionButton>
                </div>
                <p className="mt-2 text-center text-[11px] text-mute">
                  میانبر صفحه‌کلید: A تأیید · R رد · ← → مورد بعد/قبل
                </p>
              </>
            )}

            {mode === 'correct' && (
              <div className="space-y-2.5">
                <label className="block text-[12.5px] font-semibold text-ink" htmlFor="fix">
                  عدد درست از روی عکس
                </label>
                <input
                  id="fix"
                  dir="ltr"
                  inputMode="numeric"
                  autoFocus
                  value={toFa(corrected)}
                  onChange={(e) => setCorrected(toEn(e.target.value).replace(/\D/g, '').slice(0, 8))}
                  className="num h-12 w-full rounded-[10px] border-[1.5px] border-line px-3 text-center text-[22px] font-bold tracking-[0.2em] text-ink outline-none focus:border-brand"
                />
                {/* The design also takes an optional note here; the store has no field for it yet. */}
                <div className="grid grid-cols-2 gap-2">
                  <ActionButton
                    tone="success"
                    disabled={!canSaveCorrection}
                    onClick={() => onApprove(corrected)}
                    icon={<CheckIcon size={18} />}
                  >
                    اصلاح و تأیید
                  </ActionButton>
                  <ActionButton tone="neutral" onClick={() => setMode('idle')}>
                    انصراف
                  </ActionButton>
                </div>
              </div>
            )}

            {mode === 'reject' && (
              <div className="space-y-2.5">
                <label className="block text-[12.5px] font-semibold text-ink" htmlFor="reason">
                  دلیل رد
                </label>
                <select
                  id="reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="h-11 w-full rounded-[10px] border-[1.5px] border-line bg-white px-3 text-[13px] text-ink outline-none focus:border-brand"
                >
                  {REJECT_REASONS.map((r) => (
                    <option key={r}>{r}</option>
                  ))}
                </select>
                <NoteField value={note} onChange={setNote} />
                <div className="grid grid-cols-2 gap-2">
                  <ActionButton tone="danger" onClick={() => onReject(reason, note || undefined)} icon={<XIcon size={18} />}>
                    رد کنتورخوانی
                  </ActionButton>
                  <ActionButton tone="neutral" onClick={() => setMode('idle')}>
                    انصراف
                  </ActionButton>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

function ReadingField({
  label,
  value,
  hint,
  strong,
  muted,
  footer,
}: {
  label: string
  value: string
  hint?: string
  strong?: boolean
  muted?: boolean
  /** Small extra line under the value (e.g. which model read it). */
  footer?: string
}) {
  return (
    <div className={cn('rounded-[10px] border px-3 py-2', strong ? 'border-brand/30 bg-brand-50' : 'border-line bg-white')}>
      <div className="flex items-center justify-between">
        <p className="text-[11px] text-mute">{label}</p>
        {hint && <p className="text-[10.5px] text-mute">{hint}</p>}
      </div>
      <p
        dir="ltr"
        className={cn(
          'num mt-0.5 text-end font-bold tracking-[0.14em]',
          strong ? 'text-[22px] text-ink' : 'text-[17px]',
          muted ? 'text-mute' : 'text-ink',
        )}
      >
        {toFa(value)}
      </p>
      {footer && (
        <p dir="ltr" className="truncate text-end text-[10px] text-mute" title={footer}>
          {footer}
        </p>
      )}
    </div>
  )
}

function NoteField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <textarea
      value={value}
      onChange={(e) => onChange(e.target.value)}
      rows={2}
      placeholder="توضیح (اختیاری)"
      className="w-full resize-none rounded-[10px] border-[1.5px] border-line px-3 py-2 text-[13px] text-ink outline-none focus:border-brand"
    />
  )
}

function IconButton({ children, label, onClick }: { children: ReactNode; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-9 w-9 place-items-center rounded-lg text-ink hover:bg-paper"
    >
      {children}
    </button>
  )
}

function ActionButton({
  children,
  tone,
  onClick,
  icon,
  disabled,
}: {
  children: ReactNode
  tone: 'success' | 'danger' | 'neutral'
  onClick: () => void
  icon?: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex h-11 items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-semibold transition-colors disabled:opacity-40',
        tone === 'success' && 'bg-success text-white hover:bg-[#12715D]',
        tone === 'danger' && 'border border-danger/30 bg-white text-danger hover:bg-danger-50',
        tone === 'neutral' && 'border border-line bg-white text-ink hover:bg-paper',
      )}
    >
      {icon}
      {children}
    </button>
  )
}
