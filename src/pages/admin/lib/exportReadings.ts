import type { Submission } from '@/data/types'
import { consumption, FLAGS, flagsOf, STATUS_LABELS } from './readings'
import { buildXlsx, downloadFile } from './xlsx'

/** «1405/08/11، 13:05» with Latin digits, for spreadsheet cells. */
const formatDateTime = (date?: Date) =>
  date
    ? new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(date)
    : ''

/** Writes the given submissions to an .xlsx file. Returns false if saving failed. */
export function exportReadings(submissions: Submission[], filename: string): boolean {
  const data = buildXlsx({
    name: 'کنتورخوانی‌ها',
    rtl: true,
    columns: [
      { header: 'شماره اشتراک', width: 14, text: true },
      { header: 'نشانی', width: 44 },
      { header: 'ناحیه', width: 10 },
      { header: 'نوع اشتراک', width: 11 },
      { header: 'کد دوره', width: 10, text: true },
      { header: 'کنتورخوانی قبلی', width: 12, text: true },
      { header: 'کنتورخوانی نهایی', width: 12, text: true },
      { header: 'مصرف (متر مکعب)', width: 15 },
      { header: 'روش ثبت', width: 12 },
      { header: 'عدد پیشنهادی سامانه', width: 22, text: true },
      { header: 'اطمینان سامانه', width: 13 },
      { header: 'هشدارها', width: 34 },
      { header: 'زمان ثبت', width: 18 },
      { header: 'وضعیت', width: 14 },
      { header: 'کارشناس', width: 14 },
      { header: 'زمان بررسی', width: 18 },
      { header: 'دلیل رد / توضیح', width: 34 },
      // Not in the design: real submissions carry these.
      { header: 'کد پیگیری', width: 20, text: true },
    ],
    rows: submissions.map((s) => [
      s.subscriptionId,
      s.address,
      s.district,
      s.type,
      s.periodCode,
      s.previousReading ?? 'جدید',
      s.approvedReading ?? s.reading,
      consumption(s) ?? '',
      s.entry === 'auto' ? 'خودکار' : 'ورود دستی',
      s.ocrReading ?? '',
      s.ocrConfidence ?? '',
      flagsOf(s)
        .map((f) => FLAGS[f].label)
        .join('، '),
      formatDateTime(s.submittedAt),
      STATUS_LABELS[s.status],
      s.reviewer ?? '',
      formatDateTime(s.reviewedAt),
      s.rejectReason ?? '',
      s.trackingCode ?? '',
    ]),
  })
  return downloadFile(filename, data, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}
