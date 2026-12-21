import { useState } from 'react'
import { AdminAuthError, AdminRequestError, saveSettings } from '@/data/store'
import type { AppSettings } from '@/data/types'
import { cn, formatDate, formatTime, toEn, toFa } from '@/lib/fa'
import { describeAdminError } from '../lib/staff'
import { ErrorText, Field, inputClass, PageHeader, PrimaryButton } from './ui'

type Props = {
  settings: AppSettings
  canManage: boolean
  onSaved: (settings: AppSettings) => void
  onAuthError: (reason: AdminAuthError['reason']) => void
  onToast: (message: string) => void
}

const toInput = (n: number | null) => (n === null ? '' : String(n))
const fromInput = (v: string) => (v.trim() === '' ? null : Number(v))

/** The rules: allowed consumption between two readings («شرط جلوگیری») and the high-usage line. */
export function SettingsPanel({ settings, canManage, onSaved, onAuthError, onToast }: Props) {
  const [min, setMin] = useState(toInput(settings.minConsumption))
  const [max, setMax] = useState(toInput(settings.maxConsumption))
  const [high, setHigh] = useState(String(settings.highUsageM3))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const minN = fromInput(min)
  const maxN = fromInput(max)
  const highN = Number(high)
  const orderBad = minN !== null && maxN !== null && minN > maxN
  const valid = !orderBad && Number.isInteger(highN) && highN >= 1

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const next = await saveSettings({ minConsumption: minN, maxConsumption: maxN, highUsageM3: highN })
      onSaved(next)
      onToast('تنظیمات ذخیره شد')
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setError(e instanceof AdminRequestError ? describeAdminError(e.code) : 'ذخیره انجام نشد. اتصال را بررسی کنید.')
    } finally {
      setBusy(false)
    }
  }

  const number = (value: string, set: (v: string) => void) => (
    <input dir="ltr" inputMode="numeric" disabled={!canManage} value={toFa(value)} onChange={(e) => set(toEn(e.target.value).replace(/\D/g, '').slice(0, 7))} className={cn(inputClass, 'num')} />
  )

  return (
    <section className="max-w-[760px]">
      <PageHeader
        title="تنظیمات کنتورخوانی"
        note={settings.updatedAt ? `آخرین تغییر: ${formatDate(settings.updatedAt)} · ${formatTime(settings.updatedAt)}${settings.updatedBy ? ` · ${settings.updatedBy}` : ''}` : undefined}
      />

      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          if (canManage && valid) void save()
        }}
      >
        <div className="rounded-[14px] border border-line bg-white p-5">
          <h2 className="text-[15px] font-bold text-ink">شرط جلوگیری (حد مجاز فاصله دو کنتورخوانی)</h2>
          <p className="mt-1 text-[12.5px] leading-6 text-mute">
            مصرف این دوره (عدد جدید منهای کنتورخوانی قبلی، به مترمکعب) باید بین این دو عدد باشد؛ وگرنه کنتورخوانی ثبت نمی‌شود و به مشترک گفته می‌شود عدد را
            دوباره بررسی کند. اگر کنتورخوانی قبلی صفر باشد (کنتور تازه تعریف‌شده) این شرط بررسی نمی‌شود. خالی گذاشتن هر خانه یعنی بدون حد در آن سمت.
          </p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="حداقل مصرف مجاز (m³)" hint="معمولاً ۰: عدد کمتر از قبلی پذیرفته نمی‌شود">
              {number(min, setMin)}
            </Field>
            <Field label="حداکثر مصرف مجاز (m³)" hint="بیشتر از این، اشتباه در نظر گرفته می‌شود">
              {number(max, setMax)}
            </Field>
          </div>
          {orderBad && <p className="mt-2 text-[12.5px] text-danger">{describeAdminError('limit_order')}</p>}
          <Example min={minN} max={maxN} />
        </div>

        <div className="rounded-[14px] border border-line bg-white p-5">
          <h2 className="text-[15px] font-bold text-ink">سقف پرمصرفی</h2>
          <p className="mt-1 text-[12.5px] leading-6 text-mute">مشترکی که مصرف دوره‌اش از این عدد بیشتر باشد در داشبورد «پرمصرف» شمرده می‌شود. ثبت کنتورخوانی را محدود نمی‌کند.</p>
          <Field label="سقف مصرف دوره (m³)" className="mt-4 sm:w-1/2">
            {number(high, setHigh)}
          </Field>
        </div>

        <ErrorText>{error}</ErrorText>
        {canManage ? (
          <div>
            <PrimaryButton type="submit" busy={busy} disabled={!valid}>
              ذخیره تنظیمات
            </PrimaryButton>
          </div>
        ) : (
          <p className="text-[12.5px] text-mute">فقط مدیر سیستم می‌تواند این تنظیمات را تغییر دهد.</p>
        )}
      </form>
    </section>
  )
}

function Example({ min, max }: { min: number | null; max: number | null }) {
  const previous = 1250
  const lo = min === null ? null : previous + min
  const hi = max === null ? null : previous + max
  return (
    <p className="mt-4 rounded-[10px] bg-paper px-3 py-2.5 text-[12.5px] leading-6 text-[#5B5F61]">
      نمونه: اگر کنتورخوانی قبلی <span className="num font-semibold text-ink">{toFa(previous)}</span> باشد، عدد جدید{' '}
      {lo === null && hi === null ? (
        'بدون محدودیت پذیرفته می‌شود.'
      ) : (
        <>
          {lo !== null && (
            <>
              از <span className="num font-semibold text-ink">{toFa(lo)}</span>{' '}
            </>
          )}
          {hi !== null && (
            <>
              تا <span className="num font-semibold text-ink">{toFa(hi)}</span>{' '}
            </>
          )}
          پذیرفته می‌شود.
        </>
      )}
    </p>
  )
}
