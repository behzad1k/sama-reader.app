import { useState, type ReactNode } from 'react'
import { isConnectionError, renewLink, RenewError } from '@/data/store'
import type { LinkProblem } from '@/data/types'
import { reportError } from '@/lib/errorReport'
import { cn } from '@/lib/fa'
import { Button } from './components/Button'
import { PageShell } from './components/AppHeader'
import { CheckIcon, ClockIcon, LinkOffIcon, RotateCcwIcon, SmartphoneIcon, UserXIcon, WifiOffIcon } from './icons'

/** One centred message: icon, title, text and an optional action. */
function StatusCard({ icon, tone, title, children, action }: { icon: ReactNode; tone: 'brand' | 'danger' | 'navy'; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <PageShell>
      <main className="anim-rise flex flex-1 flex-col items-center justify-center px-6 pb-[calc(env(safe-area-inset-bottom)+24px)] text-center">
        <span
          className={cn(
            'grid h-16 w-16 place-items-center rounded-full',
            tone === 'brand' && 'bg-brand-50 text-brand',
            tone === 'danger' && 'bg-danger-50 text-danger',
            tone === 'navy' && 'bg-navy-50 text-navy',
          )}
        >
          {icon}
        </span>
        <h1 className="mt-5 text-[19px] font-bold leading-8 text-navy">{title}</h1>
        <div className="mt-2 max-w-[320px] text-[14px] leading-7 text-[#5B5F61]">{children}</div>
        {action && <div className="mt-7 w-full max-w-[320px]">{action}</div>}
      </main>
    </PageShell>
  )
}

/** /, /request or any address without a personal link. */
export function NoLinkPage() {
  return (
    <StatusCard icon={<SmartphoneIcon size={28} />} tone="navy" title="ثبت کنتورخوانی آب">
      برای ثبت کنتورخوانی، لینک اختصاصی‌ای را که برایتان پیامک شده است باز کنید.
    </StatusCard>
  )
}

/** The link can't be used: invalid, expired (with «درخواست لینک جدید»), its subscription is not defined, or its organization's plan doesn't allow readings now. */
export function LinkProblemPage({ problem, token, canRenew }: { problem: LinkProblem; token: string; canRenew: boolean }) {
  if (problem === 'subscription_not_found') {
    return (
      <StatusCard icon={<UserXIcon size={28} />} tone="danger" title="اشتراک تعریف نشده است">
        مشترک گرامی، شماره اشتراک واردشده در سامانه تعریف نشده است. لطفاً شماره اشتراک خود را بررسی کنید.
      </StatusCard>
    )
  }
  if (problem === 'expired') return <ExpiredLink token={token} canRenew={canRenew} />
  if (problem === 'unavailable') {
    return (
      <StatusCard icon={<ClockIcon size={28} />} tone="navy" title="کنتورخوانی هوشمند فعال نیست">
        مشترک گرامی، ثبت کنتورخوانی از این لینک در حال حاضر امکان‌پذیر نیست. کنتور شما طبق روال توسط مأمور قرائت می‌شود؛ برای اطلاعات بیشتر با شرکت آب و فاضلاب تماس بگیرید.
      </StatusCard>
    )
  }
  return (
    <StatusCard icon={<LinkOffIcon size={28} />} tone="danger" title="لینک نامعتبر است">
      این لینک معتبر نیست. لطفاً از آخرین لینکی که برایتان پیامک شده است استفاده کنید.
    </StatusCard>
  )
}

function ExpiredLink({ token, canRenew }: { token: string; canRenew: boolean }) {
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [message, setMessage] = useState<string | null>(null)

  const request = async () => {
    setState('sending')
    setMessage(null)
    try {
      await renewLink(token)
      setState('sent')
    } catch (e) {
      setState('error')
      if (e instanceof RenewError) {
        setMessage(
          e.reason === 'too_soon'
            ? 'لینک جدید به‌تازگی ارسال شده است. چند دقیقه بعد دوباره تلاش کنید.'
            : 'شماره همراهی برای این اشتراک ثبت نشده است. لطفاً با شرکت آب و فاضلاب تماس بگیرید.',
        )
      } else {
        if (!isConnectionError(e)) reportError('renew', e)
        setMessage('اتصال برقرار نشد. اینترنت را بررسی کنید و دوباره تلاش کنید.')
      }
    }
  }

  if (state === 'sent') {
    return (
      <StatusCard icon={<CheckIcon size={28} strokeWidth={2.6} />} tone="brand" title="لینک جدید ارسال شد">
        لینک جدید ثبت کنتورخوانی برای شما پیامک شد. لطفاً از همان لینک استفاده کنید.
      </StatusCard>
    )
  }
  return (
    <StatusCard
      icon={<ClockIcon size={28} />}
      tone="brand"
      title="مهلت لینک تمام شده است"
      action={
        canRenew || state !== 'idle' ? (
          <>
            <Button onClick={request} loading={state === 'sending'}>
              درخواست لینک جدید
            </Button>
            {message && (
              <p role="alert" className="mt-3 text-[13px] leading-6 text-danger">
                {message}
              </p>
            )}
          </>
        ) : undefined
      }
    >
      {canRenew
        ? 'مهلت استفاده از این لینک تمام شده است. لینک جدید را درخواست کنید تا برایتان پیامک شود.'
        : 'مهلت استفاده از این لینک تمام شده است. برای دریافت لینک جدید با شرکت آب و فاضلاب تماس بگیرید.'}
    </StatusCard>
  )
}

/** The link couldn't even be checked (offline / server unreachable). Nothing is lost; try again. */
export function OfflinePage({ onRetry }: { onRetry: () => void }) {
  return (
    <StatusCard
      icon={<WifiOffIcon size={28} />}
      tone="navy"
      title="اتصال اینترنت برقرار نیست"
      action={
        <Button onClick={onRetry} icon={<RotateCcwIcon size={18} />}>
          تلاش دوباره
        </Button>
      }
    >
      اینترنت گوشی را بررسی کنید و دوباره تلاش کنید.
    </StatusCard>
  )
}
