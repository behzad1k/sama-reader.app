import { useMemo, type ReactNode } from 'react'
import { encodeNumericQr } from '@/lib/qrEncode'
import { Button } from './components/Button'
import { ArrowLeftIcon, CameraIcon, FocusIcon, QrCodeIcon, SparklesIcon, SunIcon } from './icons'

/**
 * The guide popup shown when the personal link opens, before the camera starts
 * (client brief §2): what to photograph (digits inside the orange box, the QR
 * code visible), camera access, three tips, and «ورود به قرائت هوشمند» — which
 * starts the rear camera (the browser asks for permission then).
 * White, brand orange and navy; fits a phone screen without scrolling.
 */
export function IntroGuide({ onStart }: { onStart: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-navy/55 backdrop-blur-[2px] sm:items-center sm:p-6" role="dialog" aria-modal="true" aria-labelledby="intro-title">
      <section className="anim-rise flex max-h-dvh w-full max-w-[460px] flex-col overflow-y-auto rounded-t-[24px] bg-white px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-5 shadow-2xl sm:rounded-[24px]">
        <h1 id="intro-title" className="text-[20px] font-bold leading-8 text-navy">
          مشترک گرامی
        </h1>
        <p className="mt-0.5 text-[13.5px] leading-6 text-[#4A5054]">برای ثبت قرائت کنتور آب، لطفاً از کنتور خود طبق راهنمای زیر عکس بگیرید.</p>

        <div className="mt-3 overflow-hidden rounded-[16px] bg-navy-50">
          <MeterIllustration />
        </div>
        <ul className="mt-2.5 space-y-1.5 text-[12.5px] leading-5 text-ink">
          <li className="flex items-center gap-2">
            <span className="h-3.5 w-5 shrink-0 rounded-[3px] border-[2.5px] border-[#F36F21]" aria-hidden="true" />
            ارقام کنتور باید داخل کادر نارنجی قرار بگیرند.
          </li>
          <li className="flex items-center gap-2">
            <QrCodeIcon size={18} className="shrink-0 text-navy" />
            QR Code کنتور باید در تصویر قابل مشاهده و شناسایی باشد.
          </li>
        </ul>

        <div className="mt-3 flex items-start gap-3 rounded-[14px] border border-line px-3.5 py-2.5">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-brand-50 text-brand">
            <CameraIcon size={19} />
          </span>
          <div>
            <h2 className="text-[13.5px] font-bold text-navy">دسترسی به دوربین</h2>
            <p className="mt-0.5 text-[12.5px] leading-5 text-[#4A5054]">برای ادامه، روی گزینه «مجاز» یا Allow کلیک کنید و دسترسی به دوربین را به سامانه بدهید.</p>
          </div>
        </div>

        <ul className="mt-3 grid grid-cols-3 gap-2 text-center text-[11.5px] leading-5 text-[#4A5054]">
          <Tip icon={<FocusIcon size={18} />} n="۱">مطمئن شوید کنتور در دسترس است.</Tip>
          <Tip icon={<SparklesIcon size={18} />} n="۲">شیشه کنتور و لنز دوربین تمیز باشند.</Tip>
          <Tip icon={<SunIcon size={18} />} n="۳">نور محیط کافی باشد.</Tip>
        </ul>

        <Button onClick={onStart} className="mt-4 shrink-0 text-[15.5px]">
          <span className="inline-flex items-center gap-2.5">
            ورود به قرائت هوشمند
            <ArrowLeftIcon size={20} strokeWidth={2.4} />
          </span>
        </Button>
      </section>
    </div>
  )
}

function Tip({ icon, n, children }: { icon: ReactNode; n: string; children: ReactNode }) {
  return (
    <li className="flex flex-col items-center gap-1 rounded-[12px] bg-paper px-1.5 py-2">
      <span className="relative grid h-8 w-8 place-items-center rounded-full bg-white text-navy shadow-[0_1px_2px_rgba(30,43,79,.12)]">
        {icon}
        <span className="num absolute -end-1 -top-1 grid h-4 w-4 place-items-center rounded-full bg-brand text-[9.5px] font-bold text-white">{n}</span>
      </span>
      {children}
    </li>
  )
}

/** A clean meter: counter digits framed by the orange box, and its QR sticker marked separately. */
function MeterIllustration() {
  const qr = useMemo(() => encodeNumericQr('2520000001'), [])
  const qrSize = 50
  const quiet = 2
  const cell = qrSize / (qr.length + quiet * 2)
  const digits = ['0', '1', '2', '3', '4', '5', '7']
  return (
    <svg viewBox="0 0 320 150" className="block h-auto w-full" role="img" aria-label="نمونه عکس کنتور: ارقام داخل کادر نارنجی و QR Code قابل مشاهده">
      <defs>
        <radialGradient id="face" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e8ebf2" />
        </radialGradient>
      </defs>
      {/* Pipe and meter body */}
      <rect x="0" y="86" width="320" height="22" fill="#c9cfdd" />
      <circle cx="128" cy="78" r="66" fill="#1e2b4f" />
      <circle cx="128" cy="78" r="58" fill="url(#face)" />
      <text x="128" y="45" textAnchor="middle" fontSize="7" fill="#5a6378" fontFamily="system-ui, sans-serif">
        m³ · CLASS B
      </text>
      {/* Counter window: black drums and red decimals */}
      <rect x="84" y="60" width="88" height="24" rx="3" fill="#111518" />
      {digits.map((d, i) => (
        <g key={i}>
          <rect x={86 + i * 12.2} y="62" width="10.6" height="20" rx="1.5" fill={i >= 5 ? '#b3261e' : '#20262b'} />
          <text x={91.3 + i * 12.2} y="77" textAnchor="middle" fontSize="13" fontWeight="700" fill="#ffffff" fontFamily="Arial, sans-serif">
            {d}
          </text>
        </g>
      ))}
      {/* The orange box, exactly around the digits */}
      <rect x="78" y="54" width="100" height="36" rx="5" fill="none" stroke="#F36F21" strokeWidth="3" />
      <circle cx="150" cy="108" r="8" fill="#ffffff" stroke="#9aa3b8" strokeWidth="1.2" />
      <path d="M150 108 L150 101" stroke="#c21d1d" strokeWidth="1.6" strokeLinecap="round" />
      {/* Caption: digits */}
      <path d="M128 54 L128 30" stroke="#F36F21" strokeWidth="1.2" strokeDasharray="2 2" />
      <rect x="92" y="14" width="72" height="17" rx="8.5" fill="#F36F21" />
      <text x="128" y="26" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff">
        ارقام کنتور
      </text>
      {/* QR sticker on the meter, marked separately */}
      <g transform="translate(234 46)">
        <rect x="-7" y="-7" width={qrSize + 14} height={qrSize + 14} rx="6" fill="none" stroke="#1e2b4f" strokeWidth="1.6" strokeDasharray="4 3" />
        <rect width={qrSize} height={qrSize} rx="2" fill="#ffffff" stroke="#d6dbe7" />
        {qr.flatMap((row, r) =>
          row.map((dark, c) => (dark ? <rect key={`${r}-${c}`} x={(c + quiet) * cell} y={(r + quiet) * cell} width={cell + 0.05} height={cell + 0.05} fill="#111518" /> : null)),
        )}
        <rect x="-1" y={qrSize + 12} width={qrSize + 2} height="17" rx="8.5" fill="#1e2b4f" />
        <text x={qrSize / 2} y={qrSize + 24} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff" fontFamily="system-ui, sans-serif">
          QR Code
        </text>
      </g>
    </svg>
  )
}
