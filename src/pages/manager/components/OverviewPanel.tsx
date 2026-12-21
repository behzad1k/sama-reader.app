/** «نمای کلی»: headline figures, monthly trends, the cost goal, adoption and what the program has changed. */
import { useMemo, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { cn, formatNumber, toFa } from '@/lib/fa'
import { Card, CHART, ColumnChart, InlineBar, StatTile } from '@/pages/admin/components/charts'
import { adoption, isSuspicious, m3, matches, monthStat, pct, type Row, SEGMENT_ORDER, SEGMENTS } from '../lib/managerStats'
import { exportSubscribers } from '../lib/managerExport'
import { FilterBar, FlagChips, type PanelProps } from './shared'

/** The client's goal: reading costs down about 50% within two years. */
const COST_GOAL = 0.5

export function OverviewPanel(props: PanelProps) {
  const { data, rows: allRows, months, month, filter, onToast } = props
  const navigate = useNavigate()
  const rows = useMemo(() => allRows.filter((r) => matches(filter, r)), [allRows, filter])
  const subscribers = useMemo(() => data.subscribers.filter((s) => matches(filter, s)), [data.subscribers, filter])
  const stats = useMemo(() => months.slice(-12).map((m) => monthStat(m, rows, data, subscribers, filter)), [months, rows, data, subscribers, filter])
  const now = stats.find((s) => s.key === month.key) ?? monthStat(month, rows, data, subscribers, filter)
  const path = useMemo(() => adoption(month, rows, subscribers), [month, rows, subscribers])
  const inMonth = rows.filter((r) => r.month === month.key && !r.final)
  const top = [...inMonth].filter((r) => r.monthly != null).sort((a, b) => (b.monthly ?? 0) - (a.monthly ?? 0)).slice(0, 6)
  const suspicious = inMonth.filter(isSuspicious).slice(0, 6)
  const costsSet = data.settings.fieldReadingCost != null
  const reduction = now.costReduction ?? now.coverage
  const funnelReady = !filter.district && !filter.type

  // Since the start: what reading through the app has replaced.
  const all = rows.filter((r) => !r.final)
  const withOcr = all.filter((r) => r.ocrReading != null)
  const totalSaved = costsSet ? stats.reduce((a, s) => a + (s.saved ?? 0), 0) : null

  return (
    <section>
      <FilterBar {...props} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile label="کنتورخوانی تأییدشده" value={formatNumber(now.subscribers)} sub={`پوشش ${pct(now.coverage)} از ${formatNumber(subscribers.length)} مشترک`} tone="success" />
        <StatTile label="مصرف کل ماه" value={m3(now.total)} sub={`میانگین ${m3(now.average)} برای هر اشتراک`} />
        <StatTile label="تأیید با هوش مصنوعی" value={now.readings ? pct(now.aiConfirmed / now.readings) : '—'} sub="عدد مشترک = خوانش عکس" />
        <StatTile label="مشترکین پرمصرف" value={formatNumber(now.high)} sub={`بیش از ${toFa(data.settings.highUsageM3)} م³ در ماه`} tone="danger" />
        <StatTile label="مشکوک به کنتورخوانی اشتباه" value={formatNumber(now.suspicious)} sub={`${toFa(now.blocked)} عدد ناممکن جلوگیری شد`} tone="warn" />
        <StatTile label={costsSet ? 'کاهش هزینه کنتورخوانی' : 'کنتورخوانی بدون مأمور'} value={pct(reduction)} sub={`هدف: ${pct(COST_GOAL)} در دو سال`} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="روند مصرف ماهانه" note="جمع مصرف کنتورخوانی‌های تأییدشده در هر ماه (مترمکعب)">
          <ColumnChart data={stats.map((s) => ({ key: s.key, label: s.label, value: s.total, tip: `${m3(s.total)} · ${formatNumber(s.withUsage)} اشتراک` }))} />
        </Card>
        <Card title="کنتورخوانی‌های موفق در هر ماه" note="اشتراک‌هایی که کنتورخوانی‌شان تأیید شد">
          <ColumnChart
            color={CHART.secondary}
            data={stats.map((s) => ({ key: s.key, label: s.label, value: s.subscribers, tip: `${formatNumber(s.subscribers)} اشتراک · پوشش ${pct(s.coverage)}` }))}
          />
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card
          title={costsSet ? 'پیشرفت به سوی کاهش ۵۰٪ هزینه' : 'سهم کنتورخوانی بدون مأمور'}
          note={
            costsSet
              ? 'کاهش برآوردی هزینه نسبت به کنتورخوانی همه مشترکین با مأمور'
              : 'درصد مشترکینی که کنتورشان را خودشان خواندند. برای برآورد هزینه، هزینه‌ها را در «دوره‌ها و هزینه‌ها» وارد کنید.'
          }
          action={
            !costsSet && (
              <button type="button" onClick={() => navigate('/manager/cycles')} className="whitespace-nowrap text-[12px] font-semibold text-brand">
                ثبت هزینه‌ها
              </button>
            )
          }
        >
          <ColumnChart
            max={100}
            unit="٪"
            reference={{ value: COST_GOAL * 100, label: `هدف ${pct(COST_GOAL)}` }}
            data={stats.map((s) => {
              const v = Math.round((s.costReduction ?? s.coverage) * 100)
              return { key: s.key, label: s.label, value: v, tip: `${toFa(v)}٪${s.saved != null ? ` · ${formatNumber(s.saved)} ریال صرفه‌جویی` : ''}` }
            })}
          />
        </Card>
        <Card title="مسیر مشارکت مشترکین" note={`${month.label}: از ارسال پیامک تا کنتورخوانی تأییدشده`}>
          {funnelReady ? (
            <Funnel
              steps={[
                ['مشترکین تعریف‌شده', subscribers.length],
                ['لینک ساخته‌شده', now.linksIssued],
                ['پیامک فرستاده‌شده', now.linksSent],
                ['لینک باز شده', now.linksOpened],
                ['کنتورخوانی ثبت‌شده', now.submitted],
                ['تأییدشده', now.approved],
              ]}
            />
          ) : (
            <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">این شمارش‌ها برای کل مشترکین است؛ فیلتر ناحیه یا نوع را بردارید.</p>
          )}
          {now.submitted > 0 && (
            <p className="mt-3 text-[12px] text-mute">
              نرخ موفقیت (تأییدشده از ثبت‌شده): <span className="num font-semibold text-ink">{pct(now.approved / now.submitted)}</span>
              {now.rejected > 0 && <> · {toFa(now.rejected)} مورد رد شد</>}
            </p>
          )}
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Card title="مسیر هوشمندسازی مشترکینی که از برنامه استفاده نمی‌کنند" note={`${formatNumber(subscribers.length - path.done)} اشتراک در ${month.label} کنتورخوانی تأییدشده ندارند؛ به ترتیب گام بعدی:`}>
          <ol className="grid gap-2">
            {SEGMENT_ORDER.map((seg, i) => {
              const list = path.segments[seg]
              return (
                <li key={seg} className="flex items-center gap-3 rounded-[12px] border border-line p-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-navy-50 text-[12px] font-bold text-navy">{toFa(i + 1)}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13px] font-semibold text-ink">
                      {SEGMENTS[seg].label} <span className="num ms-1 text-mute">({formatNumber(list.length)})</span>
                    </p>
                    <p className="text-[12px] leading-5 text-mute">{SEGMENTS[seg].action}</p>
                  </div>
                  <button
                    type="button"
                    disabled={!list.length}
                    onClick={() => {
                      const ok = exportSubscribers(list, SEGMENTS[seg].label, `yooz-${seg}-${month.key}.xlsx`)
                      onToast(ok ? `فهرست ${toFa(list.length)} اشتراک آماده شد` : 'ذخیره فایل ممکن نشد')
                    }}
                    className="h-8 shrink-0 rounded-lg border border-line px-2.5 text-[12px] text-ink hover:bg-paper disabled:opacity-40"
                  >
                    فهرست اکسل
                  </button>
                </li>
              )
            })}
          </ol>
        </Card>

        <Card title="دستاوردهای برنامه تا امروز">
          <ul className="grid gap-3 text-[12.5px] leading-6">
            <Benefit title="حذف مراجعه و درگیری با مأمور" value={`${formatNumber(all.length)} کنتورخوانی`}>
              بدون ورود مأمور به ملک؛ مشترک خودش در زمان دلخواه عکس می‌گیرد.
            </Benefit>
            <Benefit title="حذف خطای ثبت مأمور" value={withOcr.length ? pct(withOcr.filter((r) => r.aiConfirmed).length / withOcr.length) : '—'}>
              عدد اعلام‌شده مشترک با خوانش هوش مصنوعی از عکس یکی بود؛ بقیه را کارشناس با عکس بررسی کرد.
            </Benefit>
            <Benefit title="سند تصویری هر کنتورخوانی" value={all.length ? pct(all.filter((r) => r.photoUrl || r.photoReading).length / all.length) : '—'}>
              عکس کامل کنتور و اطراف آن، با تطبیق QR کنتور مشترک ({all.length ? pct(all.filter((r) => r.meterVerified).length / all.length) : '—'}).
            </Benefit>
            <Benefit title="حفظ حریم خصوصی" value="بدون نشانی و تلفن">
              این داشبورد نشانی و شماره تماس مشترکین را نشان نمی‌دهد و لینک هر مشترک شماره اشتراکش را آشکار نمی‌کند.
            </Benefit>
            {totalSaved != null && (
              <Benefit title="صرفه‌جویی برآوردی" value={`${formatNumber(totalSaved)} ریال`}>
                در {toFa(stats.length)} ماه اخیر، نسبت به کنتورخوانی با مأمور.
              </Benefit>
            )}
          </ul>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card
          title="پرمصرف‌ترین مشترکین"
          note={`${month.label} · مصرف معادل ماهانه`}
          action={
            <button type="button" onClick={() => navigate('/manager/consumption')} className="whitespace-nowrap text-[12px] font-semibold text-brand">
              همه
            </button>
          }
        >
          <ShortList rows={top} highUsage={data.settings.highUsageM3} />
        </Card>
        <Card
          title="مشکوک به کنتورخوانی اشتباه"
          note="ناهمخوانی با هوش مصنوعی، اصلاح کارشناس یا عدد ناممکن پیش از ثبت"
          action={
            <button type="button" onClick={() => navigate('/manager/consumption')} className="whitespace-nowrap text-[12px] font-semibold text-brand">
              همه
            </button>
          }
        >
          {suspicious.length ? <ShortList rows={suspicious} highUsage={data.settings.highUsageM3} flags /> : <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">موردی در این ماه نیست.</p>}
        </Card>
      </div>
    </section>
  )
}

function Funnel({ steps }: { steps: [string, number][] }) {
  const max = Math.max(1, ...steps.map((s) => s[1]))
  return (
    <ul className="grid gap-2.5">
      {steps.map(([label, value], i) => (
        <li key={label} className="grid grid-cols-[140px_1fr_auto] items-center gap-3 text-[12.5px]">
          <span className="text-ink">{label}</span>
          <InlineBar value={value} max={max} color={i === steps.length - 1 ? CHART.approved : CHART.secondary} />
          <span className="num w-[72px] text-end text-mute">
            {formatNumber(value)}
            {i > 0 && steps[0][1] > 0 && <span className="ms-1 text-[11px]">({pct(value / steps[0][1])})</span>}
          </span>
        </li>
      ))}
    </ul>
  )
}

function Benefit({ title, value, children }: { title: string; value: string; children: ReactNode }) {
  return (
    <li className="flex items-start justify-between gap-3 border-b border-line pb-3 last:border-0 last:pb-0">
      <div>
        <p className="font-semibold text-ink">{title}</p>
        <p className="text-mute">{children}</p>
      </div>
      <span className="num shrink-0 whitespace-nowrap rounded-lg bg-paper px-2 py-1 text-[12.5px] font-bold text-ink">{value}</span>
    </li>
  )
}

function ShortList({ rows, highUsage, flags }: { rows: Row[]; highUsage: number; flags?: boolean }) {
  if (!rows.length) return <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">داده‌ای نیست.</p>
  return (
    <table className="w-full text-[12.5px]">
      <tbody>
        {rows.map((r) => (
          <tr key={r.id} className="border-b border-line last:border-0">
            <td className="num py-2 font-semibold text-ink">{toFa(r.subscriptionId)}</td>
            <td className="py-2 text-mute">
              {r.district} · {r.type}
            </td>
            <td className="py-2">{flags ? <FlagChips flags={r.flags} limit={2} /> : null}</td>
            <td className={cn('num whitespace-nowrap py-2 text-end font-semibold', (r.monthly ?? 0) >= highUsage ? 'text-danger' : 'text-ink')}>
              {r.monthly == null ? '—' : m3(r.monthly)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
