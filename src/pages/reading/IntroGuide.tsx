import type { ReactNode } from 'react'
import { Button } from './components/Button'
import { NextStepPicture, ViewfinderPicture } from './GuidePictures'
import { ArrowLeftIcon, CameraIcon } from './icons'

/**
 * The guide popup shown when the personal link opens, before the camera starts:
 * pictures of what to do, one line each — the orange box on the black digits
 * (right / wrong, since people tried to fit the meter to the viewfinder
 * instead), the QR sticker in view, then «رفتن به مرحله بعد» once it turns
 * orange. «ورود به کنتورخوانی هوشمند» starts the rear camera (the browser asks
 * for permission then). Fits a phone screen without scrolling.
 */
export function IntroGuide({ onStart }: { onStart: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-navy/55 backdrop-blur-[2px] sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <section className="anim-rise flex max-h-dvh w-full max-w-[460px] flex-col overflow-y-auto rounded-t-[24px] bg-white px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-5 shadow-2xl sm:rounded-[24px]">
        <h1 id="intro-title" className="text-[19px] font-bold leading-8 text-navy">
          کنتورخوانی در ۲ قدم
        </h1>

        <p className="mt-2 text-[13px] font-semibold leading-6 text-navy">
          <span className="num me-1 text-brand">۱.</span>
          کادر نارنجی را روی ارقام کنتور بگذارید.
        </p>
        <div className="mt-2 grid grid-cols-2 gap-2.5">
          <Picture caption="کادر نارنجی روی ارقام" tone="ok">
            <ViewfinderPicture good />
          </Picture>
          <Picture caption="ارقام بیرون از کادر" tone="bad">
            <ViewfinderPicture good={false} />
          </Picture>
        </div>
        <p className="mt-2 text-center text-[12.5px] leading-5 text-[#4A5054]">QR کنتور هم باید در تصویر دیده شود.</p>

        <div className="mt-3 grid grid-cols-[1fr_1.1fr] items-center gap-3 rounded-[14px] bg-paper px-3 py-2.5">
          <p className="text-[13px] font-semibold leading-6 text-navy">
            <span className="num me-1 text-brand">۲.</span>
            وقتی دکمه نارنجی شد، آن را بزنید.
          </p>
          <NextStepPicture />
        </div>

        <p className="mt-3 flex items-center gap-2 text-[12px] leading-5 text-mute">
          <CameraIcon size={16} className="shrink-0 text-brand" />
          اگر مرورگر پرسید، اجازه دوربین (Allow) را بدهید.
        </p>

        <Button onClick={onStart} className="mt-3 shrink-0 text-[15.5px]">
          <span className="inline-flex items-center gap-2.5">
            ورود به کنتورخوانی هوشمند
            <ArrowLeftIcon size={20} strokeWidth={2.4} />
          </span>
        </Button>
      </section>
    </div>
  )
}

function Picture({ caption, tone, children }: { caption: string; tone: 'ok' | 'bad'; children: ReactNode }) {
  return (
    <figure className="flex flex-col items-center gap-1.5">
      {children}
      <figcaption className={tone === 'ok' ? 'text-[12.5px] font-semibold text-success' : 'text-[12.5px] font-semibold text-danger'}>
        {tone === 'ok' ? '✓' : '✗'} {caption}
      </figcaption>
    </figure>
  )
}
