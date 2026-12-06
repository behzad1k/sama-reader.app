import type { SubmissionStatus } from '@/data/types'
import { cn } from '@/lib/fa'
import { FLAGS, STATUS_LABELS, type Flag } from '../lib/readings'

export function FlagBadge({ flag }: { flag: Flag }) {
  const { label, tone } = FLAGS[flag]
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center whitespace-nowrap rounded-md px-1.5 py-0.5 text-[11px] font-semibold',
        tone === 'danger' && 'bg-danger-50 text-danger',
        tone === 'warn' && 'bg-amber-50 text-[#8A5A06]',
        tone === 'brand' && 'bg-brand-50 text-[#A9460F]',
      )}
    >
      {label}
    </span>
  )
}

const STATUS_STYLES: Record<SubmissionStatus, { cls: string; dot: string }> = {
  pending: { cls: 'bg-paper text-ink', dot: 'bg-mute' },
  approved: { cls: 'bg-[#EAF5F1] text-success', dot: 'bg-success' },
  rejected: { cls: 'bg-danger-50 text-danger', dot: 'bg-danger' },
}

export function StatusBadge({ status }: { status: SubmissionStatus }) {
  const style = STATUS_STYLES[status]
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-semibold',
        style.cls,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', style.dot)} />
      {STATUS_LABELS[status]}
    </span>
  )
}
