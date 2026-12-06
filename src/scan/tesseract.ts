/**
 * The web stand-in for yooz-mobile's ML Kit text recognizer (ML Kit has no
 * web build). Tesseract.js reads the box like ML Kit did — general-purpose
 * text with per-word boxes and confidences — and the same `pickReading`
 * logic (counterLocator.ts) picks the counter run out of it.
 *
 * All files are served by the app (see scripts/copy-vendor.mjs), not a CDN.
 */
import { createWorker, type Worker } from 'tesseract.js'
import type { OcrTextLine } from './counterLocator'

const VENDOR = '/vendor/tesseract'
/** LSTM only (OEM 1): the legacy engine's data is not shipped. */
const OEM_LSTM_ONLY = 1
/** Treat the box as a single text line — the guide box frames the counter row. */
const PSM_SINGLE_LINE = '7'
/** Tesseract wants glyphs ~20–30 px high; small crops are scaled up to this height first. */
export const TESSERACT_TARGET_HEIGHT = 96

let pending: Promise<Worker> | null = null

export function loadTesseract(): Promise<Worker> {
  pending ??= (async () => {
    const worker = await createWorker('eng', OEM_LSTM_ONLY, {
      workerPath: `${VENDOR}/worker.min.js`,
      corePath: VENDOR,
      langPath: `${VENDOR}/lang`,
      gzip: true,
    })
    // tessedit_pageseg_mode is typed as an enum the package only declares, so pass the raw value.
    await worker.setParameters({ tessedit_pageseg_mode: PSM_SINGLE_LINE as never })
    return worker
  })().catch((e) => {
    pending = null
    throw e
  })
  return pending
}

const box = (b: { x0: number; y0: number; x1: number; y1: number }) => ({
  left: b.x0,
  top: b.y0,
  width: b.x1 - b.x0,
  height: b.y1 - b.y0,
})

/** Reads the box; returns ML Kit-shaped lines (confidence scaled to 0–1). */
export async function recognizeLines(worker: Worker, image: HTMLCanvasElement): Promise<OcrTextLine[]> {
  const { data } = await worker.recognize(image, {}, { blocks: true })
  const lines: OcrTextLine[] = []
  for (const block of data.blocks ?? []) {
    for (const para of block.paragraphs) {
      for (const line of para.lines) {
        lines.push({
          text: line.text.trim(),
          confidence: line.confidence / 100,
          frame: box(line.bbox),
          elements: line.words.map((w) => ({ text: w.text, confidence: w.confidence / 100, frame: box(w.bbox) })),
        })
      }
    }
  }
  return lines
}
