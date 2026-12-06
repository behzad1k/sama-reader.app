import mark from '@/assets/brand/yooz-mark.png'
import wordmark from '@/assets/brand/yooz-wordmark.png'
import { cn } from '@/lib/fa'

/** YOOZ mark + "YOOZMETERS" wordmark, as in the designs' header. */
export function Logo({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div dir="ltr" className={cn('inline-flex items-center gap-2', className)} role="img" aria-label="YOOZ Meters — یوز">
      <img src={mark} alt="" className={compact ? 'h-[30px] w-auto' : 'h-[34px] w-auto'} />
      <img src={wordmark} alt="" className={compact ? 'h-[10px] w-auto' : 'h-[11px] w-auto'} />
    </div>
  )
}
