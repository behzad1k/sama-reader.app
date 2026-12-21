/** «تصاویر کنتورها»: every verified reading's whole photo (the meter and around it), and a ZIP of them. */
import { useMemo, useState } from 'react'
import { monthAt } from '@/data/periods'
import { cn, formatDate, formatNumber, toFa } from '@/lib/fa'
import { MeterPhoto } from '@/pages/admin/components/MeterPhoto'
import { matches } from '../lib/managerStats'
import { downloadPhotosZip } from '../lib/managerExport'
import { AiBadge, FilterBar, FlagChips, PhotoViewer, type PanelProps } from './shared'

const PAGE = 48
/** Photos per ZIP: enough for a district, small enough for a browser. */
const ZIP_LIMIT = 400

export function PhotosPanel(props: PanelProps) {
  const { rows: allRows, month, filter, onToast } = props
  const [onlyFlagged, setOnlyFlagged] = useState(false)
  const [shown, setShown] = useState(PAGE)
  const [open, setOpen] = useState<number | null>(null)
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)

  const rows = useMemo(
    () =>
      allRows.filter(
        // A final reading has no period month: it belongs to the month it was sent in.
        (r) => (r.month ?? monthAt(r.submittedAt).key) === month.key && matches(filter, r) && (!onlyFlagged || r.flags.length > 0),
      ),
    [allRows, month.key, filter, onlyFlagged],
  )

  const zip = async () => {
    const list = rows.slice(0, ZIP_LIMIT)
    setProgress({ done: 0, total: list.length })
    try {
      const n = await downloadPhotosZip(list, `yooz-photos-${month.key}.zip`, (done, total) => setProgress({ done, total }))
      onToast(n ? `فایل ZIP با ${toFa(n)} عکس آماده شد` : 'عکسی برای دریافت پیدا نشد')
    } finally {
      setProgress(null)
    }
  }

  return (
    <section>
      <FilterBar
        {...props}
        extra={
          <>
            <label className="flex items-center gap-2 text-[12.5px] text-ink">
              <input type="checkbox" checked={onlyFlagged} onChange={(e) => setOnlyFlagged(e.target.checked)} className="h-4 w-4 accent-[var(--color-brand)]" />
              فقط موارد دارای هشدار
            </label>
            <button type="button" disabled={!rows.length || !!progress} onClick={() => void zip()} className="h-9 rounded-[9px] bg-brand px-3 text-[12.5px] font-semibold text-white hover:bg-brand-700 disabled:opacity-50">
              {progress ? `در حال آماده‌سازی ${toFa(progress.done)} از ${toFa(progress.total)}…` : `دریافت ZIP عکس‌ها (${formatNumber(Math.min(rows.length, ZIP_LIMIT))})`}
            </button>
          </>
        }
      />
      <p className="mb-3 text-[12.5px] text-mute">
        {formatNumber(rows.length)} عکس تأییدشده در {month.label}. هر عکس کل کادر دوربین است: صفحه کنتور و اطراف آن، همراه با QR همان کنتور.
        {rows.length > ZIP_LIMIT && <> فایل ZIP {toFa(ZIP_LIMIT)} عکس اول را دارد؛ برای بقیه ناحیه یا نوع را جدا کنید.</>}
      </p>

      {rows.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6">
          {rows.slice(0, shown).map((r, i) => (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(i)} className="group block w-full overflow-hidden rounded-[12px] border border-line bg-white text-start hover:border-[#D4D0CC]">
                <MeterPhoto submission={r} size={240} loading="lazy" className="aspect-[4/3] w-full" alt={`عکس کنتور اشتراک ${r.subscriptionId}`} />
                <span className="block p-2.5">
                  <span className="flex items-center justify-between gap-2">
                    <span className="num text-[13px] font-semibold text-ink">{toFa(r.subscriptionId)}</span>
                    <span className="num text-[12.5px] tracking-[0.1em] text-ink" dir="ltr">
                      {toFa(r.reading)}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[11px] text-mute">
                    {r.district} · {formatDate(r.capturedAt ?? r.submittedAt)}
                  </span>
                  <span className={cn('mt-1.5 flex flex-wrap gap-1')}>
                    <AiBadge row={r} />
                    <FlagChips flags={r.flags.filter((f) => f !== 'aiMismatch')} limit={1} />
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] text-mute">عکسی با این فیلترها نیست.</p>
      )}
      {rows.length > shown && (
        <div className="mt-4 text-center">
          <button type="button" onClick={() => setShown((n) => n + PAGE)} className="h-10 rounded-[10px] border border-line bg-white px-5 text-[13px] text-ink hover:bg-paper">
            نمایش بیشتر ({formatNumber(rows.length - shown)})
          </button>
        </div>
      )}

      {open !== null && rows[open] && (
        <PhotoViewer
          row={rows[open]}
          onClose={() => setOpen(null)}
          onPrev={open > 0 ? () => setOpen(open - 1) : undefined}
          onNext={open < rows.length - 1 ? () => setOpen(open + 1) : undefined}
        />
      )}
    </section>
  )
}

