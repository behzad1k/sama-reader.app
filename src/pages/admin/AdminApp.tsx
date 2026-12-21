import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Navigate, useNavigate } from 'react-router'
import { Logo } from '@/components/Logo'
import { DEFAULT_SETTINGS } from '@/data/common'
import { AdminAuthError, getMe, getSettings, listOrgs, listSubmissions, listSubscribers, logout, reviewSubmission, subscribe } from '@/data/store'
import type { AppSettings, Permission, StaffMe, Submission, SubmissionStatus, Subscriber } from '@/data/types'
import { cn, toEn, toFa } from '@/lib/fa'
import { AccountMenu, StaffSignIn } from './components/account'
import { DashboardPanel } from './components/DashboardPanel'
import { LinksPanel } from './components/LinksPanel'
import { OrgsPanel } from './components/OrgsPanel'
import { ProgramSettings } from './components/ProgramSettings'
import { ReadingsTable } from './components/ReadingsTable'
import { ReviewDrawer } from './components/ReviewDrawer'
import { SettingsPanel } from './components/SettingsPanel'
import { SubscribersPanel } from './components/SubscribersPanel'
import { UsersPanel } from './components/UsersPanel'
import { CheckIcon, TriangleAlertIcon, XIcon } from './icons'
import { exportReadings } from './lib/exportReadings'
import { DISTRICTS, FLAG_ORDER, FLAGS, flagsOf, mergeBySubscription, type Flag, type StatusFilter } from './lib/readings'
import { can, ROLE_LABELS } from './lib/staff'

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

function reviewPatch(r: Review, reviewer: string): Partial<Submission> {
  return r.status === 'pending'
    ? { status: 'pending', approvedReading: undefined, rejectReason: undefined, reviewedAt: undefined, reviewer: undefined }
    : {
        status: r.status,
        approvedReading: r.approvedReading,
        rejectReason: r.rejectReason,
        reviewedAt: new Date(),
        reviewer,
      }
}

export type AdminView = 'dashboard' | 'readings' | 'subscribers' | 'links' | 'orgs' | 'users' | 'settings'

/** The panel's sections: route, label, and the permission needed to see it. */
const SECTIONS: { key: AdminView; label: string; to: string; permission: Permission }[] = [
  { key: 'dashboard', label: 'داشبورد', to: '/admin', permission: 'dashboard' },
  { key: 'readings', label: 'کنتورخوانی‌ها', to: '/admin/readings', permission: 'readings.view' },
  { key: 'subscribers', label: 'مشترکین', to: '/admin/subscribers', permission: 'subscribers.view' },
  { key: 'links', label: 'لینک‌های پیامک', to: '/admin/links', permission: 'links.manage' },
  { key: 'orgs', label: 'سازمان‌ها', to: '/admin/orgs', permission: 'orgs.manage' },
  { key: 'users', label: 'کاربران', to: '/admin/users', permission: 'users.manage' },
  { key: 'settings', label: 'تنظیمات', to: '/admin/settings', permission: 'dashboard' },
]

/** Water-company panel: dashboard, review readings, subscribers, links, users and rules — by role. */
export default function AdminApp({ view = 'dashboard' }: { view?: AdminView }) {
  const navigate = useNavigate()
  const [me, setMe] = useState<StaffMe | null>(null)
  const [records, setRecords] = useState<Submission[]>([])
  const [subscribers, setSubscribers] = useState<Subscriber[] | null>(null)
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('pending')
  const [flagFilter, setFlagFilter] = useState<Flag[]>([])
  const [district, setDistrict] = useState('')
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  /** Staff sign-in state: `ok`, or why the panel can't load. */
  const [auth, setAuth] = useState<'checking' | 'ok' | 'needed' | 'unconfigured'>('checking')
  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600)
  }, [])
  const onAuthError = useCallback((reason: AdminAuthError['reason']) => {
    if (reason === 'forbidden') showToast('اجازه این کار را ندارید.')
    else {
      if (reason === 'needed') logout()
      setAuth(reason)
      setMe(null)
    }
  }, [showToast])

  // ---- who is signed in
  useEffect(() => {
    let alive = true
    getMe()
      .then((m) => {
        if (!alive) return
        setMe(m)
        setAuth('ok')
      })
      .catch((e: unknown) => {
        if (!alive) return
        if (e instanceof AdminAuthError) setAuth(e.reason === 'unconfigured' ? 'unconfigured' : 'needed')
        else setAuth('needed')
      })
    return () => {
      alive = false
    }
  }, [])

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
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else console.warn('[admin] loading submissions failed:', e)
      return
    }
    if (seq !== loadSeq.current) return
    setRecords(
      // A subscription that submitted more than once this period is one row (its latest submission).
      mergeBySubscription(list).map((s) => {
        const patch = unsaved.current.get(s.id)
        return patch ? { ...s, ...patch } : normalizeReview(s)
      }),
    )
  }, [onAuthError])
  /** Organizations a subscriber can be assigned to (orgs.manage only). */
  const [orgs, setOrgs] = useState<{ id: number; name: string }[] | null>(null)
  const loadOrgs = useCallback(async () => {
    if (!can(me, 'orgs.manage')) return
    setOrgs((await listOrgs().catch(() => null))?.map((o) => ({ id: o.id, name: o.name })) ?? null)
  }, [me])
  const loadSubscribers = useCallback(async () => {
    try {
      setSubscribers(await listSubscribers())
    } catch (e) {
      if (e instanceof AdminAuthError && e.reason !== 'forbidden') onAuthError(e.reason)
    }
  }, [onAuthError])
  useEffect(() => {
    if (!me) return
    void load()
    void loadSubscribers()
    void loadOrgs()
    getSettings().then(setSettings, () => {})
    return subscribe(() => void load())
  }, [me, load, loadSubscribers, loadOrgs])

  const canReview = can(me, 'readings.review')

  const applyReview = (ids: string[], review: Review) => {
    if (!canReview) return showToast('اجازه تأیید یا رد ندارید.')
    const patch = reviewPatch(review, me?.displayName ?? '')
    const idSet = new Set(ids)
    for (const id of ids) unsaved.current.set(id, patch)
    setRecords((all) => all.map((s) => (idSet.has(s.id) ? { ...s, ...patch } : s)))
    const reviewer = review.status === 'pending' ? undefined : me?.displayName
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
        if (e instanceof AdminAuthError) onAuthError(e.reason)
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

  if (auth === 'needed' || auth === 'unconfigured') {
    return (
      <StaffSignIn
        unconfigured={auth === 'unconfigured'}
        onSignedIn={(m) => {
          setMe(m)
          setAuth('ok')
        }}
        onExit={() => navigate('/request')}
      />
    )
  }
  if (!me) {
    return <div className="grid min-h-dvh place-items-center bg-[#F3F2F0] text-[13px] text-mute">در حال بارگذاری…</div>
  }

  const sections = SECTIONS.filter((x) => can(me, x.permission))
  // A manager has no section here: their place is the manager dashboard.
  if (!sections.length && can(me, 'manager.view')) return <Navigate to="/manager" replace />
  const allowed = sections.some((x) => x.key === view)
  const period = records[0]?.periodLabel

  return (
    <div className="min-h-dvh bg-[#F3F2F0]">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-14 max-w-[1320px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-2">
          <div className="flex min-w-0 items-center gap-4">
            <Logo />
            <span className="hidden h-5 w-px bg-line sm:block" />
            <nav className="flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] bg-paper p-1 text-[12.5px] font-medium" aria-label="بخش‌ها">
              {sections.map(({ key, label, to }) => (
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
            {period && <span className="hidden rounded-lg border border-line px-2.5 py-1.5 xl:inline">دوره: {period} · آبفای قم</span>}
            {can(me, 'manager.view') && (
              <button type="button" onClick={() => navigate('/manager')} className="h-8 whitespace-nowrap rounded-lg border border-navy/25 bg-navy-50 px-3 text-[12.5px] font-semibold text-navy hover:bg-white">
                داشبورد مدیریت
              </button>
            )}
            <AccountMenu
              me={me}
              onSignOut={() => {
                logout()
                setMe(null)
                setAuth('needed')
              }}
              onToast={showToast}
            />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1320px] px-5 pb-16 pt-5">
        {!allowed ? (
          <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] text-mute">نقش شما ({ROLE_LABELS[me.role]}) به این بخش دسترسی ندارد.</p>
        ) : view === 'dashboard' ? (
          <DashboardPanel records={records} subscribers={subscribers} settings={settings} onOpen={setOpenId} onToast={showToast} />
        ) : view === 'subscribers' ? (
          <SubscribersPanel
            subscribers={subscribers}
            orgs={orgs}
            canManage={can(me, 'subscribers.manage')}
            canRequestFinal={can(me, 'final.request')}
            onSaved={() => void loadSubscribers()}
            onAuthError={onAuthError}
            onToast={showToast}
          />
        ) : view === 'orgs' ? (
          <OrgsPanel onAuthError={onAuthError} onToast={showToast} onChanged={() => void loadOrgs()} />
        ) : view === 'users' ? (
          <UsersPanel me={me} onAuthError={onAuthError} onToast={showToast} />
        ) : view === 'settings' ? (
          <>
            <SettingsPanel key={settings.updatedAt?.getTime() ?? 0} settings={settings} canManage={can(me, 'settings.manage')} onSaved={setSettings} onAuthError={onAuthError} onToast={showToast} />
            <h2 className="mb-3 mt-8 text-[16px] font-bold text-ink">دوره‌ها و هزینه‌های کنتورخوانی</h2>
            <div className="max-w-[760px]">
              <ProgramSettings
                key={`p${settings.updatedAt?.getTime() ?? 0}`}
                settings={settings}
                types={[...new Set((subscribers ?? []).map((s) => s.type))]}
                canManage={can(me, 'program.manage')}
                onSaved={setSettings}
                onAuthError={onAuthError}
                onToast={showToast}
              />
            </div>
          </>
        ) : view === 'links' ? (
          <LinksPanel onAuthError={onAuthError} />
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
              {!canReview ? null : selectedPending.length > 0 ? (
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
          canReview={canReview}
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
