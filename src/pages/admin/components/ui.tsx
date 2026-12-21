/** Form pieces shared by the panel's pages (subscribers, users, settings). */
import { useEffect, type ReactNode } from 'react'
import { cn } from '@/lib/fa'
import { XIcon } from '../icons'

export const inputClass =
  'h-10 w-full rounded-[10px] border border-line bg-white px-3 text-[13.5px] text-ink outline-none focus:border-brand disabled:bg-paper disabled:text-mute'

export function Field({ label, hint, children, className }: { label: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <label className={cn('block', className)}>
      <span className="mb-1.5 block text-[12.5px] font-semibold text-ink">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[11.5px] leading-5 text-mute">{hint}</span>}
    </label>
  )
}

export function PrimaryButton({ children, disabled, busy, type = 'button', onClick, className }: { children: ReactNode; disabled?: boolean; busy?: boolean; type?: 'button' | 'submit'; onClick?: () => void; className?: string }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || busy}
      className={cn('inline-flex h-10 items-center justify-center gap-1.5 rounded-[10px] bg-brand px-4 text-[13px] font-semibold text-white hover:bg-brand-700 disabled:opacity-45', className)}
    >
      {busy ? 'در حال ذخیره…' : children}
    </button>
  )
}

export function SecondaryButton({ children, onClick, disabled, className }: { children: ReactNode; onClick?: () => void; disabled?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={cn('inline-flex h-10 items-center justify-center rounded-[10px] border border-line bg-white px-4 text-[13px] font-medium text-ink hover:bg-paper disabled:opacity-45', className)}>
      {children}
    </button>
  )
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null
  return (
    <p role="alert" className="rounded-[10px] bg-danger-50 px-3 py-2 text-[12.5px] leading-6 text-danger">
      {children}
    </p>
  )
}

/** A centred dialog; Escape or the backdrop closes it. */
export function Modal({ title, onClose, children, width = 520 }: { title: string; onClose: () => void; children: ReactNode; width?: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-ink/40 p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title} className="anim-rise w-full rounded-[16px] bg-white p-5 shadow-xl" style={{ maxWidth: width }}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-[16px] font-bold text-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label="بستن" className="grid h-8 w-8 place-items-center rounded-lg text-mute hover:bg-paper hover:text-ink">
            <XIcon size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function PageHeader({ title, note, action }: { title: string; note?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-[18px] font-bold text-ink">{title}</h1>
        {note && <p className="mt-0.5 text-[12.5px] leading-6 text-mute">{note}</p>}
      </div>
      {action}
    </div>
  )
}
