/**
 * «ثبت درخواست کنتورخوانی پایانی»: a subscriber is moving out. The server
 * issues a link for one last reading of its own (separate from the cycle) and
 * sends it by SMS when asked; the reading is reviewed like any other.
 */
import { useState } from 'react'
import { AdminAuthError, AdminRequestError, createFinalRequest } from '@/data/store'
import type { FinalRequestCreated } from '@/data/types'
import { cn, toEn, toFa } from '@/lib/fa'
import { describeAdminError } from '../lib/staff'
import { ErrorText, Field, inputClass, Modal, PrimaryButton, SecondaryButton } from './ui'

type Props = {
  /** Prefilled (and fixed) when opened from a subscriber's row. */
  subscriptionId?: string
  onClose: () => void
  onCreated: (r: FinalRequestCreated) => void
  onAuthError: (reason: AdminAuthError['reason']) => void
}

export function FinalRequestForm({ subscriptionId, onClose, onCreated, onAuthError }: Props) {
  const [id, setId] = useState(subscriptionId ?? '')
  const [note, setNote] = useState('')
  const [send, setSend] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<FinalRequestCreated | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const clean = toEn(id).replace(/\D/g, '')

  const submit = async () => {
    if (clean.length !== 8) return setError(describeAdminError('id must be 8 digits'))
    setBusy(true)
    setError(null)
    try {
      const r = await createFinalRequest({ subscriptionId: clean, note: note.trim() || undefined, send })
      setDone(r)
      onCreated(r)
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setError(e instanceof AdminRequestError ? describeAdminError(e.code) : 'درخواست ثبت نشد. دوباره تلاش کنید.')
    } finally {
      setBusy(false)
    }
  }

  const copy = (text: string, what: string) =>
    void navigator.clipboard?.writeText(text).then(
      () => setCopied(what),
      () => setCopied(null),
    )

  return (
    <Modal title="درخواست کنتورخوانی پایانی (تخلیه واحد)" onClose={onClose} width={480}>
      {done ? (
        <div className="grid gap-3 text-[13px]">
          <p className="rounded-[10px] bg-[#e8f5f1] px-3 py-2 leading-6 text-success">
            درخواست برای اشتراک <span className="num font-semibold">{toFa(done.subscriptionId)}</span> ثبت شد.{' '}
            {done.sent ? 'لینک با پیامک برای مشترک فرستاده شد.' : done.hasPhone ? 'پیامک فرستاده نشد؛ متن زیر را بفرستید.' : 'شماره همراهی برای این مشترک ثبت نشده؛ لینک را از راه دیگری به او برسانید.'}
          </p>
          {done.url && (
            <div className="rounded-[10px] border border-line p-3">
              <p className="text-[12px] text-mute">لینک کنتورخوانی پایانی</p>
              <p className="num mt-1 break-all text-ink" dir="ltr">
                {done.url}
              </p>
              <div className="mt-2 flex gap-2">
                <SecondaryButton className="h-8 text-[12px]" onClick={() => copy(done.url!, 'url')}>
                  {copied === 'url' ? 'کپی شد' : 'کپی لینک'}
                </SecondaryButton>
                {done.smsText && (
                  <SecondaryButton className="h-8 text-[12px]" onClick={() => copy(done.smsText!, 'sms')}>
                    {copied === 'sms' ? 'کپی شد' : 'کپی متن پیامک'}
                  </SecondaryButton>
                )}
              </div>
            </div>
          )}
          <p className="text-[12px] leading-6 text-mute">کنتورخوانی پایانی جدا از دوره عادی ثبت می‌شود، مثل بقیه بررسی و تأیید می‌شود و در داشبورد مدیریت پیگیری می‌شود.</p>
          <div className="flex justify-end">
            <PrimaryButton onClick={onClose}>بستن</PrimaryButton>
          </div>
        </div>
      ) : (
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <p className="text-[12.5px] leading-6 text-mute">
            برای مشترکی که واحد را تخلیه می‌کند، یک لینک جداگانه برای ثبت آخرین عدد کنتور ساخته می‌شود. درخواست باز قبلی همین مشترک لغو می‌شود.
          </p>
          <Field label="شماره اشتراک">
            <input
              dir="ltr"
              inputMode="numeric"
              autoFocus={!subscriptionId}
              readOnly={!!subscriptionId}
              value={id}
              onChange={(e) => setId(e.target.value)}
              maxLength={8}
              className={cn(inputClass, 'num tracking-[0.12em]', subscriptionId && 'bg-paper')}
            />
          </Field>
          <Field label="توضیح (اختیاری)" hint="مثلاً تاریخ تخلیه یا نام مستأجر جدید">
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className={cn(inputClass, 'h-auto py-2')} />
          </Field>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
            ارسال پیامک لینک به شماره همراه ثبت‌شده
          </label>
          <ErrorText>{error}</ErrorText>
          <div className="flex justify-end gap-2">
            <SecondaryButton onClick={onClose}>انصراف</SecondaryButton>
            <PrimaryButton type="submit" busy={busy} disabled={clean.length !== 8}>
              ثبت درخواست
            </PrimaryButton>
          </div>
        </form>
      )}
    </Modal>
  )
}
