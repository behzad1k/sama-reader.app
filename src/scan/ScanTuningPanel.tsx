/**
 * TESTING ONLY — the model adjustments from yooz-mobile's scan screen:
 * switch each model on/off, step its confidence level, set the scan time,
 * and watch each model's live read, its top 3 and the final candidates.
 *
 * Self-contained: delete this file and its one <ScanTuningPanel /> usage in
 * the camera to remove it. The settings it writes (settings.ts) keep their
 * defaults without it.
 */
import { useState } from 'react'
import { cn, toFa } from '@/lib/fa'
import { MODEL_IDS, type ModelId } from './acceptance'
import { useScanModels } from './models'
import { MODEL_LABEL } from './recognize'
import { DURATION_MAX, DURATION_MIN, resetScanSettings, setDuration, setModelOn, stepThreshold, useScanSettings } from './settings'
import { SHARPNESS_THRESHOLD } from './sharpness'
import type { LiveScan, ScanStatus } from './useLiveScan'

const pct = (v: number) => `${Math.round(v * 100)}%`

const STATUS_TEXT: Record<ScanStatus, string> = {
  loading: 'در حال آماده‌سازی مدل‌ها…',
  noModel: 'دست‌کم یک مدل را روشن کنید',
  searching: 'ارقام شمارنده را داخل کادر قرار دهید',
  blurry: 'خیلی نزدیک یا تار است',
  reading: 'در حال خواندن…',
  done: 'برنده انتخاب شد',
  unclear: 'هیچ خوانشی از حد اطمینان عبور نکرد',
}

export function ScanTuningPanel({ scan, className }: { scan?: LiveScan; className?: string }) {
  const [open, setOpen] = useState(false)
  const settings = useScanSettings()
  const { state } = useScanModels(open)
  const [durationText, setDurationText] = useState(String(settings.durationSec))

  const commitDuration = () => {
    const n = Number(durationText)
    if (Number.isFinite(n) && n > 0) setDuration(n)
    setDurationText(String(Math.min(DURATION_MAX, Math.max(DURATION_MIN, Math.round(n) || settings.durationSec))))
  }

  const winner = scan?.result?.winner ?? null

  const modelRow = (model: ModelId) => {
    const failed = state[model] === 'failed'
    const on = settings.models[model] && !failed
    const read = scan?.lastReads[model]
    const level = settings.thresholds[model]
    const passes = read != null && read.confidence >= level
    const value = failed
      ? 'بارگذاری نشد'
      : !on
        ? 'خاموش'
        : state[model] === 'loading' || state[model] === 'idle'
          ? 'در حال بارگذاری…'
          : read === undefined
            ? '–'
            : read === null
              ? 'عددی نیست'
              : `${read.value} · ${pct(read.confidence)}`
    const tops = scan?.tops[model] ?? []
    return (
      <div key={model} className="flex items-center gap-3 py-2">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={MODEL_LABEL[model]}
          disabled={failed}
          onClick={() => setModelOn(model, !settings.models[model])}
          className={cn(
            'relative h-6 w-10 shrink-0 rounded-full transition-colors disabled:opacity-40',
            on ? 'bg-brand' : 'bg-line',
          )}
        >
          <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', on ? 'start-[18px]' : 'start-0.5')} />
        </button>
        <div className="min-w-0 flex-1">
          <p dir="ltr" className="text-end text-[13px] font-semibold text-ink">
            {MODEL_LABEL[model]}
            {model === 'tesseract' ? <span className="font-normal text-mute"> (ML Kit slot)</span> : null}
          </p>
          <p dir="ltr" className={cn('num text-end text-[12px]', passes ? 'text-success' : 'text-mute')}>
            {value}
          </p>
          {on && tops.length > 0 ? (
            <p dir="ltr" className="num text-end text-[11.5px] text-mute">
              top: {tops.map((r) => `${r.value} ${pct(r.confidence)}`).join(' · ')}
            </p>
          ) : null}
        </div>
        <div dir="ltr" className={cn('flex items-center gap-1.5', !on && 'opacity-40')}>
          <button type="button" disabled={!on} onClick={() => stepThreshold(model, -1)} className="grid h-7 w-7 place-items-center rounded-full border border-line bg-paper text-[15px] font-semibold text-ink">
            −
          </button>
          <span className="num w-11 text-center text-[13px] font-semibold text-ink">≥{pct(level)}</span>
          <button type="button" disabled={!on} onClick={() => stepThreshold(model, 1)} className="grid h-7 w-7 place-items-center rounded-full border border-line bg-paper text-[15px] font-semibold text-ink">
            +
          </button>
        </div>
      </div>
    )
  }

  return (
    <section className={cn('rounded-[14px] border border-dashed border-amber/50 bg-amber-50', className)} aria-label="تنظیمات مدل‌ها">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between gap-2 px-4 py-3 text-start">
        <span className="text-[13px] font-semibold text-[#6B4A06]">تنظیمات مدل‌ها (فقط برای آزمایش)</span>
        <span className="text-[12px] text-amber">{open ? 'بستن' : 'باز کردن'}</span>
      </button>

      {open ? (
        <div className="space-y-3 border-t border-amber/30 px-4 pb-4 pt-2">
          {scan ? (
            <div className="space-y-1.5 text-[12.5px] text-ink">
              <p>
                وضعیت: <span className="font-semibold">{STATUS_TEXT[scan.status]}</span>
                {scan.status === 'reading' ? <span className="num"> · {toFa(scan.remaining)} ثانیه</span> : null}
              </p>
              {scan.sharpness != null ? (
                <p className="num">
                  وضوح کادر: <span dir="ltr">{scan.sharpness.toFixed(2)}</span> (حداقل <span dir="ltr">{SHARPNESS_THRESHOLD}</span>)
                </p>
              ) : null}
              {!scan.result ? (
                <div className="h-1 overflow-hidden rounded-full bg-white">
                  <div className="h-1 bg-brand transition-[width]" style={{ width: pct(scan.elapsed) }} />
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-[12px] leading-6 text-mute">خوانش زنده هنگام باز بودن دوربین اینجا نمایش داده می‌شود. برای عکس آپلودشده، هر مدل یک بار می‌خواند.</p>
          )}

          <div className="divide-y divide-amber/20">{MODEL_IDS.map(modelRow)}</div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[13px] text-ink">
              مدت اسکن
              <input
                dir="ltr"
                inputMode="numeric"
                value={durationText}
                onChange={(e) => setDurationText(e.target.value.replace(/[^0-9]/g, '').slice(0, 2))}
                onBlur={commitDuration}
                onKeyDown={(e) => e.key === 'Enter' && commitDuration()}
                className="num h-8 w-12 rounded-lg border border-line bg-white text-center text-[14px] font-semibold"
              />
              ثانیه
            </label>
            <button
              type="button"
              onClick={() => {
                resetScanSettings()
                setDurationText('5')
              }}
              className="h-8 rounded-lg px-2 text-[12.5px] font-medium text-brand"
            >
              بازگشت به پیش‌فرض
            </button>
          </div>

          {scan?.result ? (
            <div className="space-y-2 border-t border-amber/30 pt-3">
              {winner ? (
                <p dir="ltr" className="num text-end text-[12.5px] font-semibold text-success">
                  {MODEL_LABEL[winner.decidedBy]}
                  {winner.decidedBy === 'tesseract' ? ' (PaddleOCR found nothing)' : ''}: {winner.votes} of{' '}
                  {scan.result.candidates.filter((c) => c.model === winner.decidedBy).length} reads · score {winner.score.toFixed(2)}
                </p>
              ) : (
                <p className="text-[12.5px] text-danger">هیچ‌کدام از حد عبور نکرد</p>
              )}
              <div className="grid grid-cols-2 gap-3">
                {MODEL_IDS.map((model) => {
                  const list = scan.result!.candidates.filter((c) => c.model === model)
                  return (
                    <div key={model} className="space-y-1">
                      <p dir="ltr" className="text-end text-[11px] font-semibold uppercase text-mute">{MODEL_LABEL[model]}</p>
                      {list.length === 0 ? (
                        <p className="text-[11.5px] text-mute">—</p>
                      ) : (
                        list.map((c, i) => (
                          <div key={i} dir="ltr" className={cn('num flex justify-between rounded-md px-2 py-1 text-[12.5px]', c.value === winner?.value ? 'bg-[#E3F2EE]' : 'bg-white')}>
                            <span>{c.value}</span>
                            <span>{pct(c.confidence)}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
