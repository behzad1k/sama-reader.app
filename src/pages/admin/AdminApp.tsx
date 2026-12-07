import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import { Logo } from '@/components/Logo'
import { AdminAuthError, listSubmissions, reviewSubmission, setAdminPassword, subscribe } from '@/data/store'
import type { Submission, SubmissionStatus } from '@/data/types'
import { cn, toEn, toFa } from '@/lib/fa'
import { LinksPanel } from './components/LinksPanel'
import { ReadingsTable } from './components/ReadingsTable'
import { ReviewDrawer } from './components/ReviewDrawer'
import { CheckIcon, TriangleAlertIcon, XIcon } from './icons'
import { exportReadings } from './lib/exportReadings'
import { DISTRICTS, FLAG_ORDER, FLAGS, flagsOf, mergeBySubscription, REVIEWER, type Flag, type StatusFilter } from './lib/readings'

type Review = { status: SubmissionStatus; approvedReading?: string; rejectReason?: string }

/**
 * The store merges a review over the original record, so fields a later review
 * leaves out can survive from an earlier one (e.g. a demo record's reject
 * reason after it is reopened and approved). Drop what the status can't have.
 */
function normalizeReview(s: Submission): Submission {
  if (s.status === 'pending')
    return { ...s, reviewer: undefined, reviewedAt: undefined, rejectReason: undefined, approvedReading: undefined }
  if (s.status === 'approved') return { ...s, rejectReason: undefined }
  return { ...s, approvedReading: undefined }
}

function reviewPatch(r: Review): Partial<Submission> {
  return r.status === 'pending'
    ? { status: 'pending', approvedReading: undefined, rejectReason: undefined, reviewedAt: undefined, reviewer: undefined }
    : {
        status: r.status,
        approvedReading: r.approvedReading,
        rejectReason: r.rejectReason,
        reviewedAt: new Date(),
        reviewer: REVIEWER,
      }
}

/** Water-company panel: monitor and review the meter readings subscribers sent. */
export default function AdminApp({ view = 'readings' }: { view?: 'readings' | 'links' }) {
  const navigate = useNavigate()
  const [records, setRecords] = useState<Submission[]>([])
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending')
  const [flagFilter, setFlagFilter] = useState<Flag[]>([])
  const [district, setDistrict] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  /** Staff sign-in state (API mode): `ok`, or why the panel can't load. */
  const [auth, setAuth] = useState<'checking' | 'ok' | 'needed' | 'unconfigured'>('checking')
  /** A password was entered in this session (to tell "wrong password" from "not signed in yet"). */
  const [signInTried, setSignInTried] = useState(false)

  // ---- data: load from the store, re-load when it changes
  /** Reviews applied on screen but not yet saved (kept over re-loads). */
  const unsaved = useRef(new Map<string, Partial<Submission>>())
  const loadSeq = useRef(0)
  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    let list: Submission[]
    try {
      list = await listSubmissions()
    } catch (e) {
      if (seq !== loadSeq.current) return
      if (e instanceof AdminAuthError) setAuth(e.reason)
      else console.warn('[admin] loading submissions failed:', e)
      return
    }
    if (seq !== loadSeq.current) return
    setAuth('ok')
    setRecords(
      // A subscription that submitted more than once this period is one row (its latest submission).
      mergeBySubscription(list).map((s) => {
        const patch = unsaved.current.get(s.id)
        return patch ? { ...s, ...patch } : normalizeReview(s)
      }),
    )
  }, [])
  useEffect(() => {
    void load()
    return subscribe(() => void load())
  }, [load])

  const showToast = (message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600)
  }

  const applyReview = (ids: string[], review: Review) => {
    const patch = reviewPatch(review)
    const idSet = new Set(ids)
    for (const id of ids) unsaved.current.set(id, patch)
    setRecords((all) => all.map((s) => (idSet.has(s.id) ? { ...s, ...patch } : s)))
    const reviewer = review.status === 'pending' ? undefined : REVIEWER
    void Promise.all(
      ids.map((id) =>
        reviewSubmission(id, {
          status: review.status,
          reviewer,
          approvedReading: review.approvedReading,
          rejectReason: review.rejectReason,
        }),
      ),
    )
      .catch((e: unknown) => {
        if (e instanceof AdminAuthError) setAuth(e.reason)
        else showToast('ذخیره بررسی انجام نشد. دوباره تلاش کنید.')
      })
      .finally(() => {
      for (const id of ids) if (unsaved.current.get(id) === patch) unsaved.current.delete(id)
      void load()
    })
  }

  // ---- derived lists
  const flags = useMemo(() => new Map(records.map((s) => [s.id, flagsOf(s)])), [records])
  const flagsFor = useCallback((id: string) => flags.get(id) ?? [], [flags])

  const filtered = useMemo(() => {
    const q = toEn(query.trim())
    return records.filter((s) => {
      const f = flagsFor(s.id)
      if (statusFilter === 'suspicious' ? !(s.status === 'pending' && f.length) : statusFilter !== 'all' && s.status !== statusFilter)
        return false
      if (flagFilter.length && !flagFilter.some((flag) => f.includes(flag))) return false
      if (district && s.district !== district) return false
      if (
        q &&
        !s.subscriptionId.includes(q) &&
        !s.address.includes(query.trim()) &&
        !s.trackingCode?.toUpperCase().includes(q.toUpperCase())
      )
        return false
      return true
    })
  }, [records, flagsFor, statusFilter, flagFilter, district, query])

  const stats = useMemo(() => {
    const pending = records.filter((s) => s.status === 'pending')
    return {
      total: records.length,
      pending: pending.length,
      suspicious: pending.filter((s) => flagsFor(s.id).length).length,
      approved: records.filter((s) => s.status === 'approved').length,
      rejected: records.filter((s) => s.status === 'rejected').length,
    }
  }, [records, flagsFor])

  const cleanPending = filtered.filter((s) => s.status === 'pending' && !flagsFor(s.id).length)
  const selectedPending = [...selected].filter((id) => records.find((s) => s.id === id)?.status === 'pending')
  const openIndex = filtered.findIndex((s) => s.id === openId)
  const openRecord = openId ? (records.find((s) => s.id === openId) ?? null) : null

  // ---- actions
  /** After a decision, jump to the next pending record in the list (wrapping). */
  const openNextPending = (id: string) => {
    const at = filtered.findIndex((s) => s.id === id)
    const next = [...filtered.slice(at + 1), ...filtered.slice(0, at)].find((s) => s.status === 'pending' && s.id !== id)
    setOpenId(next ? next.id : null)
    if (!next) showToast('همه موارد این فهرست بررسی شد.')
  }

  const approve = (id: string, correctedReading?: string) => {
    applyReview([id], { status: 'approved', approvedReading: correctedReading })
    showToast(correctedReading ? 'عدد اصلاح و تأیید شد' : 'تأیید شد')
    openNextPending(id)
  }

  const reject = (id: string, reason: string, note?: string) => {
    // The store has no separate note field; keep it with the reason, as the design displays them.
    applyReview([id], { status: 'rejected', rejectReason: [reason, note].filter(Boolean).join(' — ') })
    showToast('رد شد')
    openNextPending(id)
  }

  const reopen = (id: string) => applyReview([id], { status: 'pending' })

  const approveMany = (ids: string[]) => {
    applyReview(ids, { status: 'approved' })
    setSelected(new Set())
    showToast(`${toFa(ids.length)} کنتورخوانی تأیید شد`)
  }

  const exportExcel = (which: 'current' | 'approved') => {
    const rows = which === 'approved' ? records.filter((s) => s.status === 'approved') : filtered
    if (!rows.length) return showToast('موردی برای خروجی وجود ندارد.')
    const ok = exportReadings(rows, which === 'approved' ? 'yooz-approved-1405-05.xlsx' : 'yooz-readings-1405-05.xlsx')
    showToast(ok ? `فایل اکسل با ${toFa(rows.length)} ردیف آماده شد` : 'ذخیره فایل در این محیط ممکن نشد')
  }

  const toggleSelected = (id: string) =>
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const allSelected = filtered.length > 0 && filtered.every((s) => selected.has(s.id))
  const hasFilters = flagFilter.length > 0 || district || query

  if (auth === 'needed' || auth === 'unconfigured' || (auth === 'checking' && signInTried)) {
    return (
      <AdminSignIn
        unconfigured={auth === 'unconfigured'}
        busy={auth === 'checking'}
        failed={signInTried && auth === 'needed'}
        onSubmit={(password) => {
          setSignInTried(true)
          setAdminPassword(password)
          setAuth('checking')
          void load()
        }}
        onExit={() => navigate('/request')}
      />
    )
  }

  return (
    <div className="min-h-dvh bg-[#F3F2F0]">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1320px] items-center justify-between gap-4 px-5">
          <div className="flex items-center gap-4">
            <Logo />
            <span className="hidden h-5 w-px bg-line sm:block" />
            <nav className="flex items-center gap-1 rounded-[10px] bg-paper p-1 text-[12.5px] font-medium" aria-label="بخش‌ها">
              {(
                [
                  ['readings', 'کنتورخوانی‌ها', '/admin'],
                  ['links', 'لینک‌های پیامک', '/admin/links'],
                ] as const
              ).map(([key, label, to]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => navigate(to)}
                  aria-current={view === key ? 'page' : undefined}
                  className={cn('h-8 whitespace-nowrap rounded-[8px] px-3', view === key ? 'bg-white text-ink shadow-[0_1px_3px_rgba(48,52,52,.12)]' : 'text-mute hover:text-ink')}
                >
                  {label}
                </button>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-3 text-[12.5px] text-mute">
            <span className="hidden rounded-lg border border-line px-2.5 py-1.5 md:inline">
              دوره: مهر و آبان ۱۴۰۵ · آبفای قم
            </span>
            <span
              className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-[12px] font-bold text-brand"
              title={REVIEWER}
            >
              ک
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1320px] px-5 pb-16 pt-5">
        {view === 'links' ? (
          <LinksPanel onAuthError={setAuth} />
        ) : (
        <>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <StatCard label="کل کنتورخوانی‌ها" value={stats.total} active={statusFilter === 'all'} onClick={() => setStatusFilter('all')} />
          <StatCard
            label="در انتظار بررسی"
            value={stats.pending}
            active={statusFilter === 'pending'}
            onClick={() => setStatusFilter('pending')}
          />
          <StatCard
            label="مشکوک (نیاز به دقت)"
            value={stats.suspicious}
            tone="warn"
            active={statusFilter === 'suspicious'}
            onClick={() => setStatusFilter('suspicious')}
          />
          <StatCard
            label="تأییدشده"
            value={stats.approved}
            tone="success"
            active={statusFilter === 'approved'}
            onClick={() => setStatusFilter('approved')}
          />
          <StatCard
            label="ردشده"
            value={stats.rejected}
            tone="danger"
            active={statusFilter === 'rejected'}
            onClick={() => setStatusFilter('rejected')}
          />
        </div>

        <div className="mt-5 rounded-[14px] border border-line bg-white p-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجوی شماره اشتراک یا نشانی"
              className="h-10 w-full rounded-[10px] border border-line bg-paper px-3 text-[13px] text-ink outline-none focus:border-brand focus:bg-white sm:w-[260px]"
            />
            <select
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
              className="h-10 rounded-[10px] border border-line bg-white px-2.5 text-[13px] text-ink outline-none focus:border-brand"
              aria-label="ناحیه"
            >
              <option value="">همه نواحی</option>
              {DISTRICTS.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            <span className="mx-1 hidden h-6 w-px bg-line lg:block" />
            {FLAG_ORDER.map((flag) => {
              const on = flagFilter.includes(flag)
              return (
                <button
                  key={flag}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setFlagFilter((current) => (on ? current.filter((f) => f !== flag) : [...current, flag]))}
                  className={cn(
                    'h-9 rounded-full border px-3 text-[12px] font-medium transition-colors',
                    on ? 'border-brand bg-brand-50 text-[#A9460F]' : 'border-line bg-white text-mute hover:text-ink',
                  )}
                >
                  {FLAGS[flag].label}
                </button>
              )
            })}
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setFlagFilter([])
                  setDistrict('')
                  setQuery('')
                }}
                className="h-9 px-2 text-[12px] text-brand"
              >
                پاک کردن فیلترها
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
            <p className="text-[12.5px] text-mute">
              {toFa(filtered.length)} مورد
              {selected.size > 0 && <> · {toFa(selected.size)} انتخاب‌شده</>}
            </p>
            <div className="flex flex-wrap gap-2">
              {selectedPending.length > 0 ? (
                <ToolbarButton tone="success" onClick={() => approveMany(selectedPending)} icon={<CheckIcon size={15} />}>
                  تأیید {toFa(selectedPending.length)} مورد انتخاب‌شده
                </ToolbarButton>
              ) : (
                <ToolbarButton
                  tone="success"
                  disabled={!cleanPending.length}
                  onClick={() => approveMany(cleanPending.map((s) => s.id))}
                  icon={<CheckIcon size={15} />}
                >
                  تأیید موارد بدون هشدار ({toFa(cleanPending.length)})
                </ToolbarButton>
              )}
              <ToolbarButton tone="neutral" onClick={() => exportExcel('current')}>
                خروجی اکسل فهرست فعلی
              </ToolbarButton>
              <ToolbarButton tone="brand" onClick={() => exportExcel('approved')}>
                خروجی اکسل تأییدشده‌ها برای قبض ({toFa(stats.approved)})
              </ToolbarButton>
            </div>
          </div>
        </div>

        <ReadingsTable
          rows={filtered}
          flags={flags}
          selected={selected}
          openId={openId}
          onToggle={toggleSelected}
          onToggleAll={() => setSelected(allSelected ? new Set() : new Set(filtered.map((s) => s.id)))}
          onOpen={setOpenId}
        />
        </>
        )}
      </main>

      {openRecord && (
        <ReviewDrawer
          reading={openRecord}
          // A record that left the current list (e.g. after a filter change) is shown on its own.
          position={openIndex >= 0 ? { index: openIndex, total: filtered.length } : { index: 0, total: 1 }}
          onClose={() => setOpenId(null)}
          onPrev={() => setOpenId(openIndex >= 0 ? filtered[(openIndex - 1 + filtered.length) % filtered.length].id : null)}
          onNext={() => setOpenId(openIndex >= 0 ? filtered[(openIndex + 1) % filtered.length].id : null)}
          onApprove={(corrected) => approve(openRecord.id, corrected)}
          onReject={(reason, note) => reject(openRecord.id, reason, note)}
          onReopen={() => reopen(openRecord.id)}
        />
      )}

      {toast && (
        <div
          role="status"
          className="anim-rise fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-medium text-white shadow-lg"
        >
          {toast}
        </div>
      )}
    </div>
  )
}

function StatCard({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string
  value: number
  tone?: 'warn' | 'success' | 'danger'
  active: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'rounded-[14px] border bg-white px-4 py-3 text-start transition-colors',
        active ? 'border-brand ring-2 ring-brand/15' : 'border-line hover:border-[#D4D0CC]',
      )}
    >
      <p className="flex items-center gap-1.5 text-[12px] text-mute">
        {tone === 'warn' && <TriangleAlertIcon size={13} className="text-amber" />}
        {tone === 'success' && <CheckIcon size={13} className="text-success" />}
        {tone === 'danger' && <XIcon size={13} className="text-danger" />}
        {label}
      </p>
      <p className="num mt-1 text-[26px] font-bold leading-none text-ink">{toFa(value)}</p>
    </button>
  )
}

function ToolbarButton({
  children,
  tone,
  onClick,
  icon,
  disabled,
}: {
  children: ReactNode
  tone: 'success' | 'brand' | 'neutral'
  onClick: () => void
  icon?: ReactNode
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 rounded-[9px] px-3 text-[12.5px] font-semibold transition-colors disabled:opacity-40',
        tone === 'success' && 'bg-success text-white hover:bg-[#12715D]',
        tone === 'brand' && 'bg-brand text-white hover:bg-brand-700',
        tone === 'neutral' && 'border border-line bg-white text-ink hover:bg-paper',
      )}
    >
      {icon}
      {children}
    </button>
  )
}

/** Staff password prompt (API mode). The password is checked by the server. */
function AdminSignIn({
  unconfigured,
  busy,
  failed,
  onSubmit,
  onExit,
}: {
  unconfigured: boolean
  busy: boolean
  failed: boolean
  onSubmit: (password: string) => void
  onExit: () => void
}) {
  const [password, setPassword] = useState('')
  return (
    <div className="grid min-h-dvh place-items-center bg-[#F3F2F0] px-5">
      <form
        className="w-full max-w-[360px] rounded-[16px] border border-line bg-white p-6"
        onSubmit={(e) => {
          e.preventDefault()
          if (!password || busy) return
          onSubmit(password)
        }}
      >
        <Logo />
        <h1 className="mt-5 text-[18px] font-bold text-ink">ورود به پنل بررسی کنتورخوانی‌ها</h1>
        {unconfigured ? (
          <p className="mt-3 text-[13px] leading-7 text-[#6B4A06]">
            رمز پنل روی سرور تنظیم نشده است. متغیر ADMIN_PASSWORD را در تنظیمات Netlify اضافه کنید.
          </p>
        ) : (
          <>
            <label className="mt-4 block text-[13px] font-medium text-ink" htmlFor="admin-password">
              رمز عبور
            </label>
            <input
              id="admin-password"
              type="password"
              dir="ltr"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-2 h-11 w-full rounded-[10px] border border-line bg-paper px-3 text-[15px] outline-none focus:border-brand"
            />
            {failed && !busy && <p className="mt-2 text-[12.5px] text-danger">رمز درست نیست.</p>}
            <button type="submit" className="mt-4 h-11 w-full rounded-[10px] bg-brand text-[14px] font-semibold text-white disabled:opacity-50" disabled={!password || busy}>
              {busy ? 'در حال بررسی…' : 'ورود'}
            </button>
          </>
        )}
        <button type="button" onClick={onExit} className="mt-3 h-10 w-full text-[13px] text-mute hover:text-ink">
          بازگشت به صفحه مشترک
        </button>
      </form>
    </div>
  )
}
