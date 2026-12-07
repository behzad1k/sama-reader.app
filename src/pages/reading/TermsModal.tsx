import { useEffect, useRef } from 'react'
import { Button } from './components/Button'
import { XIcon } from './icons'
import { TERMS_INTRO, TERMS_SECTIONS, TERMS_VERSION } from './terms'

type Props = {
  open: boolean
  onClose: () => void
  onAccept: () => void
}

/** Bottom sheet (dialog on wider screens) with the self-reading terms (design's `S1`). */
export function TermsModal({ open, onClose, onAccept }: Props) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const returnFocusRef = useRef<Element | null>(null)

  useEffect(() => {
    if (!open) return
    returnFocusRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    dialogRef.current?.focus()

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      // Keep Tab focus inside the dialog.
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = dialogRef.current.querySelectorAll<HTMLElement>('button, [href], [tabindex]:not([tabindex="-1"])')
        if (!focusable.length) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKey)
      ;(returnFocusRef.current as HTMLElement | null)?.focus?.()
    }
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <div className="anim-fade absolute inset-0 bg-ink-950/55" onClick={onClose} aria-hidden="true" />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="terms-title"
        tabIndex={-1}
        className="sheet-up relative flex max-h-[88dvh] w-full max-w-[460px] flex-col rounded-t-[18px] bg-white outline-none sm:rounded-[18px]"
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2 id="terms-title" className="text-[17px] font-bold text-ink">
              شرایط و قوانین خوداظهاری کنتور
            </h2>
            <p className="mt-0.5 text-[11.5px] text-mute">نسخه {TERMS_VERSION}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="grid h-10 w-10 place-items-center rounded-full text-ink hover:bg-paper"
          >
            <XIcon size={20} />
          </button>
        </div>

        <div className="overflow-y-auto overscroll-contain px-5 py-4">
          <p className="text-[13.5px] font-medium leading-7 text-ink">{TERMS_INTRO}</p>
          {TERMS_SECTIONS.map((section) => (
            <section key={section.title} className="mt-5">
              <h3 className="text-[14px] font-bold text-ink">{section.title}</h3>
              <ul className="mt-2 space-y-2">
                {section.items.map((item) => (
                  <li key={item} className="flex gap-2.5 text-[13px] leading-[1.95] text-[#4A4E50]">
                    <span className="mt-[11px] h-1 w-1 shrink-0 rounded-full bg-brand" />
                    {item}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <div className="border-t border-line px-5 pb-[calc(env(safe-area-inset-bottom)+14px)] pt-3">
          <Button onClick={onAccept}>خواندم و موافقم</Button>
        </div>
      </div>
    </div>
  )
}
