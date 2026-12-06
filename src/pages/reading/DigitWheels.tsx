import { useEffect, useRef, type ClipboardEvent, type KeyboardEvent } from 'react'
import { cn, toEn, toFa } from '@/lib/fa'

type Props = {
  /** One character per counter digit; a space is an empty cell. */
  value: string
  editable?: boolean
  /** The recognised reading; digits that differ from it are outlined. */
  original?: string
  onChange?: (value: string) => void
  /** Cell to focus when `focusSignal` changes. */
  autoFocusIndex?: number
  focusSignal?: number
}

/** The meter's digit drums: read-only wheels, or one input per digit when editing (design's `h1`). */
export function DigitWheels({ value, editable = false, original, onChange, autoFocusIndex, focusSignal }: Props) {
  const inputs = useRef<Array<HTMLInputElement | null>>([])
  const cells = value.split('')

  useEffect(() => {
    if (editable && autoFocusIndex !== undefined) inputs.current[autoFocusIndex]?.focus()
  }, [editable, autoFocusIndex, focusSignal])

  const setCell = (index: number, digit: string) => {
    const next = cells.slice()
    next[index] = digit
    onChange?.(next.join(''))
  }

  const focusCell = (index: number) => {
    const input = inputs.current[Math.max(0, Math.min(cells.length - 1, index))]
    input?.focus()
    input?.select()
  }

  /** Writes `digits` starting at `index` and moves focus past them. */
  const fillFrom = (index: number, digits: string) => {
    const next = cells.slice()
    let i = index
    for (const d of digits) {
      if (i >= next.length) break
      next[i++] = d
    }
    onChange?.(next.join(''))
    focusCell(Math.min(i, cells.length - 1))
  }

  const handleInput = (index: number, text: string) => {
    const digits = toEn(text).replace(/\D/g, '')
    if (!digits) return
    if (digits.length > 1) return fillFrom(index, digits)
    setCell(index, digits)
    navigator.vibrate?.(5)
    if (index < cells.length - 1) focusCell(index + 1)
    else inputs.current[index]?.blur()
  }

  const handleKeyDown = (index: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      e.preventDefault()
      if (cells[index] !== ' ') setCell(index, ' ')
      else if (index > 0) {
        setCell(index - 1, ' ')
        focusCell(index - 1)
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault()
      focusCell(index - 1)
    } else if (e.key === 'ArrowRight') {
      e.preventDefault()
      focusCell(index + 1)
    }
  }

  const handlePaste = (index: number, e: ClipboardEvent<HTMLInputElement>) => {
    const digits = toEn(e.clipboardData.getData('text')).replace(/\D/g, '')
    if (!digits) return
    e.preventDefault()
    fillFrom(digits.length >= cells.length ? 0 : index, digits)
  }

  return (
    <div
      dir="ltr"
      className="flex justify-center gap-1.5"
      role={editable ? 'group' : undefined}
      aria-label={editable ? 'ارقام کنتور' : `عدد کنتور ${toFa(value)}`}
    >
      {cells.map((cell, i) => {
        const changed = !!original && cell !== ' ' && original[i] !== cell
        const empty = cell === ' '
        const base = cn(
          'num relative h-[64px] w-[46px] rounded-[9px] text-center text-[32px] font-semibold leading-none outline-none transition-[box-shadow,background-color]',
          empty ? 'bg-white text-ink ring-2 ring-line' : 'bg-[#111518] text-white',
          changed && 'ring-2 ring-brand',
        )
        return editable ? (
          <input
            key={i}
            ref={(el) => {
              inputs.current[i] = el
            }}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            enterKeyHint={i === cells.length - 1 ? 'done' : 'next'}
            aria-label={`رقم ${toFa(i + 1)} از ${toFa(cells.length)}`}
            value={empty ? '' : toFa(cell)}
            onFocus={(e) => e.currentTarget.select()}
            // Typing over a selected digit may leave the old one in the field; drop it.
            onChange={(e) => handleInput(i, e.target.value.replace(toFa(cell), '') || e.target.value)}
            onKeyDown={(e) => handleKeyDown(i, e)}
            onPaste={(e) => handlePaste(i, e)}
            className={cn(base, 'caret-transparent focus:bg-white focus:text-ink focus:ring-[3px] focus:ring-brand')}
          />
        ) : (
          <span key={i} className={cn(base, 'wheel grid place-items-center overflow-hidden')}>
            {toFa(cell)}
          </span>
        )
      })}
    </div>
  )
}
