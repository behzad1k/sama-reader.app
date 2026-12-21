/** «کنتورخوانی پایانی»: readings for subscribers moving out, and where each stands. */
import { useState } from 'react'
import type { AdminAuthError } from '@/data/store'
import type { FinalRequest } from '@/data/types'
import { cn, formatDate, formatNumber, toFa } from '@/lib/fa'
import { StatTile } from '@/pages/admin/components/charts'
import { FinalRequestForm } from '@/pages/admin/components/FinalRequestForm'
import { PageHeader, PrimaryButton } from '@/pages/admin/components/ui'

const STATUS: Record<FinalRequest['status'], { label: string; className: string }> = {
  waiting: { label: 'در انتظار ثبت مشترک', className: 'bg-paper text-mute' },
  submitted: { label: 'ثبت شد، در حال بررسی', className: 'bg-navy-50 text-navy' },
  verified: { label: 'تأیید شد', className: 'bg-[#e8f5f1] text-success' },
  expired: { label: 'لینک منقضی شد', className: 'bg-amber-50 text-[#6B4A06]' },
  cancelled: { label: 'لغو شد', className: 'bg-paper text-mute line-through' },
}

type Props = {
  requests: FinalRequest[]
  canCreate: boolean
  onCreated: () => void
  onAuthError: (reason: AdminAuthError['reason']) => void
}

export function FinalPanel({ requests, canCreate, onCreated, onAuthError }: Props) {
  const [creating, setCreating] = useState(false)
  const count = (s: FinalRequest['status']) => requests.filter((r) => r.status === s).length
  return (
    <section>
      <PageHeader
        title="کنتورخوانی پایانی (تخلیه واحد)"
        note="برای مشترکی که واحد را تخلیه می‌کند، یک لینک جداگانه برای آخرین عدد کنتور فرستاده می‌شود؛ کارشناس آن را بررسی و تأیید می‌کند."
        action={canCreate && <PrimaryButton onClick={() => setCreating(true)}>+ ثبت درخواست کنتورخوانی پایانی</PrimaryButton>}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="در انتظار مشترک" value={formatNumber(count('waiting'))} />
        <StatTile label="در حال بررسی" value={formatNumber(count('submitted'))} />
        <StatTile label="تأییدشده" value={formatNumber(count('verified'))} tone="success" />
        <StatTile label="منقضی" value={formatNumber(count('expired'))} tone="warn" />
      </div>
      <div className="overflow-x-auto rounded-[14px] border border-line bg-white">
        <table className="w-full min-w-[820px] text-[13px]">
          <thead>
            <tr className="border-b border-line bg-paper text-[12px] text-mute">
              <th className="px-3 py-2.5 text-start font-medium">اشتراک</th>
              <th className="px-3 py-2.5 text-start font-medium">توضیح</th>
              <th className="px-3 py-2.5 text-start font-medium">ثبت درخواست</th>
              <th className="px-3 py-2.5 text-start font-medium">وضعیت</th>
              <th className="px-3 py-2.5 text-end font-medium">عدد پایانی</th>
              <th className="px-3 py-2.5 text-start font-medium">کد پیگیری</th>
            </tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <td className="px-3 py-2.5">
                  <span className="num font-semibold text-ink">{toFa(r.subscriptionId)}</span>
                  <span className="block text-[11.5px] text-mute">
                    {r.district} · {r.type || '—'}
                  </span>
                </td>
                <td className="max-w-[240px] px-3 py-2.5 text-[#5B5F61]">{r.note || '—'}</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-[#5B5F61]">
                  {formatDate(r.createdAt)}
                  <span className="block text-[11.5px] text-mute">
                    {r.requestedBy}
                    {r.sentAt ? ' · پیامک شد' : ''}
                  </span>
                </td>
                <td className="px-3 py-2.5">
                  <span className={cn('whitespace-nowrap rounded-md px-2 py-0.5 text-[12px] font-semibold', STATUS[r.status].className)}>{STATUS[r.status].label}</span>
                  {r.status === 'waiting' && r.expiresAt && <span className="mt-0.5 block text-[11px] text-mute">تا {formatDate(r.expiresAt)}</span>}
                </td>
                <td className="num px-3 py-2.5 text-end font-semibold tracking-[0.1em] text-ink" dir="ltr">
                  {r.reading ? toFa(r.reading) : '—'}
                </td>
                <td className="num px-3 py-2.5 text-[12px] text-mute" dir="ltr">
                  {r.trackingCode ? toFa(r.trackingCode) : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!requests.length && <p className="p-8 text-center text-[13px] text-mute">هنوز درخواستی ثبت نشده است.</p>}
      </div>
      {creating && (
        <FinalRequestForm
          onClose={() => setCreating(false)}
          onCreated={() => onCreated()}
          onAuthError={onAuthError}
        />
      )}
    </section>
  )
}
