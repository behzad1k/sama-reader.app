import type { ReactNode } from 'react'
import { toFa } from '@/lib/fa'
import type { Subscription } from '@/data/types'
import { maskSubscriptionId } from './reading'

/** Compact summary of the looked-up subscription (design's `i1`): number, address, previous reading. */
export function SubscriptionCard({ subscription, onChange }: { subscription: Subscription; onChange?: () => void }) {
  return (
    <section aria-label="اطلاعات اشتراک" className="rounded-[14px] border border-line bg-white px-4 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-baseline gap-2">
          <span className="text-[12px] text-mute">اشتراک</span>
          <span dir="ltr" className="num text-[17px] font-semibold leading-none tracking-[0.08em] text-ink">
            {toFa(maskSubscriptionId(subscription.id))}
          </span>
        </p>
        <div className="flex items-center gap-1.5">
          {subscription.type && (
            <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11.5px] font-semibold text-brand">{subscription.type}</span>
          )}
          {onChange && (
            <button type="button" onClick={onChange} className="h-8 rounded-lg px-2 text-[12.5px] font-medium text-brand hover:bg-brand-50">
              تغییر
            </button>
          )}
        </div>
      </div>
      <dl className="mt-1.5 border-t border-line pt-1">
        {subscription.address && <Row label="نشانی" value={subscription.address} />}
        {subscription.previousReading != null && (
          <Row
            label="کنتورخوانی قبلی"
            value={
              <span dir="ltr" className="num tracking-[0.08em]">
                {toFa(subscription.previousReading)}
              </span>
            }
          />
        )}
      </dl>
    </section>
  )
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start gap-3 py-1">
      <dt className="w-[64px] shrink-0 text-[12px] leading-6 text-mute">{label}</dt>
      <dd className="min-w-0 flex-1 text-[13px] font-medium leading-6 text-ink">{value}</dd>
    </div>
  )
}
