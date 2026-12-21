/**
 * An organization's plan on its manager dashboard: how long the account runs
 * and how many of its readings are used (a strip on every page), and the page
 * shown instead of the dashboard once it is not running.
 */
import { faDate } from '@/data/periods'
import type { OrgPlan, OrgState } from '@/data/types'
import { cn, formatNumber, toFa } from '@/lib/fa'
import { daysLeft, ORG_STATE_LABELS, ORG_STATE_TONES, planRunningOut, readingsShare, timeUsed } from '@/pages/admin/lib/orgs'

export function PlanBanner({ plan }: { plan: OrgPlan }) {
  const time = timeUsed(plan)
  const reads = readingsShare(plan)
  const warn = planRunningOut(plan) || plan.state === 'limit_reached'
  return (
    <section
      aria-label="اعتبار حساب"
      className={cn('mb-5 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-[14px] border bg-white px-4 py-3', warn ? 'border-amber/40 bg-amber-50/50' : 'border-line')}
    >
      <div className="min-w-0">
        <p className="text-[11.5px] text-mute">حساب مدیریتی</p>
        <p className="flex items-center gap-2 text-[14px] font-bold text-ink">
          {plan.name}
          <span className={cn('rounded-full px-2 py-0.5 text-[11px] font-semibold', ORG_STATE_TONES[plan.state])}>{ORG_STATE_LABELS[plan.state]}</span>
        </p>
      </div>
      <Bar label="اعتبار" value={`${toFa(daysLeft(plan))} روز مانده · تا ${faDate(plan.endsAt)}`} share={time} warn={time >= 0.9} />
      <Bar
        label="کنتورخوانی‌ها"
        value={plan.readingLimit == null ? `${formatNumber(plan.readingsUsed)} · بدون سقف` : `${formatNumber(plan.readingsUsed)} از ${formatNumber(plan.readingLimit)}`}
        share={reads}
        warn={(reads ?? 0) >= 0.9}
      />
      {warn && (
        <p className="basis-full text-[12px] leading-6 text-[#8A5A06]">
          {plan.state === 'limit_reached'
            ? 'سهمیه کنتورخوانی این حساب تمام شده است و کنتورخوانی جدید از مشترکین پذیرفته نمی‌شود. برای افزایش سهمیه با پشتیبانی یوز تماس بگیرید.'
            : 'اعتبار این حساب رو به پایان است. برای تمدید با پشتیبانی یوز تماس بگیرید.'}
        </p>
      )}
    </section>
  )
}

function Bar({ label, value, share, warn }: { label: string; value: string; share: number | null; warn: boolean }) {
  return (
    <div className="min-w-[200px] flex-1">
      <div className="flex items-baseline justify-between gap-2 text-[12px]">
        <span className="text-mute">{label}</span>
        <span className="num font-medium text-ink">{value}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
        {share != null && <div className={cn('h-full rounded-full', warn ? 'bg-danger' : 'bg-success')} style={{ width: `${Math.round(share * 100)}%` }} />}
      </div>
    </div>
  )
}

const LOCKED_TEXT: Partial<Record<OrgState, string>> = {
  expired: 'اعتبار حساب مدیریتی شما به پایان رسیده است. گزارش‌ها و داده‌ها محفوظ است و پس از تمدید دوباره در دسترس خواهد بود.',
  not_started: 'حساب مدیریتی شما هنوز شروع نشده است.',
  suspended: 'حساب مدیریتی شما غیرفعال شده است.',
}

/** The dashboard is closed: the plan expired, has not started yet, or was suspended. */
export function PlanLocked({ plan, state }: { plan: OrgPlan | null; state: OrgState }) {
  return (
    <section className="mx-auto mt-10 max-w-[520px] rounded-[16px] border border-line bg-white p-6 text-center">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-paper text-[22px]" aria-hidden="true">
        🔒
      </span>
      <h1 className="mt-3 text-[17px] font-bold text-ink">{plan?.name ?? 'حساب مدیریتی'}</h1>
      <p className="mt-2 text-[13px] leading-7 text-[#4A5054]">{LOCKED_TEXT[state] ?? LOCKED_TEXT.suspended}</p>
      {plan && (
        <p className="num mt-3 rounded-[10px] bg-paper px-3 py-2 text-[12.5px] text-mute">
          {state === 'not_started' ? `شروع اعتبار: ${faDate(plan.startsAt)}` : `بازه اعتبار: ${faDate(plan.startsAt)} تا ${faDate(plan.endsAt)}`}
        </p>
      )}
      <p className="mt-4 text-[12.5px] text-mute">برای تمدید یا فعال‌سازی با پشتیبانی یوز تماس بگیرید.</p>
    </section>
  )
}
