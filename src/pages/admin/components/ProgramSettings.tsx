/**
 * «دوره‌های کنتورخوانی و هزینه‌ها»: how often each subscriber type is read
 * (e.g. apartments monthly, production units every 15 days) and the cost of
 * one reading by an agent and through the app (for the savings report).
 * Shared by the panel's settings page and the manager dashboard.
 */
import { useMemo, useState } from 'react'
import { AdminAuthError, AdminRequestError, saveProgramSettings } from '@/data/store'
import { currentPeriod, CYCLE_LABELS, periodFor } from '@/data/periods'
import { CYCLE_OPTIONS, type AppSettings, type CycleDays } from '@/data/types'
import { cn, formatNumber, toEn, toFa } from '@/lib/fa'
import { describeAdminError } from '../lib/staff'
import { Card } from './charts'
import { ErrorText, Field, inputClass, PrimaryButton } from './ui'

type Props = {
  settings: AppSettings
  /** Save for this organization (staff looking at one); omitted = the defaults, or the manager's own organization. */
  orgId?: number | null
  /** Subscriber types on file, to set a cycle for each. */
  types: string[]
  canManage: boolean
  onSaved: (s: AppSettings) => void
  onAuthError: (reason: AdminAuthError['reason']) => void
  onToast: (message: string) => void
}

const parseCost = (v: string): number | null | 'bad' => {
  const t = toEn(v).replace(/[,٬\s]/g, '')
  if (!t) return null
  return /^\d{1,10}$/.test(t) && Number(t) <= 2e9 ? Number(t) : 'bad'
}

function CycleChoice({ value, onChange, disabled, allowDefault }: { value: CycleDays | null; onChange: (v: CycleDays | null) => void; disabled: boolean; allowDefault?: boolean }) {
  const options: (CycleDays | null)[] = allowDefault ? [null, ...CYCLE_OPTIONS] : CYCLE_OPTIONS
  return (
    <div className="inline-flex flex-wrap rounded-[10px] bg-paper p-1 text-[12px]" role="radiogroup">
      {options.map((o) => (
        <button
          key={o ?? 'default'}
          type="button"
          role="radio"
          aria-checked={value === o}
          disabled={disabled}
          onClick={() => onChange(o)}
          className={cn('h-8 rounded-[8px] px-2.5 disabled:cursor-default', value === o ? 'bg-white font-semibold text-ink shadow-sm' : 'text-mute hover:text-ink')}
        >
          {o === null ? 'پیش‌فرض' : CYCLE_LABELS[o]}
        </button>
      ))}
    </div>
  )
}

export function ProgramSettings({ settings, orgId, types, canManage, onSaved, onAuthError, onToast }: Props) {
  const [defaultCycle, setDefaultCycle] = useState<CycleDays>(settings.defaultCycleDays)
  const [byType, setByType] = useState<Record<string, CycleDays>>(settings.cycleDaysByType)
  const [newType, setNewType] = useState('')
  const [field, setField] = useState(settings.fieldReadingCost == null ? '' : String(settings.fieldReadingCost))
  const [digital, setDigital] = useState(settings.digitalReadingCost == null ? '' : String(settings.digitalReadingCost))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const allTypes = useMemo(() => [...new Set([...types, ...Object.keys(byType)])].filter(Boolean).sort((a, b) => a.localeCompare(b, 'fa')), [types, byType])
  const draft: AppSettings = { ...settings, defaultCycleDays: defaultCycle, cycleDaysByType: byType }
  const fieldCost = parseCost(field)
  const digitalCost = parseCost(digital)

  const save = async () => {
    if (fieldCost === 'bad' || digitalCost === 'bad') return setError(describeAdminError('cost_invalid'))
    setBusy(true)
    setError(null)
    try {
      const saved = await saveProgramSettings({ defaultCycleDays: defaultCycle, cycleDaysByType: byType, fieldReadingCost: fieldCost, digitalReadingCost: digitalCost, orgId })
      onSaved(saved)
      onToast('دوره‌ها و هزینه‌ها ذخیره شد')
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setError(e instanceof AdminRequestError ? describeAdminError(e.code) : 'ذخیره انجام نشد. دوباره تلاش کنید.')
    } finally {
      setBusy(false)
    }
  }

  const saving = fieldCost !== null && fieldCost !== 'bad' && fieldCost > 0 ? 1 - (digitalCost !== 'bad' && digitalCost ? digitalCost : 0) / fieldCost : null

  return (
    <div className="grid gap-4">
      <Card
        title="دوره کنتورخوانی هر نوع اشتراک"
        note="هر نوع اشتراک با دوره خودش کنتورخوانی می‌شود؛ مثلاً واحدهای مسکونی ماهی یک بار و واحدهای تولیدی هر ۱۵ روز. دوره‌ها بر پایه تقویم شمسی است و لینک هر مشترک فقط در دوره خودش کار می‌کند."
      >
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-paper/70 p-3">
          <div>
            <p className="text-[13px] font-semibold text-ink">دوره پیش‌فرض</p>
            <p className="text-[12px] text-mute">برای انواعی که دوره جداگانه ندارند · دوره فعلی: {periodFor(defaultCycle).label}</p>
          </div>
          <CycleChoice value={defaultCycle} onChange={(v) => v && setDefaultCycle(v)} disabled={!canManage} />
        </div>

        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[560px] text-[13px]">
            <thead>
              <tr className="border-b border-line text-[12px] text-mute">
                <th className="py-2 text-start font-medium">نوع اشتراک</th>
                <th className="py-2 text-start font-medium">دوره کنتورخوانی</th>
                <th className="py-2 text-start font-medium">دوره فعلی</th>
                <th className="py-2 text-start font-medium">مهلت</th>
              </tr>
            </thead>
            <tbody>
              {allTypes.map((t) => {
                const p = currentPeriod(t, draft)
                return (
                  <tr key={t} className="border-b border-line last:border-0">
                    <td className="py-2 font-semibold text-ink">{t}</td>
                    <td className="py-2">
                      <CycleChoice
                        value={byType[t] ?? null}
                        allowDefault
                        disabled={!canManage}
                        onChange={(v) =>
                          setByType((cur) => {
                            const next = { ...cur }
                            if (v === null) delete next[t]
                            else next[t] = v
                            return next
                          })
                        }
                      />
                    </td>
                    <td className="py-2 text-ink">{p.label}</td>
                    <td className="py-2 text-mute">{p.deadline}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {canManage && (
          <form
            className="mt-3 flex flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault()
              const t = newType.trim()
              if (!t) return
              setByType((cur) => ({ ...cur, [t]: cur[t] ?? 15 }))
              setNewType('')
            }}
          >
            <input value={newType} onChange={(e) => setNewType(e.target.value)} placeholder="نوع دیگر، مثلاً تولیدی" className={cn(inputClass, 'h-9 w-[220px]')} maxLength={40} />
            <button type="submit" disabled={!newType.trim()} className="h-9 rounded-[9px] border border-line px-3 text-[12.5px] font-medium text-ink hover:bg-paper disabled:opacity-40">
              افزودن نوع
            </button>
          </form>
        )}
        <p className="mt-3 rounded-[10px] bg-amber-50 px-3 py-2 text-[12px] leading-6 text-[#6B4A06]">
          تغییر دوره یک نوع، کد دوره فعلی آن را عوض می‌کند: لینک‌هایی که برای دوره قبلی فرستاده شده دیگر کار نمی‌کنند و باید از «لینک‌های پیامک» دوباره فرستاده شوند (مشترک هم می‌تواند از همان لینک، لینک تازه بخواهد).
        </p>
      </Card>

      <Card title="هزینه هر کنتورخوانی" note="برای برآورد صرفه‌جویی در داشبورد مدیریت. خالی = تعیین نشده.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="کنتورخوانی با مأمور (ریال)" hint="هزینه هر بار مراجعه مأمور قرائت">
            <input dir="ltr" inputMode="numeric" value={field} disabled={!canManage} onChange={(e) => setField(e.target.value)} className={cn(inputClass, 'num')} placeholder="مثلاً 250000" />
          </Field>
          <Field label="کنتورخوانی با برنامه (ریال)" hint="هزینه پیامک و سرور برای هر کنتورخوانی">
            <input dir="ltr" inputMode="numeric" value={digital} disabled={!canManage} onChange={(e) => setDigital(e.target.value)} className={cn(inputClass, 'num')} placeholder="مثلاً 15000" />
          </Field>
        </div>
        {saving !== null && saving > 0 && (
          <p className="mt-3 text-[12.5px] text-mute">
            هر کنتورخوانی با برنامه به‌جای مأمور، حدود <span className="num font-semibold text-ink">{toFa(Math.round(saving * 100))}٪</span> ارزان‌تر است
            {fieldCost !== 'bad' && fieldCost && <> ({formatNumber(fieldCost - (digitalCost !== 'bad' && digitalCost ? digitalCost : 0))} ریال صرفه‌جویی).</>}
          </p>
        )}
      </Card>

      {canManage ? (
        <div className="flex flex-wrap items-center justify-end gap-3">
          {settings.updatedAt && (
            <span className="text-[12px] text-mute">
              آخرین تغییر تنظیمات: {settings.updatedBy ?? '—'}
            </span>
          )}
          <ErrorText>{error}</ErrorText>
          <PrimaryButton busy={busy} onClick={() => void save()}>
            ذخیره دوره‌ها و هزینه‌ها
          </PrimaryButton>
        </div>
      ) : (
        <p className="text-[12px] text-mute">تغییر این بخش با مدیر سیستم یا مدیر ارشد است.</p>
      )}
    </div>
  )
}
