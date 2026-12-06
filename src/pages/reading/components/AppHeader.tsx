import type { ReactNode } from 'react'
import { Logo } from '@/components/Logo'
import { CircleHelpIcon, LayoutDashboardIcon } from '../icons'

type HeaderActions = {
  onHelp?: () => void
  onOpenAdmin?: () => void
}

/** Sticky header with the demo banner, logo, guide and admin buttons (design's `Rf`). */
export function AppHeader({ onHelp, onOpenAdmin }: HeaderActions) {
  return (
    <header className="z-20 shrink-0 bg-paper pt-[env(safe-area-inset-top)]">
      <div className="flex h-12 items-center justify-between gap-2 px-5">
        <Logo compact />
        <div className="-me-2 flex items-center">
          {onHelp && (
            <button
              type="button"
              onClick={onHelp}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] px-2 text-[13.5px] font-medium text-ink hover:bg-ink/5"
            >
              <CircleHelpIcon size={18} className="text-brand" /> راهنما
            </button>
          )}
          {onOpenAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              aria-label="پنل شرکت آب"
              title="پنل شرکت آب"
              className="grid h-10 w-10 place-items-center rounded-[10px] text-ink hover:bg-ink/5"
            >
              <LayoutDashboardIcon size={19} />
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

/**
 * The phone-width card the whole subscriber app sits in (design's `Qv`).
 * Exactly one screen tall: screens are laid out to fit without scrolling.
 */
export function PageFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto flex h-dvh w-full max-w-[460px] flex-col overflow-hidden bg-paper sm:h-[min(900px,calc(100dvh-48px))] sm:rounded-[20px] sm:border sm:border-line sm:shadow-[0_30px_80px_-40px_rgba(48,52,52,.35)]">
      {children}
    </div>
  )
}

/** Page background + frame + header around a screen. */
export function PageShell({ children, onHelp, onOpenAdmin }: HeaderActions & { children: ReactNode }) {
  return (
    <div className="h-dvh overflow-hidden bg-paper sm:bg-[#F1EFED] sm:py-6">
      <PageFrame>
        <AppHeader onHelp={onHelp} onOpenAdmin={onOpenAdmin} />
        {/* Scrolls only on very small screens (or behind the on-screen keyboard). */}
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden">{children}</div>
      </PageFrame>
    </div>
  )
}
