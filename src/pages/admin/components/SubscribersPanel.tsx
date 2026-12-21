import { useMemo, useState } from 'react'
import { AdminAuthError, AdminRequestError, saveSubscriber } from '@/data/store'
import { normalizeReading } from '@/data/common'
import { METER_DIGIT_OPTIONS, type Subscriber, type SubscriberInput } from '@/data/types'
import { cn, formatNumber, toEn, toFa } from '@/lib/fa'
import { describeAdminError } from '../lib/staff'
import { PencilIcon } from '../icons'
import { FinalRequestForm } from './FinalRequestForm'
import { ErrorText, Field, inputClass, Modal, PageHeader, PrimaryButton, SecondaryButton } from './ui'

const TYPES = ['خانگی', 'تجاری', 'اداری', 'صنعتی', 'تولیدی']

type Props = {
  subscribers: Subscriber[] | null
  /** Organizations a subscriber can belong to (staff who manage them); null hides the column and field. */
  orgs?: { id: number; name: string }[] | null
  canManage: boolean
  /** May register a final reading for a subscriber moving out. */
  canRequestFinal?: boolean
  onSaved: () => void
  onAuthError: (reason: AdminAuthError['reason']) => void
  onToast: (message: string) => void
}

/**
 * Subscribers («مشترکین»): define a subscriber with its meter size — 4 black
 * digits (+ 3 red drums) or 5 — previous reading and meters (QR serials).
 */
export function SubscribersPanel({ subscribers, orgs = null, canManage, canRequestFinal = false, onSaved, onAuthError, onToast }: Props) {
  const [finalFor, setFinalFor] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [digits, setDigits] = useState<'' | '4' | '5'>('')
  /** '' = all, 'none' = without an organization, else its id. */
  const [org, setOrg] = useState('')
  const orgName = useMemo(() => new Map((orgs ?? []).map((o) => [o.id, o.name])), [orgs])
  const [editing, setEditing] = useState<Subscriber | 'new' | null>(null)

  const shown = useMemo(() => {
    const q = toEn(query.trim())
    return (subscribers ?? []).filter(
      (s) =>
        (!digits || String(s.meterDigits) === digits) &&
        (!org || (org === 'none' ? s.orgId == null : String(s.orgId) === org)) &&
        (!q || s.id.includes(q) || s.address.includes(query.trim()) || (s.phone ?? '').includes(q) || s.meterSerials.some((m) => m.includes(q))),
    )
  }, [subscribers, query, digits, org])

  const four = (subscribers ?? []).filter((s) => s.meterDigits === 4).length

  return (
    <section>
      <PageHeader
        title="مشترکین"
        note={
          subscribers
            ? `${formatNumber(subscribers.length)} مشترک · ${formatNumber(subscribers.length - four)} کنتور ۵ رقمی · ${formatNumber(four)} کنتور ۴ رقمی`
            : 'در حال بارگذاری…'
        }
        action={canManage && <PrimaryButton onClick={() => setEditing('new')}>+ تعریف مشترک جدید</PrimaryButton>}
      />

      <div className="flex flex-wrap items-center gap-2 rounded-[14px] border border-line bg-white p-3">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="جستجوی اشتراک، نشانی، همراه یا سریال کنتور" className={cn(inputClass, 'bg-paper sm:w-[320px]')} />
        <div className="flex rounded-[10px] bg-paper p-1 text-[12.5px]" role="group" aria-label="نوع کنتور">
          {([['', 'همه'], ['5', '۵ رقمی'], ['4', '۴ رقمی']] as const).map(([v, label]) => (
            <button key={v} type="button" aria-pressed={digits === v} onClick={() => setDigits(v)} className={cn('h-8 rounded-[8px] px-3', digits === v ? 'bg-white font-semibold text-ink shadow-sm' : 'text-mute')}>
              {label}
            </button>
          ))}
        </div>
        {orgs && orgs.length > 0 && (
          <select value={org} onChange={(e) => setOrg(e.target.value)} aria-label="سازمان" className={cn(inputClass, 'w-auto bg-paper')}>
            <option value="">همه سازمان‌ها</option>
            {orgs.map((o) => (
              <option key={o.id} value={String(o.id)}>
                {o.name}
              </option>
            ))}
            <option value="none">بدون سازمان</option>
          </select>
        )}
        <span className="ms-auto text-[12.5px] text-mute">{formatNumber(shown.length)} مورد</span>
      </div>

      <div className="mt-4 overflow-x-auto rounded-[14px] border border-line bg-white">
        <table className="w-full min-w-[960px] text-[13px]">
          <thead>
            <tr className="border-b border-line bg-paper text-[12px] text-mute">
              <th className="px-3 py-2.5 text-start font-medium">اشتراک</th>
              <th className="px-3 py-2.5 text-start font-medium">نشانی</th>
              {orgs && <th className="px-3 py-2.5 text-start font-medium">سازمان</th>}
              <th className="px-3 py-2.5 text-start font-medium">ناحیه / نوع</th>
              <th className="px-3 py-2.5 text-start font-medium">کنتور</th>
              <th className="px-3 py-2.5 text-end font-medium">کنتورخوانی قبلی</th>
              <th className="px-3 py-2.5 text-start font-medium">همراه</th>
              <th className="px-3 py-2.5 text-start font-medium">سریال کنتور</th>
              {(canManage || canRequestFinal) && <th className="px-3 py-2.5" />}
            </tr>
          </thead>
          <tbody>
            {shown.slice(0, 500).map((s) => (
              <tr key={s.id} className="border-b border-line last:border-0 hover:bg-paper/60">
                <td className="num px-3 py-2.5 font-semibold text-ink">{toFa(s.id)}</td>
                <td className="max-w-[260px] truncate px-3 py-2.5 text-[#5B5F61]">{s.address || '—'}</td>
                {orgs && <td className="whitespace-nowrap px-3 py-2.5 text-[12.5px] text-[#5B5F61]">{s.orgId != null ? (orgName.get(s.orgId) ?? '—') : '—'}</td>}
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B5F61]">
                  {s.district} · {s.type || '—'}
                </td>
                <td className="px-3 py-2.5">
                  <span className={cn('inline-flex whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold', s.meterDigits === 4 ? 'bg-brand-50 text-[#A9460F]' : 'bg-navy-50 text-navy')}>
                    {s.meterDigits === 4 ? '۴ رقمی' : '۵ رقمی'}
                  </span>
                </td>
                <td className="num whitespace-nowrap px-3 py-2.5 text-end tracking-[0.12em] text-ink" dir="ltr">
                  {s.previousReading ? toFa(s.previousReading) : '—'}
                </td>
                <td className="num whitespace-nowrap px-3 py-2.5 text-[#5B5F61]" dir="ltr">
                  {s.phone ? toFa(s.phone) : '—'}
                </td>
                <td className="num px-3 py-2.5 text-[12px] text-mute">{s.meterSerials.length ? toFa(s.meterSerials.join('، ')) : '—'}</td>
                {(canManage || canRequestFinal) && (
                  <td className="whitespace-nowrap px-3 py-2.5 text-end">
                    {canRequestFinal && (
                      <button
                        type="button"
                        onClick={() => setFinalFor(s.id)}
                        title="کنتورخوانی پایانی برای تخلیه واحد"
                        className="me-1.5 inline-flex h-8 items-center rounded-lg border border-line px-2.5 text-[12px] text-ink hover:bg-white"
                      >
                        کنتورخوانی پایانی
                      </button>
                    )}
                    {canManage && (
                      <button type="button" onClick={() => setEditing(s)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-[12px] text-ink hover:bg-white">
                        <PencilIcon size={13} /> ویرایش
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {subscribers && !shown.length && <p className="p-8 text-center text-[13px] text-mute">مشترکی پیدا نشد.</p>}
        {shown.length > 500 && <p className="border-t border-line p-3 text-center text-[12px] text-mute">۵۰۰ مورد اول نمایش داده شد؛ برای یافتن بقیه جستجو کنید.</p>}
      </div>

      {editing && (
        <SubscriberForm
          initial={editing === 'new' ? null : editing}
          existingIds={new Set((subscribers ?? []).map((s) => s.id))}
          orgs={orgs}
          onClose={() => setEditing(null)}
          onSave={async (input) => {
            try {
              await saveSubscriber(input)
              onToast(editing === 'new' ? 'مشترک تعریف شد' : 'تغییرات ذخیره شد')
              setEditing(null)
              onSaved()
              return null
            } catch (e) {
              if (e instanceof AdminAuthError) {
                onAuthError(e.reason)
                return e.reason === 'forbidden' ? 'اجازه این کار را ندارید.' : null
              }
              return e instanceof AdminRequestError ? describeAdminError(e.code) : 'ذخیره انجام نشد. اتصال را بررسی کنید.'
            }
          }}
        />
      )}
      {finalFor && (
        <FinalRequestForm
          subscriptionId={finalFor}
          onClose={() => setFinalFor(null)}
          onCreated={(r) => onToast(r.sent ? 'درخواست ثبت و پیامک فرستاده شد' : 'درخواست کنتورخوانی پایانی ثبت شد')}
          onAuthError={onAuthError}
        />
      )}
    </section>
  )
}

function SubscriberForm({
  initial,
  existingIds,
  orgs,
  onClose,
  onSave,
}: {
  initial: Subscriber | null
  existingIds: Set<string>
  orgs: { id: number; name: string }[] | null
  onClose: () => void
  onSave: (input: SubscriberInput) => Promise<string | null>
}) {
  const [id, setId] = useState(initial?.id ?? '')
  const [meterDigits, setMeterDigits] = useState<number>(initial?.meterDigits ?? 5)
  const [previous, setPrevious] = useState(initial?.previousReading ? String(Number(initial.previousReading)) : '0')
  const [previousDate, setPreviousDate] = useState(initial?.previousReadingDate ?? '')
  const [address, setAddress] = useState(initial?.address ?? '')
  const [district, setDistrict] = useState(initial?.district && initial.district !== '—' ? initial.district : '')
  const [type, setType] = useState(initial?.type || 'خانگی')
  const [phone, setPhone] = useState(initial?.phone ?? '')
  const [serials, setSerials] = useState((initial?.meterSerials ?? []).join('\n'))
  const [orgId, setOrgId] = useState(initial?.orgId != null ? String(initial.orgId) : '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const normalized = normalizeReading(previous || '0', meterDigits)
  const idOk = /^\d{8}$/.test(id)
  const duplicate = !initial && existingIds.has(id)
  const phoneOk = !phone || /^(09\d{9}|\+?98\d{10})$/.test(phone)

  const submit = async () => {
    if (!idOk) return setError('شماره اشتراک باید ۸ رقم باشد.')
    if (duplicate) return setError('این شماره اشتراک قبلاً تعریف شده است؛ از دکمه ویرایش آن استفاده کنید.')
    if (normalized === null) return setError(`کنتورخوانی قبلی برای کنتور ${toFa(meterDigits)} رقمی حداکثر ${toFa(meterDigits)} رقم است.`)
    if (!phoneOk) return setError('شماره همراه باید ۱۱ رقم و با ۰۹ شروع شود.')
    setBusy(true)
    setError(null)
    const meterSerials = serials
      .split(/[\s,،]+/)
      .map((x) => toEn(x).trim())
      .filter(Boolean)
    const message = await onSave({
      id,
      meterDigits,
      previousReading: normalized,
      previousReadingDate: previousDate.trim() || null,
      address: address.trim(),
      district: district.trim(),
      type,
      phone: phone || null,
      meterSerials,
      replaceMeters: true,
      ...(orgs ? { orgId: orgId ? Number(orgId) : null } : {}),
    })
    setBusy(false)
    if (message) setError(message)
  }

  return (
    <Modal title={initial ? `ویرایش مشترک ${toFa(initial.id)}` : 'تعریف مشترک جدید'} onClose={onClose} width={620}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="شماره اشتراک (۸ رقم)">
            <input
              dir="ltr"
              inputMode="numeric"
              autoFocus={!initial}
              disabled={!!initial}
              value={toFa(id)}
              onChange={(e) => setId(toEn(e.target.value).replace(/\D/g, '').slice(0, 8))}
              className={cn(inputClass, 'num tracking-[0.15em]')}
            />
          </Field>
          <Field label="شماره همراه (برای پیامک لینک)">
            <input dir="ltr" inputMode="tel" value={toFa(phone)} onChange={(e) => setPhone(toEn(e.target.value).replace(/[^\d+]/g, '').slice(0, 13))} placeholder="۰۹۱۲۳۴۵۶۷۸۹" className={cn(inputClass, 'num')} />
          </Field>
        </div>

        <fieldset>
          <legend className="mb-1.5 text-[12.5px] font-semibold text-ink">نوع کنتور</legend>
          <div className="grid grid-cols-2 gap-2">
            {METER_DIGIT_OPTIONS.map((n) => (
              <button
                key={n}
                type="button"
                aria-pressed={meterDigits === n}
                onClick={() => setMeterDigits(n)}
                className={cn('rounded-[12px] border-[1.5px] p-3 text-start transition-colors', meterDigits === n ? 'border-brand bg-brand-50' : 'border-line hover:border-[#D4D0CC]')}
              >
                <span className="block text-[13.5px] font-bold text-ink">کنتور {toFa(n)} رقمی</span>
                <MeterDrums black={n} red={n === 4 ? 3 : 0} />
                <span className="mt-1.5 block text-[11.5px] text-mute">{n === 4 ? '۴ رقم سیاه و ۳ رقم قرمز؛ فقط ۴ رقم سیاه خوانده می‌شود' : '۵ رقم سیاه'}</span>
              </button>
            ))}
          </div>
        </fieldset>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="کنتورخوانی قبلی"
            hint={normalized === null ? <span className="text-danger">حداکثر {toFa(meterDigits)} رقم</span> : `ذخیره می‌شود: ${toFa(normalized)} · صفر یعنی کنتور تازه (بدون شرط فاصله)`}
          >
            <input dir="ltr" inputMode="numeric" value={toFa(previous)} onChange={(e) => setPrevious(toEn(e.target.value).replace(/\D/g, '').slice(0, 9))} className={cn(inputClass, 'num tracking-[0.15em]')} />
          </Field>
          <Field label="تاریخ کنتورخوانی قبلی" hint="مثلاً «شهریور ۱۴۰۵»">
            <input value={previousDate} onChange={(e) => setPreviousDate(e.target.value)} className={inputClass} />
          </Field>
        </div>

        {orgs && (
          <Field label="سازمان (حساب مدیریتی)" hint="مدیران همین سازمان این مشترک را در داشبورد مدیریت می‌بینند و کنتورخوانی‌اش از سهمیه آن کم می‌شود.">
            <select value={orgId} onChange={(e) => setOrgId(e.target.value)} className={inputClass}>
              <option value="">بدون سازمان</option>
              {orgs.map((o) => (
                <option key={o.id} value={String(o.id)}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label="نشانی">
          <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="ناحیه">
            <input value={district} onChange={(e) => setDistrict(e.target.value)} placeholder="ناحیه ۱" className={inputClass} />
          </Field>
          <Field label="نوع اشتراک">
            <select value={type} onChange={(e) => setType(e.target.value)} className={inputClass}>
              {[...new Set([...TYPES, type])].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
        </div>

        <Field label="سریال کنتور (QR)" hint="هر سریال در یک خط. عکس فقط با QR همین کنتورها پذیرفته می‌شود.">
          <textarea dir="ltr" rows={2} value={serials} onChange={(e) => setSerials(e.target.value)} className={cn(inputClass, 'num h-auto py-2')} />
        </Field>

        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <SecondaryButton onClick={onClose}>انصراف</SecondaryButton>
          <PrimaryButton type="submit" busy={busy} disabled={!idOk || normalized === null}>
            {initial ? 'ذخیره تغییرات' : 'تعریف مشترک'}
          </PrimaryButton>
        </div>
      </form>
    </Modal>
  )
}

/** A tiny counter illustration: black drums, then red ones. */
function MeterDrums({ black, red }: { black: number; red: number }) {
  return (
    <span className="mt-2 flex gap-[3px]" dir="ltr" aria-hidden>
      {Array.from({ length: black }, (_, i) => (
        <span key={`b${i}`} className="grid h-6 w-[18px] place-items-center rounded-[3px] bg-ink text-[11px] font-bold text-white">
          {i}
        </span>
      ))}
      {Array.from({ length: red }, (_, i) => (
        <span key={`r${i}`} className="grid h-6 w-[18px] place-items-center rounded-[3px] bg-danger text-[11px] font-bold text-white">
          {i + black}
        </span>
      ))}
    </span>
  )
}
