/** «شرط جلوگیری»: how the allowed-range rule works, and the readings it stopped. */
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { monthOfPeriod } from '@/data/periods'
import type { BlockedReading, ManagerOverview } from '@/data/types'
import { formatDate, formatNumber, formatTime, toFa } from '@/lib/fa'
import { Card, CHART, ColumnChart, StatTile } from '@/pages/admin/components/charts'
import { describeRange, m3, type Row } from '../lib/managerStats'

export function RulePanel({ data, rows, canEdit, onToast }: { data: ManagerOverview; rows: Row[]; canEdit: boolean; onToast: (m: string) => void }) {
  const navigate = useNavigate()
  const { settings, blocked } = data
  const [photo, setPhoto] = useState<BlockedReading | null>(null)

  const byMonth = useMemo(() => {
    const m = new Map<string, { label: string; n: number }>()
    for (const b of blocked) {
      const month = monthOfPeriod(b.periodCode)
      if (!month) continue
      const cur = m.get(month.key) ?? { label: month.label, n: 0 }
      cur.n++
      m.set(month.key, cur)
    }
    return [...m].sort((a, b) => a[0].localeCompare(b[0])).slice(-12)
  }, [blocked])

  // What happened next: did the subscriber then send an accepted reading for the same period?
  const verifiedKeys = useMemo(() => new Set(rows.map((r) => `${r.subscriptionId}|${r.periodCode}`)), [rows])
  const fixed = blocked.filter((b) => verifiedKeys.has(`${b.subscriptionId}|${b.periodCode}`)).length
  const subscribers = new Set(blocked.map((b) => b.subscriptionId)).size
  const repeat = useMemo(() => {
    const c = new Map<string, number>()
    for (const b of blocked) c.set(b.subscriptionId, (c.get(b.subscriptionId) ?? 0) + 1)
    return [...c].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 8)
  }, [blocked])
  const range = toFa(describeRange(settings))

  return (
    <section>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[18px] font-bold text-ink">شرط جلوگیری از ثبت عدد اشتباه</h1>
          <p className="mt-0.5 text-[12.5px] text-mute">عددی که با کنتورخوانی قبلی جور نباشد، اصلاً ثبت نمی‌شود.</p>
        </div>
        {canEdit && (
          <button type="button" onClick={() => navigate('/admin/settings')} className="h-9 rounded-[9px] border border-line bg-white px-3 text-[12.5px] text-ink hover:bg-paper">
            تغییر حدها در تنظیمات پنل
          </button>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <Card title="این شرط چطور کار می‌کند؟">
          <ol className="grid gap-3 text-[13px] leading-7 text-[#4A4E50]">
            <li>
              <b className="text-ink">۱. مقایسه با کنتورخوانی قبلی.</b> وقتی مشترک عدد کنتور را تأیید می‌کند، سرور مصرف (عدد جدید منهای عدد قبلی) را حساب می‌کند. کنتورخوانی قبلی همان آخرین عددی است که کارشناس تأیید کرده است.
            </li>
            <li>
              <b className="text-ink">۲. حد مجاز.</b> مصرف باید در بازه مجاز باشد؛ اکنون: <span className="num font-semibold text-ink">{range}</span> در هر دوره. عدد کمتر از قبلی (مصرف منفی) هم پذیرفته نمی‌شود، مگر مشترک تأیید کند که کنتور یک دور کامل زده است.
            </li>
            <li>
              <b className="text-ink">۳. ثبت نمی‌شود.</b> اگر خارج از بازه باشد، کنتورخوانی ذخیره نمی‌شود و به مشترک گفته می‌شود: «این عدد با کنتورخوانی قبلی همخوانی ندارد و ثبت نشد؛ ارقام را دوباره با کنتور مقایسه کنید.» تلاش ناموفق برای پیگیری ثبت می‌شود.
            </li>
            <li>
              <b className="text-ink">۴. استثنا: کنتورخوانی قبلی صفر.</b> برای مشترکی که تازه تعریف شده و عدد قبلی‌اش صفر است، شرط اجرا نمی‌شود تا اولین عدد ثبت شود.
            </li>
          </ol>
        </Card>
        <div className="grid content-start gap-3">
          <div className="grid grid-cols-2 gap-3">
            <StatTile label="تلاش‌های جلوگیری‌شده" value={formatNumber(blocked.length)} tone="warn" />
            <StatTile label="مشترکین" value={formatNumber(subscribers)} />
            <StatTile label="بعداً درست ثبت شد" value={blocked.length ? `${toFa(Math.round((fixed / blocked.length) * 100))}٪` : '—'} sub="همان دوره، تأییدشده" tone="success" />
            <StatTile label="سقف پرمصرفی داشبورد" value={m3(settings.highUsageM3)} sub="در ماه" />
          </div>
          <Card title="تلاش‌های جلوگیری‌شده در هر ماه">
            <ColumnChart color={CHART.secondary} height={150} data={byMonth.map(([key, v]) => ({ key, label: v.label, value: v.n }))} />
          </Card>
        </div>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <Card title="آخرین اعداد جلوگیری‌شده" note="عددی که مشترک وارد کرد و مصرفی که از آن درمی‌آمد">
          {blocked.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-[11.5px] text-mute">
                    <th className="py-2 text-start font-medium">اشتراک</th>
                    <th className="py-2 text-end font-medium">قبلی</th>
                    <th className="py-2 text-end font-medium">وارد شده</th>
                    <th className="py-2 text-end font-medium">مصرف حاصل</th>
                    <th className="py-2 text-end font-medium">حد مجاز</th>
                    <th className="py-2 text-start ps-3 font-medium">زمان</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {blocked.slice(0, 100).map((b) => (
                    <tr key={b.id} className="border-b border-line last:border-0">
                      <td className="py-2">
                        <span className="num font-semibold text-ink">{toFa(b.subscriptionId)}</span>
                        <span className="block text-[11px] text-mute">
                          {b.district} · {b.type}
                        </span>
                      </td>
                      <td className="num py-2 text-end tracking-[0.1em] text-mute" dir="ltr">
                        {b.previousReading ? toFa(b.previousReading) : '—'}
                      </td>
                      <td className="num py-2 text-end font-semibold tracking-[0.1em] text-ink" dir="ltr">
                        {toFa(b.reading)}
                      </td>
                      <td className="num py-2 text-end font-semibold text-danger" dir="ltr">
                        {toFa(b.consumption)}
                      </td>
                      <td className="num whitespace-nowrap py-2 text-end text-mute">{toFa(describeRange(b))}</td>
                      <td className="whitespace-nowrap py-2 ps-3 text-mute">
                        {formatDate(b.at)} · {formatTime(b.at)}
                      </td>
                      <td className="py-2 text-end">
                        {b.photoUrl && (
                          <button type="button" onClick={() => setPhoto(b)} className="text-[12px] font-semibold text-brand">
                            عکس
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">تاکنون عددی جلوگیری نشده است.</p>
          )}
        </Card>
        <Card title="تلاش‌های تکراری" note="مشترکینی که چند بار عدد ناممکن وارد کرده‌اند؛ شاید به راهنمایی نیاز دارند.">
          {repeat.length ? (
            <ul className="grid gap-1.5 text-[12.5px]">
              {repeat.map(([id, n]) => (
                <li key={id} className="flex items-center justify-between border-b border-line pb-1.5 last:border-0">
                  <button
                    type="button"
                    className="num font-semibold text-ink hover:text-brand"
                    onClick={() => {
                      void navigator.clipboard?.writeText(id)
                      onToast('شماره اشتراک کپی شد')
                    }}
                  >
                    {toFa(id)}
                  </button>
                  <span className="num text-mute">{toFa(n)} بار</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-[10px] bg-paper p-4 text-[12.5px] text-mute">موردی نیست.</p>
          )}
        </Card>
      </div>

      {photo?.photoUrl && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-ink/70 p-4" onMouseDown={(e) => e.target === e.currentTarget && setPhoto(null)}>
          <figure className="anim-rise max-w-[860px] overflow-hidden rounded-[16px] bg-white">
            <img src={photo.photoUrl} alt={`عکس کنتور اشتراک ${photo.subscriptionId}`} className="max-h-[75vh] w-full bg-ink-950 object-contain" />
            <figcaption className="flex items-center justify-between p-3 text-[12.5px] text-mute">
              <span>
                اشتراک <span className="num font-semibold text-ink">{toFa(photo.subscriptionId)}</span> · وارد شده <span className="num text-ink">{toFa(photo.reading)}</span>
              </span>
              <button type="button" onClick={() => setPhoto(null)} className="text-brand">
                بستن
              </button>
            </figcaption>
          </figure>
        </div>
      )}
    </section>
  )
}
