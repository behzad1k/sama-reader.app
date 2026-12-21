/** Pieces the manager dashboard's pages share: filters, flag chips, the photo viewer. */
import { useEffect, type ReactNode } from 'react'
import type { ManagerOverview } from '@/data/types'
import { cn, formatDate, formatTime, toFa } from '@/lib/fa'
import { MeterPhoto } from '@/pages/admin/components/MeterPhoto'
import { XIcon } from '@/pages/admin/icons'
import { FLAGS, m3, type Filter, type Flag, type Month, type Row } from '../lib/managerStats'

export type PanelProps = {
  data: ManagerOverview
  rows: Row[]
  months: { key: string; label: string }[]
  month: Month
  onMonth: (key: string) => void
  filter: Filter
  onFilter: (f: Filter) => void
  onToast: (message: string) => void
}


const selectClass = 'h-10 rounded-[10px] border border-line bg-white px-2.5 text-[13px] text-ink outline-none focus:border-brand'

/** Month, district and type, in one row above the charts. */
export function FilterBar({ data, months, month, onMonth, filter, onFilter, extra }: Omit<PanelProps, 'rows' | 'onToast'> & { extra?: ReactNode }) {
  const districts = [...new Set(data.subscribers.map((s) => s.district))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fa'))
  const types = [...new Set(data.subscribers.map((s) => s.type))].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fa'))
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-[14px] border border-line bg-white p-3">
      <select value={month.key} onChange={(e) => onMonth(e.target.value)} className={cn(selectClass, 'font-semibold')} aria-label="ماه">
        {[...months].reverse().map((m) => (
          <option key={m.key} value={m.key}>
            {m.label}
          </option>
        ))}
      </select>
      <select value={filter.district} onChange={(e) => onFilter({ ...filter, district: e.target.value })} className={selectClass} aria-label="ناحیه">
        <option value="">همه نواحی</option>
        {districts.map((d) => (
          <option key={d}>{d}</option>
        ))}
      </select>
      <select value={filter.type} onChange={(e) => onFilter({ ...filter, type: e.target.value })} className={selectClass} aria-label="نوع اشتراک">
        <option value="">همه انواع اشتراک</option>
        {types.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
      {(filter.district || filter.type) && (
        <button type="button" onClick={() => onFilter({ district: '', type: '' })} className="h-9 px-2 text-[12px] text-brand">
          پاک کردن فیلترها
        </button>
      )}
      {extra && <div className="ms-auto flex flex-wrap items-center gap-2">{extra}</div>}
    </div>
  )
}

export function FlagChips({ flags, limit }: { flags: Flag[]; limit?: number }) {
  const shown = limit ? flags.slice(0, limit) : flags
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((f) => (
        <span
          key={f}
          title={FLAGS[f].hint}
          className={cn('whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold', FLAGS[f].group === 'wrong' ? 'bg-amber-50 text-[#6B4A06]' : 'bg-danger-50 text-danger')}
        >
          {FLAGS[f].label}
        </span>
      ))}
      {limit && flags.length > limit && <span className="text-[11px] text-mute">+{toFa(flags.length - limit)}</span>}
    </span>
  )
}

export function AiBadge({ row }: { row: Row }) {
  if (row.ocrReading == null) return <span className="whitespace-nowrap rounded-md bg-paper px-1.5 py-0.5 text-[11px] text-mute">ورود دستی</span>
  return row.aiConfirmed ? (
    <span className="whitespace-nowrap rounded-md bg-[#e8f5f1] px-1.5 py-0.5 text-[11px] font-semibold text-success">تأیید هوش مصنوعی</span>
  ) : (
    <span className="whitespace-nowrap rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-[#6B4A06]">ناهمخوان با هوش مصنوعی</span>
  )
}

const Digits = ({ value }: { value: string | null }) => (
  <span className="num tracking-[0.12em]" dir="ltr">
    {value ? toFa(value) : '—'}
  </span>
)

/** A verified reading's whole photo (the meter and around it), with what was read. */
export function PhotoViewer({ row, onClose, onPrev, onNext }: { row: Row; onClose: () => void; onPrev?: () => void; onNext?: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowLeft') onNext?.()
      if (e.key === 'ArrowRight') onPrev?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, onPrev, onNext])
  const at = row.capturedAt ?? row.submittedAt
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={`عکس کنتور اشتراک ${row.subscriptionId}`} className="anim-rise grid w-full max-w-[980px] overflow-hidden rounded-[16px] bg-white shadow-xl md:grid-cols-[1fr_300px]">
        <div className="relative bg-ink-950">
          <MeterPhoto submission={row} size={720} className="h-[52vh] w-full md:h-[72vh]" alt={`عکس کنتور اشتراک ${row.subscriptionId}`} />
          {onPrev && (
            <button type="button" onClick={onPrev} aria-label="قبلی" className="absolute right-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink hover:bg-white">
              ›
            </button>
          )}
          {onNext && (
            <button type="button" onClick={onNext} aria-label="بعدی" className="absolute left-3 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-ink hover:bg-white">
              ‹
            </button>
          )}
        </div>
        <div className="grid content-start gap-3 p-4 text-[13px]">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-[12px] text-mute">اشتراک</p>
              <p className="num text-[18px] font-bold text-ink">{toFa(row.subscriptionId)}</p>
              <p className="text-[12px] text-mute">
                {row.district} · {row.type} · {row.periodLabel}
              </p>
            </div>
            <button type="button" onClick={onClose} aria-label="بستن" className="grid h-8 w-8 place-items-center rounded-lg text-mute hover:bg-paper hover:text-ink">
              <XIcon size={18} />
            </button>
          </div>
          <dl className="grid grid-cols-2 gap-2 rounded-[12px] bg-paper p-3">
            <div>
              <dt className="text-[11.5px] text-mute">قبلی</dt>
              <dd className="text-ink">
                <Digits value={row.previousReading} />
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-mute">تأییدشده</dt>
              <dd className="font-bold text-ink">
                <Digits value={row.reading} />
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-mute">اعلام مشترک</dt>
              <dd className="text-ink">
                <Digits value={row.submittedReading} />
              </dd>
            </div>
            <div>
              <dt className="text-[11.5px] text-mute">خوانش هوش مصنوعی</dt>
              <dd className="text-ink">
                <Digits value={row.ocrReading} />
              </dd>
            </div>
            <div className="col-span-2">
              <dt className="text-[11.5px] text-mute">مصرف</dt>
              <dd className="num font-semibold text-ink">{row.consumption == null ? 'کنتور جدید (بدون مقایسه)' : m3(row.consumption)}</dd>
            </div>
          </dl>
          <div className="flex flex-wrap gap-1.5">
            <AiBadge row={row} />
            {row.meterVerified && <span className="rounded-md bg-navy-50 px-1.5 py-0.5 text-[11px] font-semibold text-navy">QR کنتور تطبیق داشت</span>}
            <FlagChips flags={row.flags} />
          </div>
          <p className="text-[12px] text-mute">
            عکس: {formatDate(at)} · {formatTime(at)}
            {row.reviewedAt && (
              <>
                <br />
                تأیید: {formatDate(row.reviewedAt)} · {formatTime(row.reviewedAt)}
              </>
            )}
          </p>
          {row.photoUrl && (
            <a href={row.photoUrl} target="_blank" rel="noreferrer" download className="text-[12.5px] font-semibold text-brand">
              دریافت عکس اصلی
            </a>
          )}
        </div>
      </div>
    </div>
  )
}
