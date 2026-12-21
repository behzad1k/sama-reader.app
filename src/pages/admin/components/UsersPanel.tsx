import { useCallback, useEffect, useState } from 'react'
import { AdminAuthError, AdminRequestError, createUser, listOrgs, listUsers, updateUser } from '@/data/store'
import type { Organization, Role, StaffMe, StaffUser, StaffUserInput } from '@/data/types'
import { ROLE_PERMISSIONS } from '@/data/common'
import { cn, formatDate, formatTime } from '@/lib/fa'
import { describeAdminError, ROLE_DESCRIPTIONS, ROLE_LABELS, ROLE_ORDER } from '../lib/staff'
import { CheckIcon, PencilIcon } from '../icons'
import { ErrorText, Field, inputClass, Modal, PageHeader, PrimaryButton, SecondaryButton } from './ui'

const PERMISSION_LABELS: Record<string, string> = {
  dashboard: 'داشبورد',
  'readings.view': 'دیدن کنتورخوانی‌ها',
  'readings.review': 'تأیید و رد',
  'subscribers.view': 'دیدن مشترکین',
  'subscribers.manage': 'تعریف و ویرایش مشترکین',
  'links.manage': 'لینک‌های پیامک',
  'settings.manage': 'تنظیمات',
  'users.manage': 'کاربران',
  'manager.view': 'داشبورد مدیریت',
  'program.manage': 'دوره‌ها و هزینه‌ها',
  'final.request': 'کنتورخوانی پایانی',
  'orgs.manage': 'سازمان‌ها و اعتبار',
}

type Props = { me: StaffMe; onAuthError: (reason: AdminAuthError['reason']) => void; onToast: (message: string) => void }

/** Panel users: create accounts with a role, change role / name / password, deactivate. */
export function UsersPanel({ me, onAuthError, onToast }: Props) {
  const [users, setUsers] = useState<StaffUser[] | null>(null)
  const [editing, setEditing] = useState<StaffUser | 'new' | null>(null)
  const [loadError, setLoadError] = useState(false)
  const [orgs, setOrgs] = useState<Organization[]>([])

  const load = useCallback(async () => {
    try {
      setUsers(await listUsers())
      setLoadError(false)
      setOrgs(await listOrgs().catch(() => []))
    } catch (e) {
      if (e instanceof AdminAuthError) onAuthError(e.reason)
      else setLoadError(true)
    }
  }, [onAuthError])
  useEffect(() => {
    void load()
  }, [load])

  const save = async (input: StaffUserInput, user: StaffUser | null): Promise<string | null> => {
    try {
      if (user) await updateUser(user.id, input)
      else await createUser(input)
      onToast(user ? 'تغییرات کاربر ذخیره شد' : 'کاربر ساخته شد')
      setEditing(null)
      void load()
      return null
    } catch (e) {
      if (e instanceof AdminAuthError) {
        onAuthError(e.reason)
        return null
      }
      return e instanceof AdminRequestError ? describeAdminError(e.code) : 'ذخیره انجام نشد. اتصال را بررسی کنید.'
    }
  }

  return (
    <section>
      <PageHeader
        title="کاربران پنل"
        note="هر کاربر با نام کاربری و رمز خودش وارد می‌شود و فقط بخش‌هایی را که نقشش اجازه می‌دهد می‌بیند. تأیید و رد هر کنتورخوانی به نام همان کاربر ثبت می‌شود."
        action={<PrimaryButton onClick={() => setEditing('new')}>+ کاربر جدید</PrimaryButton>}
      />

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="overflow-x-auto rounded-[14px] border border-line bg-white">
          <table className="w-full min-w-[640px] text-[13px]">
            <thead>
              <tr className="border-b border-line bg-paper text-[12px] text-mute">
                <th className="px-3 py-2.5 text-start font-medium">کاربر</th>
                <th className="px-3 py-2.5 text-start font-medium">نقش</th>
                <th className="px-3 py-2.5 text-start font-medium">آخرین ورود</th>
                <th className="px-3 py-2.5 text-start font-medium">وضعیت</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {me.builtIn && (
                <tr className="border-b border-line bg-paper/40">
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-ink">{me.displayName}</p>
                    <p className="text-[12px] text-mute" dir="ltr">
                      admin
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-ink">{ROLE_LABELS.admin}</td>
                  <td className="px-3 py-2.5 text-[12px] text-mute" colSpan={3}>
                    حساب داخلی؛ رمز آن ADMIN_PASSWORD سرور است. برای کار روزانه برای هر نفر کاربر جداگانه بسازید.
                  </td>
                </tr>
              )}
              {users?.map((u) => (
                <tr key={u.id} className={cn('border-b border-line last:border-0', !u.active && 'opacity-60')}>
                  <td className="px-3 py-2.5">
                    <p className="font-semibold text-ink">
                      {u.displayName}
                      {u.id === me.id && <span className="ms-1.5 rounded bg-brand-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#A9460F]">شما</span>}
                    </p>
                    <p className="text-[12px] text-mute" dir="ltr">
                      {u.username}
                    </p>
                  </td>
                  <td className="px-3 py-2.5 text-ink">
                    {ROLE_LABELS[u.role]}
                    {u.role === 'manager' && (
                      <span className="mt-0.5 block text-[11.5px] text-mute">
                        {u.orgId != null ? (orgs.find((o) => o.id === u.orgId)?.name ?? 'سازمان حذف‌شده') : 'همه مشترکین'}
                        {u.districts.length > 0 && ` · ${u.districts.join('، ')}`}
                      </span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-[12px] text-mute">{u.lastLoginAt ? `${formatDate(u.lastLoginAt)} · ${formatTime(u.lastLoginAt)}` : 'هنوز وارد نشده'}</td>
                  <td className="px-3 py-2.5">
                    <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold', u.active ? 'bg-[#EAF5F1] text-success' : 'bg-paper text-mute')}>
                      <span className={cn('h-1.5 w-1.5 rounded-full', u.active ? 'bg-success' : 'bg-mute')} />
                      {u.active ? 'فعال' : 'غیرفعال'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 text-end">
                    <button type="button" onClick={() => setEditing(u)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-line px-2.5 text-[12px] text-ink hover:bg-paper">
                      <PencilIcon size={13} /> ویرایش
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {users && !users.length && <p className="p-6 text-center text-[13px] text-mute">هنوز کاربری ساخته نشده است.</p>}
          {loadError && <p className="p-6 text-center text-[13px] text-danger">فهرست کاربران بارگذاری نشد.</p>}
        </div>

        <aside className="rounded-[14px] border border-line bg-white p-4">
          <h2 className="text-[14px] font-bold text-ink">نقش‌ها و دسترسی‌ها</h2>
          <ul className="mt-3 grid gap-3">
            {ROLE_ORDER.map((r) => (
              <li key={r}>
                <p className="text-[13px] font-semibold text-ink">{ROLE_LABELS[r]}</p>
                <p className="mt-0.5 text-[12px] leading-5 text-mute">{ROLE_DESCRIPTIONS[r]}</p>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {editing && <UserForm user={editing === 'new' ? null : editing} isSelf={editing !== 'new' && editing.id === me.id} orgs={orgs} onClose={() => setEditing(null)} onSave={save} />}
    </section>
  )
}

function UserForm({
  user,
  isSelf,
  orgs,
  onClose,
  onSave,
}: {
  user: StaffUser | null
  isSelf: boolean
  orgs: Organization[]
  onClose: () => void
  onSave: (input: StaffUserInput, user: StaffUser | null) => Promise<string | null>
}) {
  const [username, setUsername] = useState(user?.username ?? '')
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState<Role>(user?.role ?? 'reviewer')
  const [active, setActive] = useState(user?.active ?? true)
  const [orgId, setOrgId] = useState(user?.orgId != null ? String(user.orgId) : '')
  const [districts, setDistricts] = useState((user?.districts ?? []).join('، '))
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!user && !/^[a-z0-9._-]{3,32}$/.test(username)) return setError(describeAdminError('username_invalid'))
    if (!displayName.trim()) return setError(describeAdminError('display_name_required'))
    if ((!user || password) && password.length < 8) return setError(describeAdminError('password_too_short'))
    setBusy(true)
    setError(null)
    const scope =
      role === 'manager' && !isSelf
        ? {
            orgId: orgId ? Number(orgId) : null,
            districts: districts
              .split(/[,،\n]+/)
              .map((d) => d.trim())
              .filter(Boolean),
          }
        : {}
    const input: StaffUserInput = user
      ? { displayName: displayName.trim(), ...(isSelf ? {} : { role, active }), ...(password ? { password } : {}), ...scope }
      : { username, displayName: displayName.trim(), password, role, ...scope }
    const message = await onSave(input, user)
    setBusy(false)
    if (message) setError(message)
  }

  return (
    <Modal title={user ? `ویرایش ${user.displayName}` : 'کاربر جدید'} onClose={onClose} width={560}>
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="نام نمایشی" hint="در بررسی‌ها به این نام ثبت می‌شود">
            <input autoFocus value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="مثلاً علی رضایی" className={inputClass} />
          </Field>
          <Field label="نام کاربری" hint={user ? 'قابل تغییر نیست' : 'حروف انگلیسی کوچک، عدد، . _ -'}>
            <input dir="ltr" autoComplete="off" disabled={!!user} value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/\s/g, ''))} className={inputClass} />
          </Field>
        </div>
        <Field label={user ? 'رمز عبور جدید (اختیاری)' : 'رمز عبور'} hint={user ? 'خالی بماند تا رمز تغییر نکند. با تغییر رمز، کاربر از همه دستگاه‌ها خارج می‌شود.' : 'دست‌کم ۸ نویسه'}>
          <input dir="ltr" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </Field>

        <fieldset disabled={isSelf}>
          <legend className="mb-1.5 text-[12.5px] font-semibold text-ink">نقش{isSelf && <span className="ms-1 font-normal text-mute">(نقش خودتان را نمی‌توانید تغییر دهید)</span>}</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {ROLE_ORDER.map((r) => (
              <button
                key={r}
                type="button"
                aria-pressed={role === r}
                onClick={() => setRole(r)}
                className={cn('rounded-[12px] border-[1.5px] p-3 text-start transition-colors disabled:opacity-60', role === r ? 'border-brand bg-brand-50' : 'border-line hover:border-[#D4D0CC]')}
              >
                <span className="flex items-center justify-between text-[13px] font-bold text-ink">
                  {ROLE_LABELS[r]}
                  {role === r && <CheckIcon size={15} className="text-brand" />}
                </span>
                <span className="mt-1 flex flex-wrap gap-1">
                  {ROLE_PERMISSIONS[r].map((p) => (
                    <span key={p} className="rounded bg-white/80 px-1.5 py-0.5 text-[10.5px] text-[#5B5F61] ring-1 ring-line">
                      {PERMISSION_LABELS[p]}
                    </span>
                  ))}
                </span>
              </button>
            ))}
          </div>
        </fieldset>

        {role === 'manager' && !isSelf && (
          <div className="grid gap-4 rounded-[12px] bg-paper p-3 sm:grid-cols-2">
            <Field label="سازمان (حساب مدیریتی)" hint="مدیر فقط مشترکین همین سازمان را می‌بیند و تا پایان اعتبار آن به داشبورد دسترسی دارد.">
              <select value={orgId} onChange={(e) => setOrgId(e.target.value)} className={inputClass}>
                <option value="">همه مشترکین (بدون محدودیت)</option>
                {orgs.map((o) => (
                  <option key={o.id} value={String(o.id)}>
                    {o.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="فقط این نواحی (اختیاری)" hint="با ویرگول جدا کنید؛ خالی یعنی همه نواحی سازمان.">
              <input value={districts} onChange={(e) => setDistricts(e.target.value)} placeholder="ناحیه ۱، ناحیه ۲" className={inputClass} />
            </Field>
          </div>
        )}

        {user && !isSelf && (
          <label className="flex cursor-pointer items-center gap-2.5 text-[13px] text-ink">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-[18px] w-[18px] accent-[#D4591A]" />
            حساب فعال است
            <span className="text-[12px] text-mute">(غیرفعال: ورود ممکن نیست و از همه دستگاه‌ها خارج می‌شود)</span>
          </label>
        )}

        <ErrorText>{error}</ErrorText>
        <div className="flex justify-end gap-2">
          <SecondaryButton onClick={onClose}>انصراف</SecondaryButton>
          <PrimaryButton type="submit" busy={busy}>
            {user ? 'ذخیره' : 'ساخت کاربر'}
          </PrimaryButton>
        </div>
        {user && <p className="text-[11.5px] text-mute">ساخته‌شده در {formatDate(user.createdAt)}</p>}
      </form>
    </Modal>
  )
}
