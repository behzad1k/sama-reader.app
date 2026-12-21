/** Organizations (manager accounts): how their plan state is named and shown. */
import type { OrgPlan, OrgState } from '@/data/types'

export const ORG_STATE_LABELS: Record<OrgState, string> = {
  active: 'فعال',
  not_started: 'هنوز شروع نشده',
  expired: 'اعتبار تمام شده',
  limit_reached: 'سهمیه کنتورخوانی تمام شده',
  suspended: 'غیرفعال',
}

export const ORG_STATE_TONES: Record<OrgState, string> = {
  active: 'bg-[#EAF5F1] text-success',
  not_started: 'bg-navy-50 text-navy',
  expired: 'bg-danger-50 text-danger',
  limit_reached: 'bg-amber-50 text-[#8A5A06]',
  suspended: 'bg-paper text-mute',
}

const DAY = 864e5

/** Whole days left until `endsAt` (0 once it has passed). */
export const daysLeft = (plan: Pick<OrgPlan, 'endsAt'>, now = Date.now()) => Math.max(0, Math.ceil((plan.endsAt.getTime() - now) / DAY))

/** Share of the plan's time used, 0..1. */
export function timeUsed(plan: Pick<OrgPlan, 'startsAt' | 'endsAt'>, now = Date.now()) {
  const total = plan.endsAt.getTime() - plan.startsAt.getTime()
  return total > 0 ? Math.min(1, Math.max(0, (now - plan.startsAt.getTime()) / total)) : 1
}

/** Share of the reading limit used, 0..1 (null = no limit). */
export const readingsShare = (plan: Pick<OrgPlan, 'readingLimit' | 'readingsUsed'>) =>
  plan.readingLimit == null ? null : plan.readingLimit === 0 ? 1 : Math.min(1, plan.readingsUsed / plan.readingLimit)

/** The plan is nearly over: under 10% of its time or of its readings left. */
export const planRunningOut = (plan: OrgPlan) => plan.state === 'active' && (timeUsed(plan) >= 0.9 || (readingsShare(plan) ?? 0) >= 0.9)

/** Plan lengths offered when creating or extending an account. */
export const PLAN_PRESETS: { label: string; days: number }[] = [
  { label: '۱ سال', days: 365 },
  { label: '۶ ماه', days: 182 },
  { label: '۳ ماه', days: 91 },
  { label: '۱ ماه', days: 30 },
  { label: '۱ هفته', days: 7 },
]
