/** Persian-locale helpers shared by both apps (ported from the designs). */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹'

/** Latin digits → Persian digits, for display. */
export function toFa(value: string | number): string {
  return String(value).replace(/[0-9]/g, (d) => FA_DIGITS[Number(d)])
}

/** Persian/Arabic-Indic digits → Latin digits, for parsing user input. */
export function toEn(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
}

/** «۲ آبان ۱۴۰۵» */
export function formatDate(date: Date): string {
  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', { year: 'numeric', month: 'long', day: 'numeric' }).format(date)
}

/** «۱۳:۰۵» */
export function formatTime(date: Date): string {
  return new Intl.DateTimeFormat('fa-IR', { hour: '2-digit', minute: '2-digit' }).format(date)
}

/** «۱٬۲۳۴» */
export function formatNumber(n: number): string {
  return new Intl.NumberFormat('fa-IR').format(n)
}

/** Joins truthy class names (the designs' `Q` helper). */
export function cn(...classes: Array<string | false | null | undefined>): string {
  return classes.filter(Boolean).join(' ')
}
