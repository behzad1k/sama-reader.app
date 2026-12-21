import { useEffect, useRef, type ReactNode } from 'react'
import { Logo } from '@/components/Logo'
import { Button } from './components/Button'
import { NextStepPicture, TypeDigitsPicture, ViewfinderPicture } from './GuidePictures'
import {
  ArrowRightIcon,
  ChevronDownIcon,
  FocusIcon,
  HandIcon,
  SunIcon,
  TriangleAlertIcon,
} from './icons'

const STEP_NUMBERS = ['۱', '۲', '۳']

/** Picture-first steps: what the subscriber actually does, one short line each. */
const STEPS: { picture: ReactNode; text: string }[] = [
  { picture: <ViewfinderPicture good />, text: 'کادر نارنجی را روی ارقام کنتور بگذارید؛ QR کنتور هم در تصویر باشد.' },
  { picture: <NextStepPicture />, text: 'وقتی دکمه نارنجی شد، «رفتن به مرحله بعد» را بزنید.' },
  { picture: <TypeDigitsPicture />, text: 'ارقام سیاه را وارد کنید و ثبت کنید.' },
]

const PHOTO_TIPS: { icon: ReactNode; text: string }[] = [
  { icon: <SunIcon size={17} />, text: 'نور کافی' },
  { icon: <HandIcon size={17} />, text: 'گوشی ثابت' },
  { icon: <FocusIcon size={17} />, text: 'شیشه تمیز' },
  { icon: <TriangleAlertIcon size={17} />, text: 'بدون انعکاس' },
]

const FAQ: { q: string; a: string }[] = [
  {
    q: 'مرورگر اجازه دوربین را نمی‌دهد. چه کنم؟',
    a: 'آیفون: Settings ← Safari ← Camera را روی «Allow» بگذارید، یا در Safari روی «aA» کنار نشانی صفحه بزنید و از Website Settings دوربین را مجاز کنید. اندروید: در Chrome روی نماد کنار نشانی صفحه بزنید ← Permissions ← Camera ← Allow. سپس صفحه را دوباره باز کنید. اگر پیوند را داخل تلگرام یا برنامه دیگری باز کرده‌اید، آن را در Safari یا Chrome باز کنید.',
  },
  {
    q: 'کدام ارقام کنتور را باید وارد کنم؟',
    a: 'فقط ارقام سیاه (۴ یا ۵ رقم). ارقام قرمز و عقربه‌ها لازم نیستند.',
  },
  {
    q: 'عدد جدید از کنتورخوانی قبلی کمتر است.',
    a: 'معمولاً یعنی یکی از ارقام اشتباه وارد شده است؛ دوباره با کنتور مقایسه کنید. اگر کنتور تعویض شده یا از صفر شروع شده، گزینه مربوط را تیک بزنید و ثبت کنید.',
  },
  {
    q: 'یکی از ارقام بین دو عدد مانده است.',
    a: 'عدد کوچک‌تر را وارد کنید. مثلاً اگر رقم آخر بین ۴ و ۵ است، ۴ را وارد کنید.',
  },
  {
    q: 'بعد از ثبت، اشتباه را دیدم.',
    a: 'کنتورخوانی ثبت‌شده در سامانه قابل ویرایش نیست. پیش از صدور قبض، با شماره پشتیبانی شرکت آب و فاضلاب تماس بگیرید و کد پیگیری را اعلام کنید.',
  },
  {
    q: 'اگر در مهلت ثبت نکنم چه می‌شود؟',
    a: 'قبض بر اساس کنتورخوانی مأمور یا برآورد مصرف صادر می‌شود.',
  },
  {
    q: 'عکس من کجا استفاده می‌شود؟',
    a: 'فقط برای ثبت و بررسی درستی همین کنتورخوانی. موقعیت مکانی شما دریافت نمی‌شود و امکان انتخاب عکس از گالری وجود ندارد.',
  },
]

/** Full-screen "how to submit a reading" guide, opened via `#guide` (design's `e1`). */
export function HelpGuide({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    ref.current?.focus()
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-title"
      className="anim-fade fixed inset-0 z-50 overflow-y-auto bg-paper outline-none sm:bg-[#F1EFED] sm:py-6"
    >
      <div className="mx-auto min-h-full w-full max-w-[460px] bg-paper sm:min-h-0 sm:rounded-[20px] sm:border sm:border-line">
        <header className="sticky top-0 z-10 bg-paper/90 pt-[env(safe-area-inset-top)] backdrop-blur-md">
          <div className="flex h-14 items-center justify-between px-5">
            <button
              type="button"
              onClick={onClose}
              className="-ms-2 inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2 text-[14px] font-medium text-ink hover:bg-ink/5"
            >
              <ArrowRightIcon size={19} /> بازگشت
            </button>
            <Logo />
          </div>
        </header>

        <main className="px-5 pb-[calc(env(safe-area-inset-bottom)+28px)] pt-3">
          <h1 id="help-title" className="text-[24px] font-bold text-ink">
            راهنمای ثبت کنتورخوانی
          </h1>
          <p className="mt-1.5 text-[14px] leading-7 text-[#5B5F61]">کمتر از یک دقیقه.</p>

          <section className="mt-6" aria-labelledby="h-steps">
            <h2 id="h-steps" className="text-[16px] font-bold text-ink">
              مراحل کار
            </h2>
            <ol className="mt-3 grid gap-3">
              {STEPS.map((step, i) => (
                <li key={step.text} className="grid grid-cols-[120px_1fr] items-center gap-3.5 rounded-[14px] border border-line bg-white p-3">
                  <div className="overflow-hidden rounded-[12px] bg-paper p-1.5">{step.picture}</div>
                  <p className="text-[14px] font-semibold leading-7 text-ink">
                    <span className="num me-1 text-brand">{STEP_NUMBERS[i]}.</span> {step.text}
                  </p>
                </li>
              ))}
            </ol>
          </section>

          <section className="mt-7" aria-labelledby="h-digits">
            <h2 id="h-digits" className="text-[16px] font-bold text-ink">
              کدام ارقام را بخوانم؟
            </h2>
            <div className="mt-3 rounded-[14px] border border-line bg-white p-4">
              <MeterDiagram />
              <p className="mt-3 text-center text-[13px] leading-7 text-[#5B5F61]">فقط ارقام سیاه؛ قرمزها و عقربه‌ها لازم نیستند.</p>
            </div>
          </section>

          <section className="mt-7" aria-labelledby="h-tips">
            <h2 id="h-tips" className="text-[16px] font-bold text-ink">
              برای یک عکس خوب
            </h2>
            <ul className="mt-3 grid grid-cols-4 gap-2">
              {PHOTO_TIPS.map((tip) => (
                <li key={tip.text} className="flex flex-col items-center gap-1.5 rounded-[12px] border border-line bg-white px-1 py-3 text-center text-[12px] font-medium text-ink">
                  <span className="text-brand">{tip.icon}</span>
                  {tip.text}
                </li>
              ))}
            </ul>
          </section>

          <section className="mt-7" aria-labelledby="h-faq">
            <h2 id="h-faq" className="text-[16px] font-bold text-ink">
              پرسش‌های رایج
            </h2>
            <div className="mt-3 overflow-hidden rounded-[14px] border border-line bg-white">
              {FAQ.map((item) => (
                <details key={item.q} className="group border-b border-line last:border-b-0">
                  <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-semibold text-ink [&::-webkit-details-marker]:hidden">
                    {item.q}
                    <ChevronDownIcon size={18} className="shrink-0 text-mute transition-transform group-open:rotate-180" />
                  </summary>
                  <p className="px-4 pb-4 text-[13px] leading-[1.95] text-[#5B5F61]">{item.a}</p>
                </details>
              ))}
            </div>
          </section>

          <div className="mt-8">
            <Button onClick={onClose}>متوجه شدم، برگردیم</Button>
          </div>
        </main>
      </div>
    </div>
  )
}

/** Illustration of a meter face: read the boxed digits, ignore the small dials (design's `qv`). */
function MeterDiagram() {
  return (
    <svg
      viewBox="0 0 340 230"
      className="mx-auto block h-auto w-full max-w-[300px]"
      role="img"
      aria-label="نمای کنتور: ارقام داخل پنجره اصلی را بخوانید، عقربه‌های کوچک لازم نیستند"
    >
      <circle cx="160" cy="112" r="100" fill="#F4F3F0" stroke="#C9B68A" strokeWidth="10" />
      <rect x="82" y="62" width="156" height="40" rx="4" fill="#fff" stroke="#303434" strokeWidth="2.5" />
      {['0', '1', '2', '3', '4'].map((digit, i) => (
        <g key={i}>
          <rect x={88 + i * 29.5} y="67" width="25" height="30" rx="3" fill="#ECEAE6" />
          <text
            x={100.5 + i * 29.5}
            y="90"
            textAnchor="middle"
            fontSize="22"
            fontWeight="700"
            fill="#303434"
            fontFamily="Liberation Sans, Arial, sans-serif"
          >
            {digit}
          </text>
        </g>
      ))}
      <text x="250" y="104" fontSize="14" fill="#303434" fontFamily="Arial, sans-serif">
        m³
      </text>
      <rect x="77" y="57" width="166" height="50" rx="8" fill="none" stroke="#F36F21" strokeWidth="3" strokeDasharray="7 5" />
      {[
        [118, 160],
        [160, 172],
        [202, 160],
      ].map(([cx, cy], i) => (
        <g key={i} opacity=".45">
          <circle cx={cx} cy={cy} r="17" fill="#fff" stroke="#9A9692" strokeWidth="1.5" />
          <path d={`M${cx} ${cy} L${cx + 6} ${cy - 11}`} stroke="#D33" strokeWidth="3" strokeLinecap="round" />
        </g>
      ))}
      <g stroke="#9A9692" strokeWidth="2.5" strokeLinecap="round" opacity=".8">
        <path d="M244 182 l12 12 M256 182 l-12 12" />
      </g>
      <text x="160" y="40" textAnchor="middle" fontSize="13" fontWeight="700" fill="#D4591A">
        این ارقام را بخوانید
      </text>
      <path d="M160 44 v9" stroke="#D4591A" strokeWidth="2" />
      <text x="268" y="214" textAnchor="middle" direction="rtl" fontSize="12" fill="#7E8284">
        عقربه‌ها لازم نیستند
      </text>
      <path d="M256 196 l10 8" stroke="#9A9692" strokeWidth="1.2" />
    </svg>
  )
}
