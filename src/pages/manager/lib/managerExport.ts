/** The manager dashboard's downloads: Excel reports and a ZIP of meter photos. */
import { syntheticMeterPhoto } from '@/pages/admin/lib/meterPhoto'
import { buildXlsx, downloadFile, zipStored, type XlsxCell } from '@/pages/admin/lib/xlsx'
import type { ManagerSubscriber } from '@/data/types'
import { FLAGS, type Month, type Row } from './managerStats'

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** «1405/09/18 13:05» with Latin digits, for spreadsheet cells. */
const dateTime = (d: Date | null) =>
  d ? new Intl.DateTimeFormat('fa-IR-u-ca-persian-nu-latn', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).format(d) : ''

/** Verified readings, one row each. */
export function exportVerified(rows: Row[], filename: string): boolean {
  const data = buildXlsx({
    name: 'کنتورخوانی تأییدشده',
    rtl: true,
    columns: [
      { header: 'شماره اشتراک', width: 14, text: true },
      { header: 'ناحیه', width: 10 },
      { header: 'نوع اشتراک', width: 11 },
      { header: 'دوره', width: 18 },
      { header: 'کد دوره', width: 10, text: true },
      { header: 'کنتورخوانی قبلی', width: 13, text: true },
      { header: 'کنتورخوانی تأییدشده', width: 15, text: true },
      { header: 'عدد اعلام‌شده مشترک', width: 15, text: true },
      { header: 'عدد خوانده‌شده هوش مصنوعی', width: 19, text: true },
      { header: 'تأیید هوش مصنوعی', width: 13 },
      { header: 'مصرف (مترمکعب)', width: 13 },
      { header: 'مصرف معادل ماهانه', width: 14 },
      { header: 'هشدارها', width: 34 },
      { header: 'زمان عکس', width: 17 },
      { header: 'زمان تأیید', width: 17 },
    ],
    rows: rows.map((r): XlsxCell[] => [
      r.subscriptionId,
      r.district,
      r.type,
      r.periodLabel,
      r.periodCode,
      r.previousReading ?? '',
      r.reading,
      r.submittedReading,
      r.ocrReading ?? '',
      r.aiConfirmed ? 'بله' : 'خیر',
      r.consumption ?? '',
      r.monthly == null ? '' : Math.round(r.monthly * 10) / 10,
      r.flags.map((f) => FLAGS[f].label).join('، '),
      dateTime(r.capturedAt ?? r.submittedAt),
      dateTime(r.reviewedAt),
    ]),
  })
  return downloadFile(filename, data, XLSX)
}

/** Consumption of each subscriber in each month (m³), for trend reports. */
export function exportConsumptionByMonth(rows: Row[], months: Month[], filename: string): boolean {
  const bySub = new Map<string, { district: string; type: string; months: Map<string, number> }>()
  for (const r of rows) {
    if (!r.month || r.consumption == null || r.consumption < 0) continue
    const s = bySub.get(r.subscriptionId) ?? { district: r.district, type: r.type, months: new Map() }
    s.months.set(r.month, (s.months.get(r.month) ?? 0) + r.consumption)
    bySub.set(r.subscriptionId, s)
  }
  const data = buildXlsx({
    name: 'روند مصرف',
    rtl: true,
    columns: [
      { header: 'شماره اشتراک', width: 14, text: true },
      { header: 'ناحیه', width: 10 },
      { header: 'نوع اشتراک', width: 11 },
      ...months.map((m) => ({ header: m.label, width: 12 })),
      { header: 'جمع', width: 10 },
    ],
    rows: [...bySub]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([id, s]): XlsxCell[] => {
        const values = months.map((m) => s.months.get(m.key))
        return [id, s.district, s.type, ...values.map((v) => v ?? ''), values.reduce<number>((a, v) => a + (v ?? 0), 0)]
      }),
  })
  return downloadFile(filename, data, XLSX)
}

/** A list of subscribers (e.g. one group of those not using the app yet). */
export function exportSubscribers(list: ManagerSubscriber[], groupLabel: string, filename: string): boolean {
  const data = buildXlsx({
    name: 'مشترکین',
    rtl: true,
    columns: [
      { header: 'شماره اشتراک', width: 14, text: true },
      { header: 'ناحیه', width: 10 },
      { header: 'نوع اشتراک', width: 11 },
      { header: 'کنتور', width: 9 },
      { header: 'گروه', width: 36 },
    ],
    rows: list.map((s) => [s.id, s.district, s.type, `${s.meterDigits} رقمی`, groupLabel]),
  })
  return downloadFile(filename, data, XLSX)
}

const extOf = (type: string) => (type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : 'jpg')

/**
 * The photos of `rows` (the whole camera frame: the meter and around it) in
 * one ZIP, by period, with an index sheet. Returns how many photos it holds.
 */
export async function downloadPhotosZip(rows: Row[], filename: string, onProgress: (done: number, total: number) => void): Promise<number> {
  const files: { name: string; data: Uint8Array }[] = []
  const index: XlsxCell[][] = []
  let done = 0
  const queue = [...rows]
  const fetchOne = async (r: Row) => {
    const src = r.photoUrl ?? (r.photoReading ? syntheticMeterPhoto(r.id, r.photoReading, 720) : null)
    if (src) {
      try {
        const res = await fetch(src)
        if (res.ok) {
          const blob = await res.blob()
          const name = `${r.periodCode}/${r.subscriptionId}-${r.id.slice(-6)}.${extOf(blob.type)}`
          files.push({ name, data: new Uint8Array(await blob.arrayBuffer()) })
          index.push([r.subscriptionId, r.district, r.type, r.periodLabel, r.reading, r.consumption ?? '', r.aiConfirmed ? 'بله' : 'خیر', dateTime(r.capturedAt ?? r.submittedAt), name])
        }
      } catch {
        // a photo that can't be loaded is left out of the ZIP
      }
    }
    onProgress(++done, rows.length)
  }
  // A few at a time, so the browser and the server are not flooded.
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let r = queue.shift(); r; r = queue.shift()) await fetchOne(r)
    }),
  )
  if (!files.length) return 0
  const sheet = buildXlsx({
    name: 'فهرست عکس‌ها',
    rtl: true,
    columns: [
      { header: 'شماره اشتراک', width: 14, text: true },
      { header: 'ناحیه', width: 10 },
      { header: 'نوع', width: 10 },
      { header: 'دوره', width: 18 },
      { header: 'کنتورخوانی', width: 12, text: true },
      { header: 'مصرف', width: 9 },
      { header: 'تأیید هوش مصنوعی', width: 13 },
      { header: 'زمان عکس', width: 17 },
      { header: 'فایل', width: 40 },
    ],
    rows: index,
  })
  files.push({ name: 'فهرست-عکس‌ها.xlsx', data: sheet })
  downloadFile(filename, zipStored(files), 'application/zip')
  return files.length - 1
}
