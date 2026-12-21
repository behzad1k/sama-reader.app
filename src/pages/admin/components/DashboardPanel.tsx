import { useMemo, useState } from 'react'
import type { AppSettings, Submission, Subscriber } from '@/data/types'
import { cn, formatNumber, toFa } from '@/lib/fa'
import { exportReadings } from '../lib/exportReadings'
import { ANOMALIES, ANOMALY_ORDER, buildDashboard, periodsOf, type Anomaly, type GroupStat, type UsageRow } from '../lib/analytics'
import { STATUS_LABELS } from '../lib/readings'
import { StatusBadge } from './Badges'
import { Card, CHART, ColumnChart, InlineBar, SegmentedBar, StatTile } from './charts'

const dayLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { month: 'short', day: 'numeric' })
const percent = (x: number) => `${formatNumber(Math.round(x * 100))}٪`
const m3 = (x: number) => `${formatNumber(Math.round(x * 10) / 10)} m³`

type Props = {
  /** One row per subscription and period (mergeBySubscription). */
  records: Submission[]
  /** null while loading, or when the role can't list subscribers. */
  subscribers: Subscriber[] | null
  settings: AppSettings
  /** Opens a reading in the review drawer. */
  onOpen: (id: string) => void
  onToast: (message: string) => void
}

/**
 * Management dashboard: coverage of the period, review progress, consumption
 * (total, distribution, by district and type), high and unusual consumers,
 * subscribers who haven't sent a reading, and how readings were entered.
 */
export function DashboardPanel({ records, subscribers, settings, onOpen, onToast }: Props) {
  const periods = useMemo(() => periodsOf(records), [records])
  const [period, setPeriod] = useState<string | null>(null)
  const periodCode = period ?? periods[0]?.code ?? ''
  const [district, setDistrict] = useState('')
  const [anomalyFilter, setAnomalyFilter] = useState<Anomaly | null>(null)
  const [showAll, setShowAll] = useState(false)

  const districts = useMemo(() => {
    const all = new Set<string>()
    for (const s of records) if (s.district && s.district !== '—') all.add(s.district)
    for (const s of subscribers ?? []) if (s.district && s.district !== '—') all.add(s.district)
    return [...all].sort((a, b) => a.localeCompare(b, 'fa'))
  }, [records, subscribers])

  const d = useMemo(
    () =>
      buildDashboard(
        district ? records.filter((s) => s.district === district) : records,
        subscribers && district ? subscribers.filter((s) => s.district === district) : subscribers,
        settings,
        periodCode,
      ),
    [records, subscribers, settings, periodCode, district],
  )

  const anomalyRows = anomalyFilter ? d.anomalous.filter((r) => r.anomalies.includes(anomalyFilter)) : d.anomalous
  const shownAnomalies = showAll ? anomalyRows : anomalyRows.slice(0, 12)
  const label = periods.find((p) => p.code === periodCode)?.label ?? periodCode

  const exportRows = (rows: UsageRow[], name: string) => {
    if (!rows.length) return onToast('موردی برای خروجی وجود ندارد.')
    const ok = exportReadings(rows.map((r) => r.s), `yooz-${name}-${periodCode}.xlsx`)
    onToast(ok ? `فایل اکسل با ${toFa(rows.length)} ردیف آماده شد` : 'ذخیره فایل در این محیط ممکن نشد')
  }

  if (!records.length && !subscribers?.length) {
    return <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] text-mute">هنوز کنتورخوانی‌ای ثبت نشده است.</p>
  }

  const daily = d.daily.map((x) => ({ key: x.day, label: dayLabel.format(x.date), value: x.count, tip: `${formatNumber(x.count)} کنتورخوانی` }))

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold text-ink">داشبورد مدیریتی</h1>
          <p className="mt-0.5 text-[12.5px] text-mute">
            دوره {label}
            {district && ` · ${district}`} · مصرف بر اساس کنتورخوانی‌های تأییدشده و در انتظار بررسی
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {periods.length > 1 && (
            <select value={periodCode} onChange={(e) => setPeriod(e.target.value)} aria-label="دوره" className="h-10 rounded-[10px] border border-line bg-white px-2.5 text-[13px] text-ink outline-none focus:border-brand">
              {periods.map((p) => (
                <option key={p.code} value={p.code}>
                  {p.label}
                </option>
              ))}
            </select>
          )}
          <select value={district} onChange={(e) => setDistrict(e.target.value)} aria-label="ناحیه" className="h-10 rounded-[10px] border border-line bg-white px-2.5 text-[13px] text-ink outline-none focus:border-brand">
            <option value="">همه نواحی</option>
            {districts.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Headline figures */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <StatTile
          label="پوشش کنتورخوانی"
          value={d.coverage === null ? toFa(d.counts.standing) : percent(d.coverage)}
          sub={d.counts.subscribers === null ? 'کنتورخوانی ثبت‌شده' : `${formatNumber(d.counts.standing)} از ${formatNumber(d.counts.subscribers)} مشترک`}
        />
        <StatTile label="در انتظار بررسی" value={formatNumber(d.counts.pending)} sub={`${formatNumber(d.counts.approved)} تأیید · ${formatNumber(d.counts.rejected)} رد`} />
        <StatTile label="مجموع مصرف دوره" value={formatNumber(Math.round(d.usage.total))} sub={`m³ · ${formatNumber(d.usage.known)} مشترک با کنتورخوانی قبلی`} />
        <StatTile label="میانگین مصرف هر مشترک" value={formatNumber(Math.round(d.usage.average * 10) / 10)} sub={`m³ · میانه ${formatNumber(Math.round(d.usage.median * 10) / 10)}`} />
        <StatTile label="مشترکین پرمصرف" value={formatNumber(d.high.length)} tone="danger" sub={`بیش از ${formatNumber(settings.highUsageM3)} m³ در دوره`} />
        <StatTile label="مصرف غیرعادی" value={formatNumber(d.anomalous.length)} tone="warn" sub="نیازمند بررسی (جزئیات پایین)" />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="کنتورخوانی‌های ثبت‌شده در هر روز" note="همه ارسال‌های این دوره، به تفکیک روز" className="lg:col-span-2">
          <ColumnChart data={daily} labelEvery={Math.max(1, Math.ceil(daily.length / 10))} />
        </Card>
        <Card title="پیشرفت بررسی">
          <SegmentedBar
            segments={[
              { key: 'approved', label: STATUS_LABELS.approved, value: d.counts.approved, color: CHART.approved },
              { key: 'pending', label: STATUS_LABELS.pending, value: d.counts.pending, color: CHART.pending },
              { key: 'rejected', label: STATUS_LABELS.rejected, value: d.counts.rejected, color: CHART.rejected },
            ]}
          />
          <div className="mt-5 border-t border-line pt-4">
            <p className="mb-2 text-[12.5px] font-semibold text-ink">روش ثبت عدد</p>
            <SegmentedBar
              segments={[
                { key: 'auto', label: 'خوانش خودکار (OCR)', value: d.entry.auto, color: CHART.secondary },
                { key: 'manual', label: 'ورود دستی مشترک', value: d.entry.manual, color: CHART.primary },
              ]}
            />
            <p className="mt-2 text-[11.5px] leading-5 text-mute">
              {d.entry.averageConfidence !== null && <>میانگین اطمینان OCR {percent(d.entry.averageConfidence)} · </>}
              {formatNumber(d.entry.corrected)} عدد پیشنهادی را مشترک اصلاح کرده
              {d.counts.resubmitted > 0 && <> · {formatNumber(d.counts.resubmitted)} اشتراک بیش از یک بار ارسال کرده</>}
            </p>
          </div>
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="توزیع مصرف دوره (m³)" note="تعداد مشترکین در هر بازه مصرف">
          <ColumnChart data={d.histogram.map((h) => ({ key: h.label, label: toFa(h.label), value: h.count, tip: `${formatNumber(h.count)} مشترک` }))} color={CHART.secondary} />
        </Card>
        <Card title="انواع مصرف غیرعادی" note="روی هر مورد بزنید تا فهرست پایین فیلتر شود">
          <ul className="grid gap-1">
            {ANOMALY_ORDER.map((k) => {
              const on = anomalyFilter === k
              const count = d.anomalyCounts[k]
              return (
                <li key={k}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => setAnomalyFilter(on ? null : k)}
                    className={cn('flex w-full items-center gap-3 rounded-[10px] px-2.5 py-2 text-start transition-colors', on ? 'bg-brand-50' : 'hover:bg-paper')}
                  >
                    <span className={cn('h-2 w-2 shrink-0 rounded-full', ANOMALIES[k].tone === 'danger' ? 'bg-danger' : ANOMALIES[k].tone === 'warn' ? 'bg-amber' : 'bg-brand')} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ink">{ANOMALIES[k].label}</span>
                      <span className="block truncate text-[11.5px] text-mute">{ANOMALIES[k].hint}</span>
                    </span>
                    <span className="num text-[15px] font-bold text-ink">{formatNumber(count)}</span>
                  </button>
                </li>
              )
            })}
          </ul>
        </Card>
      </div>

      <Card
        title={anomalyFilter ? `مشترکین با «${ANOMALIES[anomalyFilter].label}»` : 'مشترکین پرمصرف و مصرف غیرعادی'}
        note="برای بررسی و تأیید یا رد، روی ردیف بزنید."
        action={
          <div className="flex shrink-0 gap-2">
            {anomalyFilter && (
              <button type="button" onClick={() => setAnomalyFilter(null)} className="h-9 px-2 text-[12px] text-brand">
                همه موارد
              </button>
            )}
            <button type="button" onClick={() => exportRows(anomalyRows, 'anomalies')} className="h-9 rounded-[9px] border border-line px-3 text-[12.5px] font-medium text-ink hover:bg-paper">
              خروجی اکسل
            </button>
          </div>
        }
      >
        <UsageTable rows={shownAnomalies} onOpen={onOpen} />
        {anomalyRows.length > shownAnomalies.length && (
          <button type="button" onClick={() => setShowAll(true)} className="mt-2 h-9 w-full rounded-[9px] text-[12.5px] font-medium text-brand hover:bg-paper">
            نمایش همه ({formatNumber(anomalyRows.length)} مورد)
          </button>
        )}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="۱۰ مشترک پرمصرف دوره" note={`نارنجی: بیش از سقف پرمصرفی (${formatNumber(settings.highUsageM3)} m³) · آبی: کمتر از آن`} action={<button type="button" onClick={() => exportRows(d.high, 'high-usage')} className="h-9 shrink-0 rounded-[9px] border border-line px-3 text-[12.5px] font-medium text-ink hover:bg-paper">خروجی پرمصرف‌ها</button>}>
          <TopConsumers rows={[...d.standing].filter((r) => r.usage !== null).sort((a, b) => b.usage! - a.usage!).slice(0, 10)} high={settings.highUsageM3} onOpen={onOpen} />
        </Card>
        <Card title="به تفکیک ناحیه">
          <GroupTable groups={d.byDistrict} />
          <p className="mb-2 mt-5 text-[12.5px] font-semibold text-ink">به تفکیک نوع اشتراک</p>
          <GroupTable groups={d.byType} />
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title="مشترکین بدون کنتورخوانی در این دوره"
          className="lg:col-span-2"
          note={subscribers === null ? 'فهرست مشترکین در دسترس نیست.' : `${formatNumber(d.missing.length)} مشترک هنوز عدد کنتور را ثبت نکرده‌اند (یا کنتورخوانی‌شان رد شده).`}
          action={
            d.missing.length > 0 && (
              <button type="button" onClick={() => downloadMissing(d.missing, periodCode)} className="h-9 shrink-0 rounded-[9px] border border-line px-3 text-[12.5px] font-medium text-ink hover:bg-paper">
                دانلود فهرست (CSV)
              </button>
            )
          }
        >
          {d.missing.length > 0 ? (
            <div className="max-h-[260px] overflow-y-auto">
              <table className="w-full text-[12.5px]">
                <tbody>
                  {d.missing.slice(0, 200).map((s) => (
                    <tr key={s.id} className="border-b border-line last:border-0">
                      <td className="num py-1.5 pe-3 font-semibold text-ink">{toFa(s.id)}</td>
                      <td className="py-1.5 pe-3 text-[#5B5F61]">{s.address || '—'}</td>
                      <td className="whitespace-nowrap py-1.5 pe-3 text-mute">{s.district}</td>
                      <td className="num whitespace-nowrap py-1.5 text-mute" dir="ltr">{s.phone ? toFa(s.phone) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            subscribers !== null && <p className="text-[12.5px] text-success">همه مشترکین کنتورخوانی کرده‌اند.</p>
          )}
        </Card>
        <Card title="کنتورها و موارد رد">
          {subscribers !== null && (
            <>
              <p className="mb-2 text-[12.5px] font-semibold text-ink">نوع کنتور مشترکین</p>
              <SegmentedBar
                segments={[
                  { key: '5', label: 'کنتور ۵ رقمی', value: d.meterSizes.five, color: CHART.secondary },
                  { key: '4', label: 'کنتور ۴ رقمی (۳ رقم قرمز)', value: d.meterSizes.four, color: CHART.primary },
                ]}
              />
            </>
          )}
          <p className="mb-2 mt-5 text-[12.5px] font-semibold text-ink">دلایل رد کنتورخوانی</p>
          {d.rejectReasons.length ? (
            <ul className="grid gap-2 text-[12.5px]">
              {d.rejectReasons.map((r) => (
                <li key={r.reason}>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink">{r.reason}</span>
                    <span className="num text-mute">{formatNumber(r.count)}</span>
                  </div>
                  <InlineBar value={r.count} max={d.rejectReasons[0].count} color={CHART.rejected} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-mute">موردی رد نشده است.</p>
          )}
        </Card>
      </div>
    </div>
  )
}

function UsageTable({ rows, onOpen }: { rows: UsageRow[]; onOpen: (id: string) => void }) {
  if (!rows.length) return <p className="py-6 text-center text-[12.5px] text-mute">موردی پیدا نشد.</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[820px] text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-[11.5px] text-mute">
            <th className="py-2 pe-3 text-start font-medium">اشتراک</th>
            <th className="py-2 pe-3 text-start font-medium">ناحیه / نوع</th>
            <th className="py-2 pe-3 text-end font-medium">مصرف دوره</th>
            <th className="py-2 pe-3 text-end font-medium">میانگین قبلی</th>
            <th className="py-2 pe-3 text-start font-medium">علت</th>
            <th className="py-2 text-start font-medium">وضعیت</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const avg = r.s.history.length ? r.s.history.reduce((a, b) => a + b, 0) / r.s.history.length : null
            return (
              <tr key={r.s.id} onClick={() => onOpen(r.s.id)} className="cursor-pointer border-b border-line last:border-0 hover:bg-paper">
                <td className="py-2 pe-3">
                  <p className="num font-semibold text-ink">{toFa(r.s.subscriptionId)}</p>
                  <p className="max-w-[240px] truncate text-[11.5px] text-mute">{r.s.address || '—'}</p>
                </td>
                <td className="whitespace-nowrap py-2 pe-3 text-[#5B5F61]">
                  {r.s.district} · {r.s.type || '—'}
                </td>
                <td className="num whitespace-nowrap py-2 pe-3 text-end font-semibold text-ink">{r.usage === null ? '—' : m3(r.usage)}</td>
                <td className="num whitespace-nowrap py-2 pe-3 text-end text-mute">{avg === null ? '—' : m3(avg)}</td>
                <td className="py-2 pe-3">
                  <div className="flex flex-wrap gap-1">
                    {r.anomalies.map((a) => (
                      <span
                        key={a}
                        title={ANOMALIES[a].hint}
                        className={cn(
                          'whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
                          ANOMALIES[a].tone === 'danger' && 'bg-danger-50 text-danger',
                          ANOMALIES[a].tone === 'warn' && 'bg-amber-50 text-[#8A5A06]',
                          ANOMALIES[a].tone === 'brand' && 'bg-brand-50 text-[#A9460F]',
                        )}
                      >
                        {ANOMALIES[a].label}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="py-2">
                  <StatusBadge status={r.s.status} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function TopConsumers({ rows, high, onOpen }: { rows: UsageRow[]; high: number; onOpen: (id: string) => void }) {
  if (!rows.length) return <p className="py-6 text-center text-[12.5px] text-mute">مصرفی برای نمایش نیست (کنتورخوانی قبلی ثبت نشده).</p>
  const max = rows[0].usage ?? 0
  return (
    <ol className="grid gap-2">
      {rows.map((r, i) => (
        <li key={r.s.id}>
          <button type="button" onClick={() => onOpen(r.s.id)} className="grid w-full grid-cols-[20px_1fr_auto] items-center gap-x-3 rounded-[8px] px-1 py-1 text-start hover:bg-paper">
            <span className="num text-[12px] text-mute">{toFa(i + 1)}</span>
            <span className="min-w-0">
              <span className="flex justify-between gap-2 text-[12.5px]">
                <span className="num font-semibold text-ink">{toFa(r.s.subscriptionId)}</span>
                <span className="truncate text-[11.5px] text-mute">
                  {r.s.district} · {r.s.type || '—'}
                </span>
              </span>
              <InlineBar value={r.usage!} max={max} color={r.usage! > high ? CHART.primary : CHART.secondary} />
            </span>
            <span className="num w-[70px] text-end text-[12.5px] font-semibold text-ink">{m3(r.usage!)}</span>
          </button>
        </li>
      ))}
    </ol>
  )
}

function GroupTable({ groups }: { groups: GroupStat[] }) {
  if (!groups.length) return <p className="text-[12.5px] text-mute">—</p>
  const maxTotal = Math.max(...groups.map((g) => g.total))
  const hasSubs = groups.some((g) => g.subscribers !== null)
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[460px] text-[12.5px]">
        <thead>
          <tr className="border-b border-line text-[11.5px] text-mute">
            <th className="py-1.5 pe-3 text-start font-medium" />
            {hasSubs && <th className="py-1.5 pe-3 text-end font-medium">پوشش</th>}
            <th className="py-1.5 pe-3 text-end font-medium">میانگین</th>
            <th className="py-1.5 pe-3 text-start font-medium">مجموع مصرف</th>
            <th className="py-1.5 text-end font-medium">غیرعادی</th>
          </tr>
        </thead>
        <tbody>
          {groups.map((g) => (
            <tr key={g.key} className="border-b border-line last:border-0">
              <td className="whitespace-nowrap py-2 pe-3 font-semibold text-ink">{g.key}</td>
              {hasSubs && (
                <td className="num whitespace-nowrap py-2 pe-3 text-end text-[#5B5F61]">
                  {g.subscribers ? `${formatNumber(g.readings)}/${formatNumber(g.subscribers)}` : formatNumber(g.readings)}
                </td>
              )}
              <td className="num whitespace-nowrap py-2 pe-3 text-end text-[#5B5F61]">{m3(g.average)}</td>
              <td className="py-2 pe-3">
                <div className="flex items-center gap-2">
                  <InlineBar value={g.total} max={maxTotal} color={CHART.secondary} />
                  <span className="num w-[64px] shrink-0 text-end text-ink">{formatNumber(Math.round(g.total))}</span>
                </div>
              </td>
              <td className={cn('num py-2 text-end', g.anomalies ? 'font-semibold text-[#8A5A06]' : 'text-mute')}>{formatNumber(g.anomalies)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function downloadMissing(subs: Subscriber[], period: string) {
  const esc = (v: string) => `"${v.replace(/"/g, '""')}"`
  const lines = [['شماره اشتراک', 'نشانی', 'ناحیه', 'نوع', 'همراه'].map(esc).join(',')]
  for (const s of subs) lines.push([s.id, s.address, s.district, s.type, s.phone ?? ''].map(esc).join(','))
  const url = URL.createObjectURL(new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `yooz-missing-${period}.csv`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}
