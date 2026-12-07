import { useMemo, type ReactNode } from 'react'
import { encodeNumericQr } from '@/lib/qrEncode'
import { Button } from './components/Button'
import { ArrowLeftIcon, CameraIcon, FocusIcon, QrCodeIcon, SparklesIcon, SunIcon } from './icons'

/**
 * The guide popup shown when the personal link opens, before the camera starts
 * (client brief §2): what to photograph (digits inside the orange box, the QR
 * code visible), camera access, three tips, and «ورود به کنتورخوانی هوشمند» — which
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
        <p className="mt-0.5 text-[13.5px] leading-6 text-[#4A5054]">برای ثبت کنتورخوانی آب، لطفاً از کنتور خود بر پایه راهنمای زیر عکس بگیرید.</p>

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
            ورود به کنتورخوانی هوشمند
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
  const qrSize = 34
  const quiet = 2
  const cell = qrSize / (qr.length + quiet * 2)
  const digits = ['0', '1', '2', '3', '4', '5', '7']
  // The QR sticker sits on the meter face, under the counter window.
  const qrX = 160 - qrSize / 2
  const qrY = 86
  return (
    <svg viewBox="0 0 320 172" className="block h-auto w-full" role="img" aria-label="نمونه عکس کنتور: ارقام داخل کادر نارنجی و QR Code زیر آن قابل مشاهده">
      <defs>
        <radialGradient id="face" cx="50%" cy="40%" r="60%">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e8ebf2" />
        </radialGradient>
      </defs>
      {/* Pipe and meter body */}
      <rect x="0" y="98" width="320" height="22" fill="#c9cfdd" />
      <circle cx="160" cy="86" r="80" fill="#1e2b4f" />
      <circle cx="160" cy="86" r="72" fill="url(#face)" />
      <text x="160" y="34" textAnchor="middle" fontSize="7" fill="#5a6378" fontFamily="system-ui, sans-serif">
        m³ · CLASS B
      </text>
      {/* Counter window: black drums and red decimals */}
      <rect x="116" y="44" width="88" height="24" rx="3" fill="#111518" />
      {digits.map((d, i) => (
        <g key={i}>
          <rect x={118 + i * 12.2} y="46" width="10.6" height="20" rx="1.5" fill={i >= 5 ? '#b3261e' : '#20262b'} />
          <text x={123.3 + i * 12.2} y="61" textAnchor="middle" fontSize="13" fontWeight="700" fill="#ffffff" fontFamily="Arial, sans-serif">
            {d}
          </text>
        </g>
      ))}
      {/* The orange box, exactly around the digits */}
      <rect x="110" y="38" width="100" height="36" rx="5" fill="none" stroke="#F36F21" strokeWidth="3" />
      {/* Small dial */}
      <circle cx="116" cy="112" r="8" fill="#ffffff" stroke="#9aa3b8" strokeWidth="1.2" />
      <path d="M116 112 L116 105" stroke="#c21d1d" strokeWidth="1.6" strokeLinecap="round" />
      {/* QR sticker under the counter, marked separately */}
      <rect x={qrX - 5} y={qrY - 5} width={qrSize + 10} height={qrSize + 10} rx="5" fill="none" stroke="#1e2b4f" strokeWidth="1.5" strokeDasharray="4 3" />
      <rect x={qrX} y={qrY} width={qrSize} height={qrSize} rx="2" fill="#ffffff" stroke="#d6dbe7" />
      {qr.flatMap((row, r) =>
        row.map((dark, c) =>
          dark ? <rect key={`${r}-${c}`} x={qrX + (c + quiet) * cell} y={qrY + (r + quiet) * cell} width={cell + 0.05} height={cell + 0.05} fill="#111518" /> : null,
        ),
      )}
      {/* Captions: digits on the left, QR Code on the right */}
      <path d="M110 56 L84 56" stroke="#F36F21" strokeWidth="1.2" strokeDasharray="2 2" />
      <rect x="10" y="47.5" width="74" height="17" rx="8.5" fill="#F36F21" />
      <text x="47" y="59.5" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff">
        ارقام کنتور
      </text>
      <path d={`M${qrX + qrSize + 5} ${qrY + qrSize / 2} L240 ${qrY + qrSize / 2}`} stroke="#1e2b4f" strokeWidth="1.2" strokeDasharray="2 2" />
      <rect x="240" y={qrY + qrSize / 2 - 8.5} width="68" height="17" rx="8.5" fill="#1e2b4f" />
      <text x="274" y={qrY + qrSize / 2 + 3.5} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#ffffff" fontFamily="system-ui, sans-serif">
        QR Code
      </text>
    </svg>
  )
}
