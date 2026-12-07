import { useCallback, useEffect, useMemo, useState } from 'react'
import { AdminAuthError, issueLinks, listLinks } from '@/data/store'
import type { AdminLink } from '@/data/types'
import { cn, formatDate, toFa } from '@/lib/fa'
import { CheckIcon } from '../icons'

type AuthState = 'checking' | 'ok' | 'needed' | 'unconfigured'

/**
 * Staff: each subscription's personal reading link and the SMS text to send
 * (no SMS provider is connected yet, so texts are copied from here).
 */
export function LinksPanel({ onAuthError }: { onAuthError: (state: AuthState) => void }) {
  const [links, setLinks] = useState<AdminLink[] | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      setLinks(await listLinks())
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setMessage('فهرست لینک‌ها بارگذاری نشد.')
    }
  }, [onAuthError])

  useEffect(() => {
    void load()
  }, [load])

  const issue = async (options: { subscriptionIds?: string[]; onlyMissing?: boolean }) => {
    setBusy(true)
    setMessage(null)
    try {
      const n = await issueLinks(options)
      setMessage(n ? `${toFa(n)} لینک جدید ساخته شد.` : 'همه اشتراک‌ها لینک فعال دارند.')
      await load()
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setMessage('ساخت لینک انجام نشد.')
    } finally {
      setBusy(false)
    }
  }

  const copy = async (link: AdminLink) => {
    if (!link.smsText) return
    try {
      await navigator.clipboard.writeText(link.smsText)
      setCopied(link.subscriptionId)
      window.setTimeout(() => setCopied((c) => (c === link.subscriptionId ? null : c)), 1800)
    } catch {
      setMessage('کپی در این مرورگر ممکن نشد.')
    }
  }

  const shown = useMemo(() => {
    const q = query.trim()
    return (links ?? []).filter((l) => !q || l.subscriptionId.includes(q) || l.address.includes(q) || l.meterSerials.some((m) => m.includes(q)))
  }, [links, query])
  const counts = useMemo(() => {
    const all = links ?? []
    return { active: all.filter((l) => l.state === 'active').length, missing: all.filter((l) => l.state !== 'active').length, submitted: all.filter((l) => l.submitted).length }
  }, [links])

  return (
    <section>
      <div className="rounded-[14px] border border-line bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-bold text-ink">لینک‌های اختصاصی کنتورخوانی</h2>
            <p className="mt-1 text-[12.5px] text-mute">
              هنوز سرویس پیامک وصل نیست؛ متن پیامک هر اشتراک را از اینجا کپی کنید. لینک تازه، لینک قبلی همان اشتراک را باطل می‌کند.
            </p>
          </div>
          <button
            type="button"
            disabled={busy || !links}
            onClick={() => issue({ onlyMissing: true })}
            className="inline-flex h-9 items-center rounded-[9px] bg-brand px-3 text-[12.5px] font-semibold text-white hover:bg-brand-700 disabled:opacity-40"
          >
            ساخت لینک برای اشتراک‌های بدون لینک فعال ({toFa(counts.missing)})
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3 text-[12.5px] text-mute">
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجوی شماره اشتراک یا نشانی"
            className="h-9 w-full rounded-[10px] border border-line bg-paper px-3 text-[13px] text-ink outline-none focus:border-brand focus:bg-white sm:w-[260px]"
          />
          <button
            type="button"
            disabled={!links?.length}
            onClick={() => links && downloadCsv(links)}
            className="h-9 rounded-[9px] border border-line px-3 text-[12.5px] font-medium text-ink hover:bg-paper disabled:opacity-40"
          >
            دانلود فهرست (CSV)
          </button>
          <span>لینک فعال: {toFa(counts.active)}</span>
          <span>ثبت‌شده در این دوره: {toFa(counts.submitted)}</span>
          {message && <span className="text-ink">{message}</span>}
        </div>
      </div>

      <div className="mt-4 overflow-x-auto rounded-[14px] border border-line bg-white">
        <table className="w-full min-w-[900px] border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-line bg-paper text-[12px] text-mute">
              <th className="px-3 py-2.5 text-start font-medium">اشتراک</th>
              <th className="px-3 py-2.5 text-start font-medium">همراه</th>
              <th className="px-3 py-2.5 text-start font-medium">لینک</th>
              <th className="px-3 py-2.5 text-start font-medium">اعتبار تا</th>
              <th className="px-3 py-2.5 text-start font-medium">وضعیت</th>
              <th className="px-3 py-2.5 text-start font-medium" />
            </tr>
          </thead>
          <tbody>
            {shown.map((l) => (
              <tr key={l.subscriptionId} className="border-b border-line last:border-b-0">
                <td className="max-w-[240px] px-3 py-2">
                  <p dir="ltr" className="num text-end font-semibold text-ink">
                    {toFa(l.subscriptionId)}
                  </p>
                  <p className="truncate text-[11.5px] text-mute">{l.address}</p>
                  {l.meterSerials.length > 0 && (
                    <p dir="ltr" className="num text-end text-[11.5px] text-mute">
                      کنتور {l.meterSerials.map(toFa).join('، ')}
                    </p>
                  )}
                </td>
                <td dir="ltr" className="num px-3 py-2 text-end text-[12px] text-mute">
                  {l.phone ? toFa(l.phone) : '—'}
                </td>
                <td dir="ltr" className="px-3 py-2 text-[12px]">
                  {l.url ? (
                    <a href={l.url} target="_blank" rel="noreferrer" className={cn('font-mono', l.state === 'active' ? 'text-brand' : 'text-mute line-through')}>
                      {l.url.replace(/^https?:\/\//, '')}
                    </a>
                  ) : (
                    <span className="text-mute">—</span>
                  )}
                </td>
                <td className="px-3 py-2 text-[12px] text-mute">{l.expiresAt ? formatDate(l.expiresAt) : '—'}</td>
                <td className="px-3 py-2 text-[12px]">
                  {l.submitted ? (
                    <span className="inline-flex items-center gap-1 text-success">
                      <CheckIcon size={13} /> ثبت شد
                    </span>
                  ) : l.state === 'active' ? (
                    <span className="text-ink">فعال</span>
                  ) : l.state === 'expired' ? (
                    <span className="text-amber">تمام‌شده</span>
                  ) : (
                    <span className="text-mute">بدون لینک</span>
                  )}
                </td>
                <td className="whitespace-nowrap px-3 py-2 text-end">
                  {l.state === 'active' && (
                    <button type="button" onClick={() => copy(l)} className="h-8 rounded-[8px] border border-line px-2.5 text-[12px] font-medium text-ink hover:bg-paper">
                      {copied === l.subscriptionId ? 'کپی شد ✓' : 'کپی متن پیامک'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => issue({ subscriptionIds: [l.subscriptionId], onlyMissing: false })}
                    className="ms-1.5 h-8 rounded-[8px] px-2.5 text-[12px] font-medium text-brand hover:bg-brand-50 disabled:opacity-40"
                  >
                    {l.state === 'none' ? 'ساخت لینک' : 'لینک تازه'}
                  </button>
                </td>
              </tr>
            ))}
            {links && !shown.length && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-mute">
                  موردی پیدا نشد.
                </td>
              </tr>
            )}
            {!links && (
              <tr>
                <td colSpan={6} className="px-4 py-12 text-center text-mute">
                  در حال بارگذاری…
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/**
 * One row per meter serial: serial, subscription, token, link, expiry, state
 * (a subscription without a registered meter gets one row with an empty serial).
 * UTF-8 with BOM so Excel opens it correctly.
 */
function downloadCsv(links: AdminLink[]) {
  const cell = (v: string | null | undefined) => {
    const s = v ?? ''
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const rows = [['serial', 'subscription', 'token', 'link', 'expires_at', 'state', 'submitted']]
  for (const l of links)
    for (const serial of l.meterSerials.length ? l.meterSerials : [''])
      rows.push([serial, l.subscriptionId, l.token ?? '', l.url ?? '', l.expiresAt?.toISOString() ?? '', l.state, l.submitted ? 'yes' : 'no'])
  const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `reading-links-${new Date().toISOString().slice(0, 10)}.csv`
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
