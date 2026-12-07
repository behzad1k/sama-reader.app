import type { ReactNode } from 'react'
import type { Submission } from '@/data/types'
import { cn, formatDate, formatNumber, formatTime, toFa } from '@/lib/fa'
import { ScanLineIcon } from '../icons'
import { consumption, isNewRecord, type Flag } from '../lib/readings'
import { FlagBadge, StatusBadge } from './Badges'
import { MeterPhoto } from './MeterPhoto'

type Props = {
  rows: Submission[]
  flags: Map<string, Flag[]>
  selected: Set<string>
  openId: string | null
  onToggle: (id: string) => void
  onToggleAll: () => void
  onOpen: (id: string) => void
}

export function ReadingsTable({ rows, flags, selected, openId, onToggle, onToggleAll, onOpen }: Props) {
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id))
  return (
    <div className="mt-4 overflow-x-auto rounded-[14px] border border-line bg-white">
      <table className="w-full min-w-[980px] border-collapse text-[13px]">
        <thead>
          <tr className="border-b border-line bg-paper text-[12px] text-mute">
            <th className="w-10 px-3 py-2.5">
              <input
                type="checkbox"
                aria-label="انتخاب همه"
                checked={allSelected}
                onChange={onToggleAll}
                className="h-4 w-4 accent-[#D4591A]"
              />
            </th>
            <HeaderCell>عکس</HeaderCell>
            <HeaderCell>اشتراک</HeaderCell>
            <HeaderCell>کنتورخوانی قبلی ← جدید</HeaderCell>
            <HeaderCell>مصرف</HeaderCell>
            <HeaderCell>روش ثبت</HeaderCell>
            <HeaderCell>هشدارها</HeaderCell>
            <HeaderCell>زمان ثبت</HeaderCell>
            <HeaderCell>وضعیت</HeaderCell>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => {
            const rowFlags = flags.get(s.id) ?? []
            const used = consumption(s)
            return (
              <tr
                key={s.id}
                onClick={() => onOpen(s.id)}
                className={cn(
                  'cursor-pointer border-b border-line last:border-b-0 hover:bg-[#FBFAF9]',
                  openId === s.id && 'bg-brand-50/60',
                )}
              >
                <td className="px-3 py-2" onClick={(e) => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    aria-label={`انتخاب ${s.subscriptionId}`}
                    checked={selected.has(s.id)}
                    onChange={() => onToggle(s.id)}
                    className="h-4 w-4 accent-[#D4591A]"
                  />
                </td>
                <td className="px-2 py-2">
                  <MeterPhoto submission={s} size={120} loading="lazy" className="h-12 w-12 rounded-lg" />
                </td>
                <td className="max-w-[260px] px-3 py-2">
                  <p className="flex items-center justify-end gap-1.5">
                    {s.attempts && s.attempts > 1 && (
                      <span
                        title="مشترک این دوره چند بار ثبت کرده؛ آخرین ثبت نمایش داده می‌شود"
                        className="rounded-md bg-paper px-1.5 py-0.5 text-[10.5px] font-medium text-mute"
                      >
                        {toFa(s.attempts)} بار ثبت
                      </span>
                    )}
                    <span dir="ltr" className="num font-semibold text-ink">
                      {toFa(s.subscriptionId)}
                    </span>
                  </p>
                  <p className="truncate text-[11.5px] text-mute">{s.address}</p>
                </td>
                <td className="px-3 py-2">
                  {isNewRecord(s) ? (
                    <span className="me-1.5 rounded-md bg-brand-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand">جدید</span>
                  ) : (
                    <>
                      <span dir="ltr" className="num text-mute">
                        {toFa(s.previousReading ?? '')}
                      </span>
                      <span className="mx-1.5 text-mute">←</span>
                    </>
                  )}
                  <span dir="ltr" className="num font-bold text-ink">
                    {toFa(s.approvedReading ?? s.reading)}
                  </span>
                </td>
                <td
                  className={cn(
                    'px-3 py-2 font-semibold',
                    rowFlags.includes('high') ? 'text-[#8A5A06]' : used === null && !isNewRecord(s) ? 'text-danger' : 'text-ink',
                  )}
                >
                  {used === null ? '—' : formatNumber(used)}
                </td>
                <td className="px-3 py-2 text-[12px]">
                  {s.entry === 'auto' ? (
                    <span className="inline-flex items-center gap-1 text-ink">
                      <ScanLineIcon size={14} className="text-brand" />
                      خودکار
                      {s.ocrConfidence !== null && (
                        <span className="num text-mute"> {toFa(Math.round(s.ocrConfidence * 100))}٪</span>
                      )}
                    </span>
                  ) : (
                    <span className="text-ink">ورود دستی</span>
                  )}
                </td>
                <td className="px-3 py-2">
                  <div className="flex max-w-[230px] flex-wrap gap-1">
                    {rowFlags.length ? (
                      rowFlags.map((f) => <FlagBadge key={f} flag={f} />)
                    ) : (
                      <span className="text-[12px] text-mute">—</span>
                    )}
                  </div>
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-[12px] text-mute">
                  {formatDate(s.submittedAt)}
                  <br />
                  <span className="num">{formatTime(s.submittedAt)}</span>
                </td>
                <td className="px-3 py-2">
                  <StatusBadge status={s.status} />
                </td>
              </tr>
            )
          })}
          {!rows.length && (
            <tr>
              <td colSpan={9} className="px-4 py-14 text-center text-[13.5px] text-mute">
                موردی با این فیلترها پیدا نشد.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

function HeaderCell({ children }: { children: ReactNode }) {
  return <th className="whitespace-nowrap px-3 py-2.5 text-start font-medium">{children}</th>
}
