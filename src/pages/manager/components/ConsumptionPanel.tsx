/** «مصرف و هشدارها»: one subscriber's consumption over the months, alerts, high consumers, and reports. */
import { useMemo, useState } from 'react'
import { cn, formatNumber, toEn, toFa } from '@/lib/fa'
import { Card, CHART, ColumnChart, InlineBar } from '@/pages/admin/components/charts'
import { inputClass } from '@/pages/admin/components/ui'
import { type Flag, FLAG_ORDER, FLAGS, groupBy, m3, matches, type Row, timelineOf } from '../lib/managerStats'
import { exportConsumptionByMonth, exportVerified } from '../lib/managerExport'
import { AiBadge, FilterBar, FlagChips, PhotoViewer, type PanelProps } from './shared'

export function ConsumptionPanel(props: PanelProps) {
  const { data, rows: allRows, months, month, filter, onToast } = props
  const rows = useMemo(() => allRows.filter((r) => matches(filter, r)), [allRows, filter])
  const inMonth = useMemo(() => rows.filter((r) => r.month === month.key), [rows, month.key])
  const [lookup, setLookup] = useState('')
  const [flagFilter, setFlagFilter] = useState<Flag | null>(null)
  const [viewing, setViewing] = useState<{ list: Row[]; index: number } | null>(null)

  const flagged = inMonth.filter((r) => r.flags.length && (!flagFilter || r.flags.includes(flagFilter))).sort((a, b) => b.flags.length - a.flags.length || (b.monthly ?? 0) - (a.monthly ?? 0))
  const counts = Object.fromEntries(FLAG_ORDER.map((f) => [f, inMonth.filter((r) => r.flags.includes(f)).length])) as Record<Flag, number>
  const top = [...inMonth].filter((r) => r.monthly != null && !r.final).sort((a, b) => (b.monthly ?? 0) - (a.monthly ?? 0)).slice(0, 20)
  const high = data.settings.highUsageM3
  const byType = groupBy(inMonth.filter((r) => !r.final), 'type', high)
  const byDistrict = groupBy(inMonth.filter((r) => !r.final), 'district', high)

  const id = toEn(lookup).replace(/\D/g, '')
  const subscriber = id.length === 8 ? data.subscribers.find((s) => s.id === id) : undefined
  const timeline = id.length === 8 ? timelineOf(allRows, id) : []

  const save = (ok: boolean, n: number) => onToast(ok ? `فایل اکسل با ${toFa(n)} ردیف آماده شد` : 'ذخیره فایل ممکن نشد')

  return (
    <section>
      <FilterBar
        {...props}
        extra={
          <>
            <button type="button" onClick={() => save(exportVerified(inMonth, `yooz-verified-${month.key}.xlsx`), inMonth.length)} className="h-9 rounded-[9px] border border-line bg-white px-3 text-[12.5px] font-medium text-ink hover:bg-paper">
              اکسل کنتورخوانی‌های {month.label}
            </button>
            <button type="button" onClick={() => save(exportConsumptionByMonth(rows, months, 'yooz-consumption-trend.xlsx'), new Set(rows.map((r) => r.subscriptionId)).size)} className="h-9 rounded-[9px] bg-brand px-3 text-[12.5px] font-semibold text-white hover:bg-brand-700">
              اکسل روند مصرف همه ماه‌ها
            </button>
          </>
        }
      />

      <Card title="مصرف یک مشترک در ماه‌های مختلف" note="شماره اشتراک را وارد کنید؛ همه کنتورخوانی‌های تأییدشده او با عکس نمایش داده می‌شود.">
        <input dir="ltr" inputMode="numeric" value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="شماره اشتراک ۸ رقمی" maxLength={8} className={cn(inputClass, 'num max-w-[260px] tracking-[0.12em]')} />
        {id.length === 8 && !subscriber && !timeline.length && <p className="mt-3 text-[12.5px] text-mute">مشترکی با این شماره پیدا نشد.</p>}
        {(subscriber || timeline.length > 0) && (
          <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_1.2fr]">
            <div>
              <p className="text-[12.5px] text-mute">
                {subscriber ? `${subscriber.district} · ${subscriber.type} · کنتور ${toFa(subscriber.meterDigits)} رقمی` : ''}
              </p>
              <div className="mt-2">
                <ColumnChart
                  color={CHART.secondary}
                  unit=" م³"
                  data={timeline.filter((r) => r.consumption != null).map((r) => ({ key: r.id, label: r.final ? 'پایانی' : (r.monthLabel ?? r.periodLabel), value: r.consumption ?? 0, tip: `${r.periodLabel}: ${m3(r.consumption ?? 0)}` }))}
                />
              </div>
              {subscriber && subscriber.history.length > 0 && (
                <p className="mt-2 text-[12px] text-mute">
                  سوابق ثبت‌شده در سامانه (مترمکعب، قدیمی به جدید): <span className="num text-ink">{toFa(subscriber.history.join('، '))}</span>
                </p>
              )}
            </div>
            <ReadingsTable rows={[...timeline].reverse()} onOpen={(list, index) => setViewing({ list, index })} showSubscriber={false} />
          </div>
        )}
      </Card>

      <Card className="mt-4" title={`هشدارهای ${month.label}`} note="هر کنتورخوانی تأییدشده‌ای که ممکن است اشتباه باشد یا مصرفش غیرعادی است. روی ردیف بزنید تا عکس را ببینید.">
        <div className="mb-3 flex flex-wrap gap-1.5">
          <Chip on={!flagFilter} onClick={() => setFlagFilter(null)} label={`همه (${toFa(inMonth.filter((r) => r.flags.length).length)})`} />
          {FLAG_ORDER.filter((f) => counts[f] > 0).map((f) => (
            <Chip key={f} on={flagFilter === f} onClick={() => setFlagFilter(flagFilter === f ? null : f)} label={`${FLAGS[f].label} (${toFa(counts[f])})`} title={FLAGS[f].hint} tone={FLAGS[f].group} />
          ))}
        </div>
        {flagged.length ? <ReadingsTable rows={flagged.slice(0, 200)} onOpen={(list, index) => setViewing({ list, index })} /> : <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">هشداری در این ماه نیست.</p>}
      </Card>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <Card title="پرمصرف‌ترین مشترکین" note={`مصرف معادل ماهانه · سقف پرمصرفی ${toFa(high)} م³`}>
          <table className="w-full text-[12.5px]">
            <tbody>
              {top.map((r, i) => (
                <tr key={r.id} onClick={() => setViewing({ list: top, index: i })} className="cursor-pointer border-b border-line last:border-0 hover:bg-paper/60">
                  <td className="num w-6 py-2 text-mute">{toFa(i + 1)}</td>
                  <td className="num py-2 font-semibold text-ink">{toFa(r.subscriptionId)}</td>
                  <td className="py-2 text-mute">
                    {r.district} · {r.type}
                  </td>
                  <td className="w-[30%] py-2">
                    <InlineBar value={r.monthly ?? 0} max={top[0]?.monthly ?? 1} color={(r.monthly ?? 0) >= high ? CHART.rejected : CHART.primary} />
                  </td>
                  <td className={cn('num whitespace-nowrap py-2 text-end font-semibold', (r.monthly ?? 0) >= high ? 'text-danger' : 'text-ink')}>{m3(r.monthly ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!top.length && <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">داده‌ای نیست.</p>}
        </Card>
        <div className="grid content-start gap-4">
          <GroupCard title="به تفکیک نوع اشتراک" groups={byType} />
          <GroupCard title="به تفکیک ناحیه" groups={byDistrict} />
        </div>
      </div>

      {viewing && (
        <PhotoViewer
          row={viewing.list[viewing.index]}
          onClose={() => setViewing(null)}
          onPrev={viewing.index > 0 ? () => setViewing({ ...viewing, index: viewing.index - 1 }) : undefined}
          onNext={viewing.index < viewing.list.length - 1 ? () => setViewing({ ...viewing, index: viewing.index + 1 }) : undefined}
        />
      )}
    </section>
  )
}

function Chip({ on, onClick, label, title, tone }: { on: boolean; onClick: () => void; label: string; title?: string; tone?: 'wrong' | 'usage' }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      title={title}
      onClick={onClick}
      className={cn(
        'h-8 rounded-full border px-3 text-[12px] font-medium',
        on ? 'border-brand bg-brand-50 text-[#A9460F]' : 'border-line bg-white text-mute hover:text-ink',
        !on && tone === 'usage' && 'text-danger/80',
      )}
    >
      {label}
    </button>
  )
}

function ReadingsTable({ rows, onOpen, showSubscriber = true }: { rows: Row[]; onOpen: (list: Row[], index: number) => void; showSubscriber?: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-[11.5px] text-mute">
            {showSubscriber && <th className="py-2 text-start font-medium">اشتراک</th>}
            <th className="py-2 text-start font-medium">دوره</th>
            <th className="py-2 text-end font-medium">قبلی</th>
            <th className="py-2 text-end font-medium">تأییدشده</th>
            <th className="py-2 text-end font-medium">مصرف</th>
            <th className="py-2 ps-3 text-start font-medium">هوش مصنوعی / هشدار</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={r.id} onClick={() => onOpen(rows, i)} className="cursor-pointer border-b border-line last:border-0 hover:bg-paper/60">
              {showSubscriber && (
                <td className="py-2">
                  <span className="num font-semibold text-ink">{toFa(r.subscriptionId)}</span>
                  <span className="block text-[11px] text-mute">
                    {r.district} · {r.type}
                  </span>
                </td>
              )}
              <td className="py-2 text-ink">{r.periodLabel}</td>
              <td className="num py-2 text-end tracking-[0.1em] text-mute" dir="ltr">
                {r.previousReading ? toFa(r.previousReading) : '—'}
              </td>
              <td className="num py-2 text-end font-semibold tracking-[0.1em] text-ink" dir="ltr">
                {toFa(r.reading)}
              </td>
              <td className="num whitespace-nowrap py-2 text-end text-ink">{r.consumption == null ? 'جدید' : m3(r.consumption)}</td>
              <td className="py-2 ps-3">
                <span className="flex flex-wrap gap-1">
                  <AiBadge row={r} />
                  <FlagChips flags={r.flags.filter((f) => f !== 'aiMismatch')} limit={3} />
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function GroupCard({ title, groups }: { title: string; groups: ReturnType<typeof groupBy> }) {
  const max = Math.max(1, ...groups.map((g) => g.total))
  return (
    <Card title={title}>
      {groups.length ? (
        <table className="w-full text-[12.5px]">
          <thead>
            <tr className="text-[11.5px] text-mute">
              <th className="pb-1.5 text-start font-medium" />
              <th className="pb-1.5 text-end font-medium">اشتراک</th>
              <th className="w-[34%] pb-1.5" />
              <th className="pb-1.5 text-end font-medium">جمع</th>
              <th className="pb-1.5 text-end font-medium">میانگین</th>
              <th className="pb-1.5 text-end font-medium">پرمصرف</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key} className="border-t border-line">
                <td className="py-1.5 text-ink">{g.key}</td>
                <td className="num py-1.5 text-end text-mute">{formatNumber(g.readings)}</td>
                <td className="px-2 py-1.5">
                  <InlineBar value={g.total} max={max} />
                </td>
                <td className="num whitespace-nowrap py-1.5 text-end text-ink">{m3(g.total)}</td>
                <td className="num whitespace-nowrap py-1.5 text-end text-mute">{m3(g.average)}</td>
                <td className={cn('num py-1.5 text-end', g.high ? 'font-semibold text-danger' : 'text-mute')}>{formatNumber(g.high)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">داده‌ای نیست.</p>
      )}
    </Card>
  )
}
