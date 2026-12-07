import type { ReactNode } from 'react'
import { formatDate, formatTime, toFa } from '@/lib/fa'
import type { SubmitReadingResult } from '@/data/types'
import { PageShell } from './components/AppHeader'

/**
 * Success page after «تأیید و ثبت کنتورخوانی» (client brief §9): subscription
 * number, final reading, date and time, tracking code. Also shown when the
 * link is opened again after this period's reading was submitted.
 */
export function SuccessPage({ receipt, alreadySubmitted = false }: { receipt: SubmitReadingResult; alreadySubmitted?: boolean }) {
  return (
    <PageShell>
      <main className="anim-rise flex flex-1 flex-col px-5 pb-[calc(env(safe-area-inset-bottom)+20px)] pt-6">
        <div className="flex flex-col items-center text-center">
          <svg viewBox="0 0 76 76" className="h-[72px] w-[72px]" aria-hidden="true">
            <circle cx="38" cy="38" r="33" fill="#E3F2EE" stroke="#16856D" strokeWidth="2.5" className="draw-circle" />
            <path d="M25 39.5 34 48 52 29" fill="none" stroke="#16856D" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" className="draw-check" />
          </svg>
          <h1 className="mt-4 text-[19px] font-bold leading-8 text-navy">کنتورخوانی شما با موفقیت ثبت شد.</h1>
          <p className="mt-2 max-w-[330px] text-[13.5px] leading-7 text-[#4A5054]">
            {alreadySubmitted
              ? 'مشترک گرامی، کنتورخوانی این دوره قبلاً در سامانه ثبت شده است. از همکاری شما سپاسگزاریم.'
              : 'مشترک گرامی، اطلاعات کنتورخوانی شما با موفقیت در سامانه ثبت شد. از همکاری شما سپاسگزاریم.'}
          </p>
        </div>

        <dl className="mt-6 rounded-[16px] border border-line bg-white px-4 text-[13.5px]">
          <Row label="شماره اشتراک">
            <span dir="ltr" className="num tracking-[0.06em]">
              {toFa(receipt.subscriptionId)}
            </span>
          </Row>
          <Row label="عدد نهایی کنتور">
            <span dir="ltr" className="num text-[20px] font-bold tracking-[0.16em] text-ink">
              {toFa(receipt.reading)}
            </span>
            <span className="ms-1.5 text-[12px] font-normal text-mute">متر مکعب</span>
          </Row>
          <Row label="تاریخ و ساعت ثبت">
            {formatDate(receipt.submittedAt)} <span className="num text-mute">· {formatTime(receipt.submittedAt)}</span>
          </Row>
          <Row label="کد پیگیری">
            <span dir="ltr" className="num select-all font-semibold text-brand">
              {toFa(receipt.trackingCode)}
            </span>
          </Row>
        </dl>
        <p className="mt-3 text-center text-[12px] text-mute">کد پیگیری را برای پیگیری‌های بعدی نگه دارید.</p>
      </main>
    </PageShell>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-[54px] items-center justify-between gap-3 border-b border-line py-2.5 last:border-b-0">
      <dt className="shrink-0 text-mute">{label}</dt>
      <dd className="text-end font-medium text-ink">{children}</dd>
    </div>
  )
}
