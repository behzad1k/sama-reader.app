/**
 * The manager dashboard (/manager): the water company's top level. A manager
 * bound to an organization (آب و فاضلاب قم, a Tehran region…) sees only its
 * subscribers, while its plan runs (PlanBanner / PlanLocked); staff not bound to
 * one can switch between organizations (?org=id). It sees
 * verified (approved) readings only — the panel (/admin) sits between the
 * subscribers and the manager — and no addresses or phone numbers. Reports,
 * trends and alerts, meter photos, the allowed-range rule, reading cycles and
 * final readings for subscribers moving out.
 */
import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Logo } from '@/components/Logo'
import { AdminAuthError, getManagerOverview, getMe, logout, PlanInactiveError, planOpen } from '@/data/store'
import type { ManagerOverview, OrgState, Permission, StaffMe } from '@/data/types'
import { cn, formatTime, toFa } from '@/lib/fa'
import { AccountMenu, StaffSignIn } from '@/pages/admin/components/account'
import { ProgramSettings } from '@/pages/admin/components/ProgramSettings'
import { PageHeader } from '@/pages/admin/components/ui'
import { can, ROLE_LABELS } from '@/pages/admin/lib/staff'
import { ConsumptionPanel } from './components/ConsumptionPanel'
import { FinalPanel } from './components/FinalPanel'
import { OverviewPanel } from './components/OverviewPanel'
import { PhotosPanel } from './components/PhotosPanel'
import { PlanBanner, PlanLocked } from './components/PlanStatus'
import { RulePanel } from './components/RulePanel'
import { analyse, monthsOf, type Filter } from './lib/managerStats'

export type ManagerView = 'overview' | 'consumption' | 'photos' | 'rule' | 'final' | 'cycles'

const SECTIONS: { key: ManagerView; label: string; to: string; permission?: Permission }[] = [
  { key: 'overview', label: 'نمای کلی', to: '/manager' },
  { key: 'consumption', label: 'مصرف و هشدارها', to: '/manager/consumption' },
  { key: 'photos', label: 'تصاویر کنتورها', to: '/manager/photos' },
  { key: 'rule', label: 'شرط جلوگیری', to: '/manager/rule' },
  { key: 'final', label: 'کنتورخوانی پایانی', to: '/manager/final', permission: 'final.request' },
  { key: 'cycles', label: 'دوره‌ها و هزینه‌ها', to: '/manager/cycles' },
]

/** Re-load while open, ms. */
const REFRESH_MS = 120_000

export default function ManagerApp({ view = 'overview' }: { view?: ManagerView }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  /** Staff not bound to an organization: the one they are looking at (null = every subscriber). */
  const orgParam = params.get('org')
  const viewOrg = orgParam && /^\d+$/.test(orgParam) ? Number(orgParam) : null
  const [me, setMe] = useState<StaffMe | null>(null)
  /** The manager's organization plan is not running: the dashboard is closed. */
  const [locked, setLocked] = useState<OrgState | null>(null)
  const [auth, setAuth] = useState<'checking' | 'ok' | 'needed' | 'unconfigured'>('checking')
  const [data, setData] = useState<ManagerOverview | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const [month, setMonth] = useState('')
  const [filter, setFilter] = useState<Filter>({ district: '', type: '' })

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 2600)
  }, [])
  const onAuthError = useCallback(
    (reason: AdminAuthError['reason']) => {
      if (reason === 'forbidden') showToast('اجازه این کار را ندارید.')
      else {
        if (reason === 'needed') logout()
        setAuth(reason)
        setMe(null)
      }
    },
    [showToast],
  )

  useEffect(() => {
    let alive = true
    getMe()
      .then((m) => alive && (setMe(m), setAuth('ok')))
      .catch((e: unknown) => alive && setAuth(e instanceof AdminAuthError && e.reason === 'unconfigured' ? 'unconfigured' : 'needed'))
    return () => {
      alive = false
    }
  }, [])

  const load = useCallback(async () => {
    try {
      setData(await getManagerOverview(viewOrg))
      setLoadError(false)
      setLocked(null)
    } catch (e) {
      if (e instanceof PlanInactiveError) setLocked(e.reason)
      else if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setLoadError(true)
    }
  }, [onAuthError, viewOrg])

  const allowed = can(me, 'manager.view')
  const closed = locked ?? (me?.org && !planOpen(me.org.state) ? me.org.state : null)
  useEffect(() => {
    if (!me || !allowed || (me.org && !planOpen(me.org.state))) return
    void load()
    const timer = window.setInterval(() => !document.hidden && void load(), REFRESH_MS)
    return () => window.clearInterval(timer)
  }, [me, allowed, load])

  const rows = useMemo(() => (data ? analyse(data) : []), [data])
  const months = useMemo(() => (data ? monthsOf(rows, data.periodStats, data.blocked) : []), [rows, data])
  const selectedMonth = months.find((m) => m.key === month) ?? months[months.length - 1] ?? null

  if (auth === 'needed' || auth === 'unconfigured') {
    return (
      <StaffSignIn
        title="ورود به داشبورد مدیریت"
        unconfigured={auth === 'unconfigured'}
        onSignedIn={(m) => {
          setMe(m)
          setAuth('ok')
        }}
        onExit={() => navigate('/request')}
      />
    )
  }
  if (!me) return <div className="grid min-h-dvh place-items-center bg-[#F3F2F0] text-[13px] text-mute">در حال بارگذاری…</div>

  const sections = SECTIONS.filter((s) => !s.permission || can(me, s.permission))

  return (
    <div className="min-h-dvh bg-[#F3F2F0]">
      <header className="sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex min-h-14 max-w-[1320px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 py-2">
          <div className="flex min-w-0 items-center gap-4">
            <Logo />
            <span className="hidden h-5 w-px bg-line sm:block" />
            <span className="hidden whitespace-nowrap text-[13px] font-bold text-navy md:inline">
              داشبورد مدیریت{me.org && <span className="font-medium text-mute"> · {me.org.name}</span>}
            </span>
            {allowed && !closed && (
              <nav className="flex max-w-full items-center gap-1 overflow-x-auto rounded-[10px] bg-paper p-1 text-[12.5px] font-medium" aria-label="بخش‌ها">
                {sections.map(({ key, label, to }) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => navigate(viewOrg != null ? `${to}?org=${viewOrg}` : to)}
                    aria-current={view === key ? 'page' : undefined}
                    className={cn('h-8 whitespace-nowrap rounded-[8px] px-3', view === key ? 'bg-white text-ink shadow-[0_1px_3px_rgba(48,52,52,.12)]' : 'text-mute hover:text-ink')}
                  >
                    {label}
                  </button>
                ))}
              </nav>
            )}
          </div>
          <div className="flex items-center gap-3 text-[12.5px] text-mute">
            {!me.org && data && data.organizations.length > 0 && (
              <select
                aria-label="سازمان"
                value={viewOrg ?? ''}
                onChange={(e) => {
                  setData(null)
                  setParams(e.target.value ? { org: e.target.value } : {})
                }}
                className="h-8 rounded-lg border border-line bg-white px-2 text-[12.5px] text-ink"
              >
                <option value="">همه سازمان‌ها</option>
                {data.organizations.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}
            {data && (
              <button type="button" onClick={() => void load()} className="hidden whitespace-nowrap rounded-lg border border-line px-2.5 py-1.5 hover:text-ink lg:inline" title="به‌روزرسانی">
                به‌روز: {formatTime(data.generatedAt)}
              </button>
            )}
            {can(me, 'dashboard') && (
              <button type="button" onClick={() => navigate('/admin')} className="h-8 whitespace-nowrap rounded-lg border border-line px-3 text-[12.5px] text-ink hover:bg-paper">
                پنل کارشناسان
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
        {allowed && !closed && data?.org && <PlanBanner plan={data.org} />}
        {allowed && closed ? (
          <PlanLocked plan={me.org} state={closed} />
        ) : !allowed ? (
          <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] text-mute">
            نقش شما ({ROLE_LABELS[me.role]}) به داشبورد مدیریت دسترسی ندارد.{' '}
            {can(me, 'dashboard') && (
              <button type="button" onClick={() => navigate('/admin')} className="text-brand">
                رفتن به پنل کارشناسان
              </button>
            )}
          </p>
        ) : !data ? (
          <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] text-mute">
            {loadError ? (
              <>
                داده‌ها بارگذاری نشد.{' '}
                <button type="button" onClick={() => void load()} className="text-brand">
                  تلاش دوباره
                </button>
              </>
            ) : (
              'در حال بارگذاری داده‌ها…'
            )}
          </p>
        ) : view === 'cycles' ? (
          <section className="max-w-[860px]">
            <PageHeader title="دوره‌های کنتورخوانی و هزینه‌ها" note="دوره هر نوع اشتراک و هزینه هر کنتورخوانی، برای برآورد صرفه‌جویی." />
            <ProgramSettings
              key={`${data.org?.id ?? 'all'}-${data.settings.updatedAt?.getTime() ?? 0}`}
              settings={data.settings}
              orgId={me.org ? undefined : viewOrg}
              types={[...new Set(data.subscribers.map((s) => s.type))]}
              canManage={can(me, 'program.manage')}
              onSaved={(settings) => setData((d) => (d ? { ...d, settings } : d))}
              onAuthError={onAuthError}
              onToast={showToast}
            />
          </section>
        ) : view === 'final' ? (
          <FinalPanel requests={data.finalRequests} canCreate={can(me, 'final.request')} onCreated={() => void load()} onAuthError={onAuthError} />
        ) : view === 'rule' ? (
          <RulePanel data={data} rows={rows} canEdit={can(me, 'settings.manage')} onToast={showToast} />
        ) : !selectedMonth ? (
          <p className="rounded-[14px] border border-line bg-white p-8 text-center text-[13px] leading-7 text-mute">
            هنوز کنتورخوانی تأییدشده‌ای نیست. وقتی کارشناسان نخستین کنتورخوانی‌ها را در پنل تأیید کنند، گزارش‌ها اینجا نمایش داده می‌شود.
          </p>
        ) : view === 'consumption' ? (
          <ConsumptionPanel data={data} rows={rows} months={months} month={selectedMonth} onMonth={setMonth} filter={filter} onFilter={setFilter} onToast={showToast} />
        ) : view === 'photos' ? (
          <PhotosPanel data={data} rows={rows} months={months} month={selectedMonth} onMonth={setMonth} filter={filter} onFilter={setFilter} onToast={showToast} />
        ) : (
          <OverviewPanel data={data} rows={rows} months={months} month={selectedMonth} onMonth={setMonth} filter={filter} onFilter={setFilter} onToast={showToast} />
        )}

        <p className="mt-8 text-center text-[11.5px] leading-6 text-mute">
          حریم خصوصی مشترکین: نشانی و شماره تماس در این داشبورد نیست و فقط کنتورخوانی‌های تأییدشده توسط کارشناسان نمایش داده می‌شود
          {data && <> · {toFa(data.readings.length)} کنتورخوانی تأییدشده</>}.
        </p>
      </main>

      {toast && (
        <div role="status" className="anim-rise fixed bottom-6 left-1/2 z-50 -translate-x-1/2 rounded-full bg-ink px-5 py-2.5 text-[13px] font-medium text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  )
}
