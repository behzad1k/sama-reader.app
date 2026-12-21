import type { Permission, Role, StaffMe } from '@/data/types'

export const ROLE_LABELS: Record<Role, string> = {
  admin: 'مدیر سیستم',
  reviewer: 'کارشناس بررسی',
  operator: 'اپراتور مشترکین',
  viewer: 'ناظر (فقط مشاهده)',
  manager: 'مدیر ارشد (داشبورد مدیریت)',
}

export const ROLE_DESCRIPTIONS: Record<Role, string> = {
  admin: 'دسترسی کامل: داشبورد، بررسی، مشترکین، لینک‌ها، تنظیمات و کاربران',
  reviewer: 'داشبورد، تأیید و رد کنتورخوانی‌ها، مشاهده مشترکین',
  operator: 'داشبورد، تعریف و ویرایش مشترکین، ساخت لینک‌های پیامک؛ بدون تأیید و رد',
  viewer: 'فقط مشاهده داشبورد، کنتورخوانی‌ها و مشترکین',
  manager: 'فقط داشبورد مدیریت سازمان خودش (مثلاً آب و فاضلاب قم) تا پایان اعتبار آن: کنتورخوانی‌های تأییدشده، روند مصرف و گزارش‌ها، تنظیم دوره‌ها، درخواست کنتورخوانی پایانی؛ بدون نشانی و تلفن مشترکین',
}

export const ROLE_ORDER: Role[] = ['admin', 'manager', 'reviewer', 'operator', 'viewer']

export const can = (me: StaffMe | null, permission: Permission) => !!me?.permissions.includes(permission)

/** Server error codes → what to tell the staff member. */
const MESSAGES: Record<string, string> = {
  username_invalid: 'نام کاربری باید ۳ تا ۳۲ حرف انگلیسی کوچک، عدد، نقطه، خط تیره یا زیرخط باشد (admin مجاز نیست).',
  username_taken: 'این نام کاربری قبلاً استفاده شده است.',
  display_name_required: 'نام نمایشی را وارد کنید.',
  password_too_short: 'رمز عبور باید دست‌کم ۸ نویسه باشد.',
  role_invalid: 'نقش انتخاب‌شده معتبر نیست.',
  cannot_change_self: 'نقش یا فعال‌بودن حساب خودتان را نمی‌توانید تغییر دهید.',
  user_not_found: 'کاربر پیدا نشد.',
  wrong_password: 'رمز فعلی درست نیست.',
  builtin_admin: 'رمز مدیر داخلی از تنظیمات سرور (ADMIN_PASSWORD) تغییر می‌کند.',
  limit_invalid: 'حدها باید عدد صحیح و نامنفی باشند.',
  limit_order: 'حداقل مصرف نمی‌تواند از حداکثر بیشتر باشد.',
  high_usage_invalid: 'سقف پرمصرفی باید عددی بزرگ‌تر از صفر باشد.',
  meter_digits_invalid: 'تعداد ارقام کنتور باید ۴ یا ۵ باشد.',
  previous_reading_invalid: 'کنتورخوانی قبلی با تعداد ارقام کنتور جور نیست.',
  'id must be 8 digits': 'شماره اشتراک باید ۸ رقم باشد.',
  too_many_attempts: 'تلاش‌های زیادی انجام شد؛ چند دقیقه بعد دوباره امتحان کنید.',
  cycle_invalid: 'دوره کنتورخوانی باید ۱۵، ۳۰ یا ۶۰ روز باشد.',
  cost_invalid: 'هزینه‌ها باید عدد صحیح و نامنفی (ریال) باشند.',
  subscription_not_found: 'مشترکی با این شماره اشتراک تعریف نشده است.',
  org_name_required: 'نام سازمان را وارد کنید.',
  org_dates_invalid: 'تاریخ پایان اعتبار باید بعد از تاریخ شروع باشد.',
  org_limit_invalid: 'سقف کنتورخوانی باید عدد صحیح نامنفی باشد (یا خالی برای بدون سقف).',
  org_not_found: 'سازمان پیدا نشد.',
  org_invalid: 'سازمان انتخاب‌شده معتبر نیست.',
  districts_invalid: 'نام نواحی معتبر نیست (حداکثر ۵۰ ناحیه، هر کدام تا ۴۰ نویسه).',
}

export const describeAdminError = (code: string) => MESSAGES[code] ?? 'درخواست انجام نشد. دوباره تلاش کنید.'
