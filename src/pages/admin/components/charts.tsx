/**
 * Small, dependency-free charts for the dashboard. Thin columns (≤ 24px,
 * 4px rounded data end, square at the baseline), hairline grid, values in
 * text colours, a tooltip on hover/focus, and a table-equivalent title on
 * every mark. Colours (validated for colour-vision deficiency on white):
 * brand orange and blue for categories; status colours only for status.
 */
import { useState, type ReactNode } from 'react'
import { cn, formatNumber } from '@/lib/fa'

export const CHART = {
  primary: '#d4591a',
  secondary: '#3b5ba5',
  approved: '#16856d',
  pending: '#9a9ea0',
  rejected: '#b42318',
  grid: '#eeecea',
} as const

/** A clean axis maximum (1, 2, 4, 5 × 10ⁿ, at least 2) at or above `max`, so the half-way tick is whole too. */
function niceMax(max: number): number {
  if (max <= 2) return 2
  const p = 10 ** Math.floor(Math.log10(max))
  for (const m of [1, 2, 4, 5, 10]) if (m * p >= max) return m * p
  return 10 * p
}

export type Column = { key: string; label: string; value: number; tip?: string }

/**
 * Single-series column chart (no legend: the card title names it). `max` fixes
 * the axis top (e.g. 100 for a percentage); `reference` draws a dashed target line.
 */
export function ColumnChart({
  data,
  color = CHART.primary,
  height = 180,
  unit = '',
  labelEvery = 1,
  max,
  reference,
}: {
  data: Column[]
  color?: string
  height?: number
  unit?: string
  labelEvery?: number
  max?: number
  reference?: { value: number; label: string }
}) {
  const [hover, setHover] = useState<number | null>(null)
  const top = max ?? niceMax(Math.max(0, reference?.value ?? 0, ...data.map((d) => d.value)))
  const ticks = [top, top / 2, 0]
  if (!data.length) return <EmptyChart height={height} />
  return (
    <div className="flex gap-2" dir="ltr">
      <div className="flex flex-col justify-between pb-6 text-end text-[11px] text-mute" style={{ height }}>
        {ticks.map((t) => (
          <span key={t} className="num leading-none">
            {formatNumber(Math.round(t * 10) / 10)}
          </span>
        ))}
      </div>
      <div className="relative min-w-0 flex-1">
        <div className="absolute inset-x-0 top-0" style={{ height: height - 24 }}>
          {ticks.map((t, i) => (
            <div key={t} className="absolute inset-x-0 h-px" style={{ top: `${(i / 2) * 100}%`, background: CHART.grid }} />
          ))}
          {reference && (
            <div className="absolute inset-x-0 z-[1] border-t-[1.5px] border-dashed border-ink/55" style={{ top: `${(1 - reference.value / top) * 100}%` }}>
              <span className="absolute -top-[18px] right-0 rounded bg-white/90 px-1 text-[10.5px] font-semibold text-ink" dir="rtl">
                {reference.label}
              </span>
            </div>
          )}
        </div>
        <div className="relative flex items-end gap-[2px]" style={{ height: height - 24 }}>
          {data.map((d, i) => (
            <div
              key={d.key}
              tabIndex={0}
              role="img"
              aria-label={`${d.label}: ${formatNumber(d.value)}${unit}`}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              className="relative flex h-full min-w-0 flex-1 items-end justify-center outline-none"
            >
              <div
                className="w-full max-w-[24px] rounded-t-[4px] transition-opacity"
                style={{ height: `${(d.value / top) * 100}%`, minHeight: d.value > 0 ? 2 : 0, background: color, opacity: hover === null || hover === i ? 1 : 0.45 }}
              />
              {hover === i && (
                <div className="pointer-events-none absolute bottom-full z-10 mb-1 whitespace-nowrap rounded-lg bg-ink px-2.5 py-1.5 text-[11.5px] text-white shadow-lg" dir="rtl">
                  <p className="font-semibold">{d.label}</p>
                  <p className="num">{d.tip ?? `${formatNumber(d.value)}${unit}`}</p>
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex h-5 gap-[2px]">
          {data.map((d, i) => (
            <span key={d.key} className="num min-w-0 flex-1 truncate text-center text-[10.5px] text-mute">
              {i % labelEvery === 0 ? d.label : ''}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

function EmptyChart({ height }: { height: number }) {
  return (
    <div className="grid place-items-center rounded-[10px] bg-paper text-[12.5px] text-mute" style={{ height }}>
      داده‌ای برای نمایش نیست
    </div>
  )
}

export type Segment = { key: string; label: string; value: number; color: string }

/** One whole split into parts, with a legend (label, count, share) under it. */
export function SegmentedBar({ segments, legend = true }: { segments: Segment[]; legend?: boolean }) {
  const total = segments.reduce((a, s) => a + s.value, 0)
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-paper">
        {total > 0 &&
          segments
            .filter((s) => s.value > 0)
            .map((s) => (
              <div key={s.key} title={`${s.label}: ${formatNumber(s.value)}`} className="h-full first:rounded-s-full last:rounded-e-full" style={{ width: `${(s.value / total) * 100}%`, background: s.color }} />
            ))}
      </div>
      {legend && (
        <ul className="mt-3 grid gap-1.5 text-[12.5px]">
          {segments.map((s) => (
            <li key={s.key} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-ink">
                <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: s.color }} />
                {s.label}
              </span>
              <span className="num text-mute">
                {formatNumber(s.value)}
                {total > 0 && <span className="ms-1.5 text-[11.5px]">({formatNumber(Math.round((s.value / total) * 100))}٪)</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** A thin bar for a value inside a table cell (share of the column's largest value). */
export function InlineBar({ value, max, color = CHART.primary }: { value: number; max: number; color?: string }) {
  return (
    <div className="h-1.5 w-full min-w-[60px] rounded-full bg-paper">
      <div className="h-full rounded-full" style={{ width: `${max > 0 ? Math.max(2, (value / max) * 100) : 0}%`, background: color }} />
    </div>
  )
}

/** A dashboard card: title, optional note and action, content. */
export function Card({ title, note, action, children, className }: { title: string; note?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-[14px] border border-line bg-white p-4', className)}>
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[14px] font-bold text-ink">{title}</h3>
          {note && <p className="mt-0.5 text-[12px] leading-5 text-mute">{note}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  )
}

/** A headline figure. */
export function StatTile({ label, value, sub, tone }: { label: string; value: string; sub?: ReactNode; tone?: 'danger' | 'warn' | 'success' }) {
  return (
    <div className="rounded-[14px] border border-line bg-white px-4 py-3">
      <p className="flex items-center gap-1.5 text-[12px] text-mute">
        {tone && <span className={cn('h-2 w-2 rounded-full', tone === 'danger' && 'bg-danger', tone === 'warn' && 'bg-amber', tone === 'success' && 'bg-success')} />}
        {label}
      </p>
      <p className="num mt-1 text-[24px] font-bold leading-tight text-ink">{value}</p>
      {sub && <p className="mt-0.5 text-[11.5px] text-mute">{sub}</p>}
    </div>
  )
}
