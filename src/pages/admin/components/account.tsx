/** Staff sign-in, the account menu and password change: shared by the panel (/admin) and the manager dashboard (/manager). */
import { useEffect, useRef, useState } from 'react'
import { Logo } from '@/components/Logo'
import { AdminAuthError, AdminRequestError, changeOwnPassword, DATA_SOURCE, login } from '@/data/store'
import type { StaffMe } from '@/data/types'
import { cn } from '@/lib/fa'
import { describeAdminError, ROLE_LABELS } from '../lib/staff'
import { ErrorText, Field, inputClass, Modal, PrimaryButton, SecondaryButton } from './ui'

/** Staff sign-in: username and password, checked by the server. */
export function StaffSignIn({ unconfigured, onSignedIn, onExit, title = 'ورود به پنل مدیریت کنتورخوانی' }: { unconfigured: boolean; onSignedIn: (me: StaffMe) => void; onExit: () => void; title?: string }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    if (!username || !password || busy) return
    setBusy(true)
    setError(null)
    try {
      onSignedIn(await login(username.trim(), password))
    } catch (e) {
      if (e instanceof AdminAuthError) setError(e.reason === 'unconfigured' ? 'دسترسی پنل روی سرور تنظیم نشده است.' : 'نام کاربری یا رمز عبور درست نیست.')
      else if (e instanceof AdminRequestError) setError(describeAdminError(e.code))
      else setError('اتصال به سرور برقرار نشد. دوباره تلاش کنید.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="grid min-h-dvh place-items-center bg-[#F3F2F0] px-5">
      <form
        className="w-full max-w-[380px] rounded-[16px] border border-line bg-white p-6"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Logo />
        <h1 className="mt-5 text-[18px] font-bold text-ink">{title}</h1>
        {unconfigured ? (
          <p className="mt-3 text-[13px] leading-7 text-[#6B4A06]">
            دسترسی پنل روی سرور تنظیم نشده است. متغیر ADMIN_PASSWORD را در تنظیمات سرور اضافه کنید؛ سپس با نام کاربری admin و همان رمز وارد شوید و برای همکاران کاربر بسازید.
          </p>
        ) : (
          <div className="mt-4 grid gap-3">
            <Field label="نام کاربری">
              <input dir="ltr" autoComplete="username" autoFocus value={username} onChange={(e) => setUsername(e.target.value)} className={cn(inputClass, 'h-11 bg-paper text-[15px]')} />
            </Field>
            <Field label="رمز عبور">
              <input dir="ltr" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className={cn(inputClass, 'h-11 bg-paper text-[15px]')} />
            </Field>
            <ErrorText>{error}</ErrorText>
            <PrimaryButton type="submit" disabled={!username || !password} className="h-11 w-full text-[14px]">
              {busy ? 'در حال بررسی…' : 'ورود'}
            </PrimaryButton>
          </div>
        )}
        <button type="button" onClick={onExit} className="mt-3 h-10 w-full text-[13px] text-mute hover:text-ink">
          بازگشت به صفحه مشترک
        </button>
      </form>
    </div>
  )
}

/** The signed-in user: name and role, change password, sign out. */
export function AccountMenu({ me, onSignOut, onToast }: { me: StaffMe; onSignOut: () => void; onToast: (m: string) => void }) {
  const [open, setOpen] = useState(false)
  const [changing, setChanging] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false)
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [open])
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex items-center gap-2 rounded-full py-1 pe-1 ps-3 hover:bg-paper">
        <span className="hidden text-end leading-tight sm:block">
          <span className="block text-[12.5px] font-semibold text-ink">{me.displayName}</span>
          <span className="block text-[11px] text-mute">{ROLE_LABELS[me.role]}</span>
        </span>
        <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-50 text-[12px] font-bold text-brand">{me.displayName.trim().charAt(0) || 'ک'}</span>
      </button>
      {open && (
        <div className="anim-rise absolute end-0 top-full z-40 mt-1.5 w-[220px] rounded-[12px] border border-line bg-white p-1.5 shadow-lg">
          <p className="px-2.5 py-2 text-[12px] text-mute" dir="ltr">
            {me.username}
          </p>
          {!me.builtIn && DATA_SOURCE === 'api' && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                setChanging(true)
              }}
              className="block h-9 w-full rounded-[8px] px-2.5 text-start text-[13px] text-ink hover:bg-paper"
            >
              تغییر رمز عبور
            </button>
          )}
          {DATA_SOURCE === 'api' && (
            <button type="button" onClick={onSignOut} className="block h-9 w-full rounded-[8px] px-2.5 text-start text-[13px] text-danger hover:bg-danger-50">
              خروج
            </button>
          )}
        </div>
      )}
      {changing && <ChangePassword onClose={() => setChanging(false)} onDone={() => (setChanging(false), onToast('رمز عبور تغییر کرد'))} />}
    </div>
  )
}

function ChangePassword({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (next.length < 8) return setError(describeAdminError('password_too_short'))
    if (next !== repeat) return setError('تکرار رمز جدید یکسان نیست.')
    setBusy(true)
    setError(null)
    try {
      await changeOwnPassword(current, next)
      onDone()
    } catch (e) {
      setError(e instanceof AdminRequestError ? describeAdminError(e.code) : 'تغییر رمز انجام نشد.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal title="تغییر رمز عبور" onClose={onClose} width={400}>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <Field label="رمز فعلی">
          <input dir="ltr" type="password" autoComplete="current-password" autoFocus value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
        </Field>
        <Field label="رمز جدید" hint="دست‌کم ۸ نویسه. سایر دستگاه‌ها خارج می‌شوند.">
          <input dir="ltr" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
        </Field>
        <Field label="تکرار رمز جدید">
          <input dir="ltr" type="password" autoComplete="new-password" value={repeat} onChange={(e) => setRepeat(e.target.value)} className={inputClass} />
        </Field>
        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <SecondaryButton onClick={onClose}>انصراف</SecondaryButton>
          <PrimaryButton type="submit" busy={busy} disabled={!current || !next}>
            تغییر رمز
          </PrimaryButton>
        </div>
      </form>
    </Modal>
  )
}
