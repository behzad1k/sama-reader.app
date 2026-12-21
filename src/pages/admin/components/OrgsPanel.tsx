import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { AdminAuthError, AdminRequestError, listOrgs, saveOrg } from '@/data/store'
import { faDate } from '@/data/periods'
import type { Organization, OrganizationInput } from '@/data/types'
import { cn, formatNumber, toEn, toFa } from '@/lib/fa'
import { daysLeft, ORG_STATE_LABELS, ORG_STATE_TONES, PLAN_PRESETS, readingsShare, timeUsed } from '../lib/orgs'
import { describeAdminError } from '../lib/staff'
import { PencilIcon } from '../icons'
import { ErrorText, Field, inputClass, Modal, PageHeader, PrimaryButton, SecondaryButton } from './ui'

type Props = {
  onAuthError: (reason: AdminAuthError['reason']) => void
  onToast: (message: string) => void
  /** Called after a save, so lists that show organizations re-load. */
  onChanged?: () => void
}

/**
 * Organizations («سازمان‌ها»): each customer with its own manager dashboard —
 * a city's water company or a region — and its plan: from / until (a year, a
 * month or less) and how many readings it includes. Subscribers and manager
 * accounts are assigned to one in «مشترکین» and «کاربران».
 */
export function OrgsPanel({ onAuthError, onToast, onChanged }: Props) {
  const navigate = useNavigate()
  const [orgs, setOrgs] = useState<Organization[] | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [editing, setEditing] = useState<Organization | 'new' | null>(null)

  const load = useCallback(async () => {
    try {
      setOrgs(await listOrgs())
      setLoadError(false)
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setLoadError(true)
    }
  }, [onAuthError])
  useEffect(() => {
    void load()
  }, [load])

  const save = async (input: OrganizationInput, org: Organization | null): Promise<string | null> => {
    try {
      await saveOrg(org?.id ?? null, input)
      onToast(org ? 'تغییرات سازمان ذخیره شد' : 'سازمان ساخته شد')
      setEditing(null)
      void load()
      onChanged?.()
      return null
    } catch (e) {
      if (e instanceof AdminAuthError) {
        onAuthError(e.reason)
        return null
      }
      return e instanceof AdminRequestError ? describeAdminError(e.code) : 'ذخیره انجام نشد. اتصال را بررسی کنید.'
    }
  }

  return (
    <section>
      <PageHeader
        title="سازمان‌ها و حساب‌های مدیریتی"
        note="هر سازمان (مثلاً آب و فاضلاب قم یا یک منطقه تهران) داشبورد مدیریت خودش را دارد، با بازه اعتبار و سقف تعداد کنتورخوانی. مشترکین را در «مشترکین» و مدیران را در «کاربران» به سازمان وصل کنید."
        action={<PrimaryButton onClick={() => setEditing('new')}>+ سازمان جدید</PrimaryButton>}
      />

      {loadError && <p className="rounded-[14px] border border-line bg-white p-6 text-center text-[13px] text-danger">فهرست سازمان‌ها بارگذاری نشد.</p>}
      {orgs && !orgs.length && (
        <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] leading-7 text-mute">
          هنوز سازمانی تعریف نشده است. برای هر مشتری (شرکت آب و فاضلاب یا منطقه) یک سازمان بسازید.
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {orgs?.map((o) => (
          <OrgCard key={o.id} org={o} onEdit={() => setEditing(o)} onOpen={() => navigate(`/manager?org=${o.id}`)} />
        ))}
      </div>

      {editing && <OrgForm org={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSave={save} />}
    </section>
  )
}

function OrgCard({ org, onEdit, onOpen }: { org: Organization; onEdit: () => void; onOpen: () => void }) {
  const time = timeUsed(org)
  const reads = readingsShare(org)
  return (
    <article className="flex flex-col rounded-[14px] border border-line bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-[15px] font-bold text-ink">{org.name}</h2>
          {org.note && <p className="mt-0.5 truncate text-[12px] text-mute">{org.note}</p>}
        </div>
        <span className={cn('shrink-0 rounded-full px-2.5 py-1 text-[11.5px] font-semibold', ORG_STATE_TONES[org.state])}>{ORG_STATE_LABELS[org.state]}</span>
      </div>

      <Meter
        label="اعتبار"
        value={
          org.state === 'not_started'
            ? `از ${faDate(org.startsAt)}`
            : org.state === 'expired'
              ? `پایان: ${faDate(org.endsAt)}`
              : `${toFa(daysLeft(org))} روز مانده · تا ${faDate(org.endsAt)}`
        }
        share={time}
        warn={time >= 0.9}
      />
      <Meter
        label="کنتورخوانی"
        value={org.readingLimit == null ? `${formatNumber(org.readingsUsed)} (بدون سقف)` : `${formatNumber(org.readingsUsed)} از ${formatNumber(org.readingLimit)}`}
        share={reads}
        warn={(reads ?? 0) >= 0.9}
      />

      <dl className="mt-3 grid grid-cols-2 gap-2 text-[12px]">
        <div className="rounded-[10px] bg-paper px-3 py-2">
          <dt className="text-mute">مشترکین</dt>
          <dd className="num mt-0.5 text-[14px] font-bold text-ink">{formatNumber(org.subscribers)}</dd>
        </div>
        <div className="rounded-[10px] bg-paper px-3 py-2">
          <dt className="text-mute">مدیران فعال</dt>
          <dd className="num mt-0.5 text-[14px] font-bold text-ink">{formatNumber(org.managers)}</dd>
        </div>
      </dl>

      <div className="mt-4 flex gap-2">
        <button type="button" onClick={onEdit} className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-[10px] border border-line text-[12.5px] text-ink hover:bg-paper">
          <PencilIcon size={13} /> ویرایش و تمدید
        </button>
        <button type="button" onClick={onOpen} className="inline-flex h-9 flex-1 items-center justify-center rounded-[10px] bg-navy text-[12.5px] font-semibold text-white hover:bg-navy/90">
          مشاهده داشبورد
        </button>
      </div>
    </article>
  )
}

function Meter({ label, value, share, warn }: { label: string; value: string; share: number | null; warn: boolean }) {
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-mute">{label}</span>
        <span className="num truncate font-medium text-ink">{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
        {share != null && <div className={cn('h-full rounded-full', warn ? 'bg-danger' : 'bg-brand')} style={{ width: `${Math.round(share * 100)}%` }} />}
      </div>
    </div>
  )
}

const DAY = 864e5
/** yyyy-mm-dd (local) for <input type="date">. */
const toInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fromInput = (v: string, endOfDay = false) => {
  const [y, m, d] = v.split('-').map(Number)
  if (!y || !m || !d) return null
  return endOfDay ? new Date(y, m - 1, d, 23, 59, 59) : new Date(y, m - 1, d)
}

function OrgForm({ org, onClose, onSave }: { org: Organization | null; onClose: () => void; onSave: (input: OrganizationInput, org: Organization | null) => Promise<string | null> }) {
  const [name, setName] = useState(org?.name ?? '')
  const [start, setStart] = useState(toInput(org?.startsAt ?? new Date()))
  const [end, setEnd] = useState(toInput(org?.endsAt ?? new Date(Date.now() + 365 * DAY)))
  const [limit, setLimit] = useState(org?.readingLimit != null ? String(org.readingLimit) : '')
  const [active, setActive] = useState(org?.active ?? true)
  const [note, setNote] = useState(org?.note ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const startsAt = fromInput(start)
  const endsAt = fromInput(end, true)
  const datesOk = !!startsAt && !!endsAt && endsAt > startsAt

  /** New account: the plan length from its start. Existing one: extend from its end (or from today if it has passed). */
  const applyPreset = (days: number) => {
    if (!org) {
      const from = startsAt ?? new Date()
      setEnd(toInput(new Date(from.getTime() + days * DAY)))
    } else {
      const base = Math.max(Date.now(), (endsAt ?? org.endsAt).getTime())
      setEnd(toInput(new Date(base + days * DAY)))
    }
  }

  const submit = async () => {
    if (!name.trim()) return setError('نام سازمان را وارد کنید.')
    if (!datesOk) return setError('تاریخ پایان اعتبار باید بعد از تاریخ شروع باشد.')
    const readingLimit = limit.trim() ? Number(toEn(limit)) : null
    if (readingLimit != null && (!Number.isInteger(readingLimit) || readingLimit < 0)) return setError('سقف کنتورخوانی باید عدد صحیح باشد.')
    setBusy(true)
    setError(null)
    const message = await onSave({ name: name.trim(), startsAt: startsAt!, endsAt: endsAt!, readingLimit, active, note: note.trim() || null }, org)
    setBusy(false)
    if (message) setError(message)
  }

  return (
    <Modal title={org ? `ویرایش ${org.name}` : 'سازمان جدید'} onClose={onClose} width={580}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="نام سازمان" hint="مثلاً «آب و فاضلاب قم» یا «آبفای منطقه ۳ تهران»؛ در داشبورد مدیر نمایش داده می‌شود.">
          <input autoFocus={!org} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>

        <fieldset className="rounded-[12px] bg-paper p-3">
          <legend className="sr-only">بازه اعتبار</legend>
          <p className="mb-2 text-[12.5px] font-semibold text-ink">{org ? 'بازه اعتبار و تمدید' : 'بازه اعتبار'}</p>
          <div className="mb-3 flex flex-wrap gap-1.5">
            {PLAN_PRESETS.map((p) => (
              <button key={p.days} type="button" onClick={() => applyPreset(p.days)} className="h-8 rounded-[8px] border border-line bg-white px-3 text-[12px] text-ink hover:border-brand">
                {org ? `+ ${p.label}` : p.label}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="از" hint={startsAt ? faDate(startsAt) : undefined}>
              <input type="date" dir="ltr" value={start} onChange={(e) => setStart(e.target.value)} className={inputClass} />
            </Field>
            <Field label="تا" hint={endsAt ? (datesOk ? `${faDate(endsAt)} · ${toFa(Math.round((endsAt.getTime() - startsAt!.getTime()) / DAY))} روز` : <span className="text-danger">باید بعد از شروع باشد</span>) : undefined}>
              <input type="date" dir="ltr" value={end} onChange={(e) => setEnd(e.target.value)} className={inputClass} />
            </Field>
          </div>
        </fieldset>

        <Field label="سقف تعداد کنتورخوانی در این بازه" hint="خالی یعنی بدون سقف. هر اشتراک در هر دوره یک کنتورخوانی حساب می‌شود؛ با رسیدن به سقف، کنتورخوانی جدید پذیرفته نمی‌شود.">
          <input dir="ltr" inputMode="numeric" value={toFa(limit)} onChange={(e) => setLimit(toEn(e.target.value).replace(/\D/g, '').slice(0, 9))} placeholder="بدون سقف" className={cn(inputClass, 'num')} />
        </Field>

        <Field label="یادداشت (اختیاری)" hint="مثلاً شماره قرارداد">
          <input value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
        </Field>

        <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-[18px] w-[18px] accent-[#D4591A]" />
          حساب فعال است
          <span className="text-[12px] text-mute">(غیرفعال: داشبورد مدیر و کنتورخوانی مشترکینش بسته می‌شود)</span>
        </label>

        {org && (
          <p className="rounded-[10px] bg-paper px-3 py-2 text-[12px] leading-6 text-mute">
            مصرف‌شده تا امروز: {formatNumber(org.readingsUsed)} کنتورخوانی از {formatNumber(org.subscribers)} مشترک. با تمدید یا افزایش سقف، کنتورخوانی دوباره باز می‌شود.
          </p>
        )}

        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <SecondaryButton onClick={onClose}>انصراف</SecondaryButton>
          <PrimaryButton type="submit" busy={busy} disabled={!datesOk || !name.trim()}>
            {org ? 'ذخیره' : 'ساخت سازمان'}
          </PrimaryButton>
        </div>
      </form>
    </Modal>
  )
}
