import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/fa'
import { Spinner } from '../icons'

const VARIANTS = {
  primary:
    'bg-brand text-white hover:bg-brand-700 active:bg-brand-700 disabled:bg-[#D9D5D1] disabled:text-white/90 shadow-[0_1px_0_rgba(255,255,255,.12)_inset,0_10px_22px_-12px_rgba(212,89,26,.7)] disabled:shadow-none',
  secondary:
    'bg-white text-ink border border-line hover:border-[#D4D0CC] hover:bg-[#FCFBFA] active:bg-paper disabled:text-mute',
  ghost: 'bg-transparent text-brand hover:bg-brand-50 active:bg-brand-100 disabled:text-mute',
  inverse: 'bg-white text-ink hover:bg-white/90 active:bg-white/80 disabled:bg-white/40',
} as const

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof VARIANTS
  /** Shows a spinner in place of the icon and disables the button. */
  loading?: boolean
  icon?: ReactNode
  /** Full width (default). */
  block?: boolean
}

/** The design's main button (`Oe`). */
export function Button({
  variant = 'primary',
  loading = false,
  icon,
  block = true,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(
        'relative inline-flex h-[54px] select-none items-center justify-center gap-2.5 rounded-[11px] px-5 text-[15px] font-semibold tracking-[-0.005em] transition-[background-color,border-color,color,transform] duration-150 active:scale-[.985] disabled:cursor-not-allowed disabled:active:scale-100',
        block && 'w-full',
        VARIANTS[variant],
        className,
      )}
      {...rest}
    >
      {loading ? <Spinner className="h-[18px] w-[18px]" /> : icon}
      <span>{children}</span>
    </button>
  )
}
