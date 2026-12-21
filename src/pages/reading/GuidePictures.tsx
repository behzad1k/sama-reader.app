/**
 * Pictures for the guides: what the subscriber actually does, drawn like the
 * live camera screen (rectangular viewfinder, orange box, «رفتن به مرحله بعد»)
 * so the guide needs only a line of text under each picture.
 */
import { useMemo } from 'react'
import { encodeNumericQr } from '@/lib/qrEncode'

const ORANGE = '#F36F21'
const GREEN = '#16856D'

/**
 * A meter as the camera sees it: round face, counter window (5 black drums, 2
 * red ones), QR sticker under it. `cx, cy`: centre; `s`: scale.
 */
function Meter({ cx, cy, s, qr }: { cx: number; cy: number; s: number; qr: boolean[][] }) {
  const digits = ['0', '1', '2', '3', '4']
  const qrSize = 22 * s
  const cell = qrSize / (qr.length + 4)
  const qx = cx - qrSize / 2
  const qy = cy + 6 * s
  return (
    <g>
      <circle cx={cx} cy={cy} r={46 * s} fill="#2b3a5e" />
      <circle cx={cx} cy={cy} r={41 * s} fill="#eef0f5" />
      <rect x={cx - 33 * s} y={cy - 20 * s} width={66 * s} height={17 * s} rx={2 * s} fill="#111518" />
      {[...digits, '5', '6'].map((d, i) => (
        <g key={i}>
          <rect x={cx - 31.5 * s + i * 9.2 * s} y={cy - 18.5 * s} width={8 * s} height={14 * s} rx={1 * s} fill={i >= 5 ? '#c0392b' : '#262c31'} />
          <text x={cx - 27.5 * s + i * 9.2 * s} y={cy - 7.6 * s} textAnchor="middle" fontSize={9.5 * s} fontWeight="700" fill="#fff" fontFamily="Arial, sans-serif">
            {d}
          </text>
        </g>
      ))}
      <rect x={qx} y={qy} width={qrSize} height={qrSize} fill="#fff" stroke="#cfd5e2" strokeWidth={0.6} />
      {qr.flatMap((row, r) => row.map((dark, c) => (dark ? <rect key={`${r}-${c}`} x={qx + (c + 2) * cell} y={qy + (r + 2) * cell} width={cell + 0.05} height={cell + 0.05} fill="#111518" /> : null)))}
    </g>
  )
}

function Badge({ x, y, ok }: { x: number; y: number; ok: boolean }) {
  return (
    <g>
      <circle cx={x} cy={y} r="11" fill={ok ? GREEN : '#C62828'} stroke="#fff" strokeWidth="2" />
      <path d={ok ? `M${x - 4.5} ${y} l3 3.2 l6 -6.4` : `M${x - 4} ${y - 4} l8 8 M${x + 4} ${y - 4} l-8 8`} stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </g>
  )
}

/**
 * The camera screen, right (`good`): the orange box sits on the black digits
 * and the QR sticker is in view. Wrong: the meter is far and off to the side,
 * the digits are not in the box.
 */
export function ViewfinderPicture({ good }: { good: boolean }) {
  const qr = useMemo(() => encodeNumericQr('2520000001'), [])
  const W = 150
  // The box stays where the camera puts it; the meter moves.
  const box = { x: 26, y: 50, w: 98, h: 32 }
  const meter = good ? { cx: 79, cy: 79, s: 1.33 } : { cx: 104, cy: 108, s: 0.72 }
  const id = good ? 'vf-good' : 'vf-bad'
  return (
    <svg viewBox={`0 0 ${W} ${W}`} className="block h-auto w-full" role="img" aria-label={good ? 'درست: ارقام کنتور داخل کادر نارنجی و QR Code در تصویر' : 'نادرست: ارقام کنتور بیرون از کادر نارنجی'}>
      <defs>
        <clipPath id={`${id}-clip`}>
          <rect width={W} height={W} rx="14" />
        </clipPath>
        <mask id={`${id}-mask`}>
          <rect width={W} height={W} fill="white" />
          <rect x={box.x} y={box.y} width={box.w} height={box.h} rx="3" fill="black" />
        </mask>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        <rect width={W} height={W} fill="#3d4148" />
        <rect y={W * 0.72} width={W} height={W * 0.28} fill="#4a4e55" />
        <Meter cx={meter.cx} cy={meter.cy} s={meter.s} qr={qr} />
        <rect width={W} height={W} fill="rgba(0,0,0,.42)" mask={`url(#${id}-mask)`} />
        <rect x={box.x} y={box.y} width={box.w} height={box.h} rx="3" fill="none" stroke={good ? GREEN : ORANGE} strokeWidth="3" />
        <g>
          <rect x={W / 2 - 34} y={box.y - 21} width="68" height="16" rx="8" fill={good ? GREEN : ORANGE} />
          <text x={W / 2} y={box.y - 9.5} textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff">
            ارقام کنتور اینجا
          </text>
        </g>
      </g>
      <rect width={W} height={W} rx="14" fill="none" stroke="#fff" strokeOpacity=".9" strokeWidth="3" />
      <Badge x={W - 16} y={16} ok={good} />
    </svg>
  )
}

/** «رفتن به مرحله بعد»: grey and filling while the camera checks, then orange — tap it. */
export function NextStepPicture() {
  return (
    <svg viewBox="0 0 150 96" className="block h-auto w-full" role="img" aria-label="وقتی دکمه «رفتن به مرحله بعد» نارنجی شد، آن را بزنید">
      <rect x="10" y="12" width="130" height="26" rx="7" fill="#E7E5E3" />
      <rect x="77" y="12" width="63" height="26" rx="7" fill="#16856D" fillOpacity=".25" />
      <text x="75" y="29" textAnchor="middle" fontSize="9.5" fill="#8C8784">
        در حال بررسی… ۳ از ۵
      </text>
      <path d="M75 44 v10 m-4 -4 l4 4 l4 -4" stroke="#B9B4B0" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="10" y="60" width="130" height="28" rx="7" fill={ORANGE} />
      <text x="68" y="78.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#fff">
        رفتن به مرحله بعد ←
      </text>
      <g transform="translate(128 72)">
        <circle r="9" fill="#fff" fillOpacity=".35" />
        <path d="M-2 -3 v10 l2.4 -2.4 l2 4.2 l1.8 -.9 l-2 -4.1 h3.3 z" fill="#fff" stroke="#303434" strokeWidth=".8" strokeLinejoin="round" />
      </g>
    </svg>
  )
}

/** Step 2: the black digits typed left to right (or the suggested number accepted), then submit. */
export function TypeDigitsPicture() {
  return (
    <svg viewBox="0 0 150 96" className="block h-auto w-full" role="img" aria-label="ارقام سیاه کنتور را از چپ به راست وارد کنید و ثبت کنید">
      {['0', '1', '2', '3', '4'].map((d, i) => (
        <g key={i}>
          <rect x={15 + i * 25} y="14" width="21" height="28" rx="5" fill="#fff" stroke={i === 4 ? ORANGE : '#E2DFDB'} strokeWidth={i === 4 ? 1.8 : 1.2} />
          <text x={25.5 + i * 25} y="34" textAnchor="middle" fontSize="15" fontWeight="700" fill="#303434" fontFamily="Arial, sans-serif">
            {d}
          </text>
        </g>
      ))}
      <path d="M18 50 h112 m-6 -4 l6 4 l-6 4" stroke="#B9B4B0" strokeWidth="1.4" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="10" y="60" width="130" height="28" rx="7" fill={ORANGE} />
      <text x="75" y="78.5" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="#fff">
        تأیید و ثبت کنتورخوانی
      </text>
    </svg>
  )
}
