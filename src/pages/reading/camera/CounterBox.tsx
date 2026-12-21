/**
 * The counter guide box from yooz-mobile's scan screen (its `GuideBox`):
 * drag to move, drag the corner handle to resize; everything outside it is
 * dimmed. The automatic reading only reads what is inside this box.
 * Coordinates are CSS pixels of the viewfinder.
 */
import { useRef, type PointerEvent as ReactPointerEvent } from 'react'
import { clamp, type Rect, type Size } from '@/scan/geometry'

export const MIN_BOX = { width: 60, height: 22 }

/** Keeps `r` inside `bounds` and at least MIN_BOX big. */
export function fitInside(r: Rect, bounds: Size): Rect {
  const width = clamp(r.width, MIN_BOX.width, bounds.width)
  const height = clamp(r.height, MIN_BOX.height, bounds.height)
  return { width, height, x: clamp(r.x, 0, bounds.width - width), y: clamp(r.y, 0, bounds.height - height) }
}

export function CounterBox({
  rect,
  bounds,
  color,
  chip,
  label,
  pulse = false,
  onChange,
}: {
  rect: Rect
  bounds: Size
  color: string
  /**
   * A suggested number, drawn as a small tappable bar above the box (below it
   * when there is no room); null hides it.
   */
  chip?: { text: string; label: string; onPress: () => void } | null
  /** A tag on the box's edge naming what goes in it (null hides it). */
  label?: string | null
  /** Breathe the box's border, to draw the eye to it. */
  pulse?: boolean
  onChange: (r: Rect) => void
}) {
  const drag = useRef<{ kind: 'move' | 'resize'; x: number; y: number; start: Rect } | null>(null)

  const begin = (kind: 'move' | 'resize') => (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { kind, x: e.clientX, y: e.clientY, start: rect }
  }
  const move = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    const s = d.start
    const next = d.kind === 'move' ? { ...s, x: s.x + dx, y: s.y + dy } : { ...s, width: s.width + dx, height: s.height + dy }
    onChange(fitInside(next, bounds))
  }
  const end = () => {
    drag.current = null
  }

  const dim = 'rgba(0,0,0,0.45)'
  const pane = (style: React.CSSProperties) => <div className="pointer-events-none absolute" style={{ background: dim, ...style }} />

  return (
    <div dir="ltr" className="absolute inset-0 z-[5] touch-none">
      {pane({ left: 0, right: 0, top: 0, height: rect.y })}
      {pane({ left: 0, right: 0, top: rect.y + rect.height, bottom: 0 })}
      {pane({ left: 0, width: rect.x, top: rect.y, height: rect.height })}
      {pane({ left: rect.x + rect.width, right: 0, top: rect.y, height: rect.height })}
      {chip ? (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={chip.onPress}
          aria-label={chip.label}
          className="anim-fade absolute z-[6] inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full bg-success px-3 text-white shadow-[0_4px_14px_rgba(0,0,0,.35)] active:scale-95"
          style={{
            left: Math.min(Math.max(4, rect.x + rect.width / 2 - 60), Math.max(4, bounds.width - 124)),
            top: rect.y >= 40 ? rect.y - 38 : Math.min(bounds.height - 36, rect.y + rect.height + 6),
          }}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M20 6 9 17l-5-5" />
          </svg>
          <span className="num text-[15px] font-bold tracking-[0.12em]">{chip.text}</span>
        </button>
      ) : null}
      {label && !chip && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute z-[6] whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-bold text-white shadow-[0_2px_8px_rgba(0,0,0,.35)]"
          style={{
            background: color,
            left: rect.x + rect.width / 2,
            top: rect.y >= 30 ? rect.y - 28 : rect.y + rect.height + 6,
            transform: 'translateX(-50%)',
          }}
          dir="rtl"
        >
          {label} ↓
        </span>
      )}
      <div
        role="presentation"
        onPointerDown={begin('move')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className={`absolute cursor-move rounded transition-[border-color] duration-300 ${pulse ? 'anim-box-pulse' : ''}`}
        style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height, border: `3px solid ${color}` }}
      />
      <div
        role="presentation"
        aria-label="تغییر اندازه کادر"
        onPointerDown={begin('resize')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        className="absolute h-[22px] w-[22px] cursor-nwse-resize rounded-full border-2 border-white transition-[background-color] duration-300"
        style={{ left: rect.x + rect.width - 11, top: rect.y + rect.height - 11, background: color }}
      />
    </div>
  )
}
