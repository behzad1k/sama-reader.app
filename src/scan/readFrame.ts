/**
 * One scan frame: read whatever is inside the guide box with each model that
 * is switched on. Port of yooz-mobile's src/vision/scan/readFrame.ts.
 *
 *   box crop ──Tesseract──▶ text ──pickReading──▶ number + confidence
 *       └─────PaddleOCR──▶ digits (CTC) ─────▶ number + confidence
 *
 * Difference from yooz-mobile: the counter has a known number of black digits
 * (the subscription's meterDigits: 5, or 4 on meters with 3 red drums;
 * SCAN_CONFIG.digits by default). Each model announces the first N digits it
 * finds, left to right, of a run with at least N digits, so the red drums
 * after them are dropped; shorter runs don't count. yooz-mobile instead
 * accepted any run of 4–9 digits as the reading.
 *
 * Colour: the red drums are also removed from the crop before either model
 * sees it (`withoutRed`: cut before the first red band, other red painted
 * white), so a red digit is never read even when a black one is missed.
 */
import type { Worker } from 'tesseract.js'
import { pickFirstDigits } from './counterLocator'
import type { ModelRead } from './acceptance'
import type { Rect } from './geometry'
import { cropToCanvas, resizeCanvas, sourceSize, type Source } from './image'
import type { PaddleRecognizer } from './paddle'
import { SCAN_CONFIG } from './scanConfig'
import { withoutRed } from './redDigits'
import { measureSharpness, SHARPNESS_THRESHOLD } from './sharpness'
import { recognizeLines, TESSERACT_TARGET_HEIGHT } from './tesseract'
import { CTC_SPACE, type CtcResult } from './textDigits'

export type ModelSwitches = { tesseract: boolean; paddle: boolean }

/** The loaded models; null = not loaded (or failed). */
export type Models = { tesseract: Worker | null; paddle: PaddleRecognizer | null }

export type FrameOutcome =
  /** The box is out of focus (too close, or the camera is still focusing). */
  | { kind: 'blurry'; sharpness: number }
  | {
      kind: 'read'
      sharpness: number
      /** Each model's own read: undefined = switched off, null = it found no number. */
      tesseract?: ModelRead | null
      paddle?: ModelRead | null
      /** Raw model output, for the tuning panel. */
      raw: { tesseract?: string; paddle?: string }
    }

async function readWithTesseract(counter: HTMLCanvasElement, worker: Worker, DIGITS: number) {
  const scale = TESSERACT_TARGET_HEIGHT / counter.height
  const input = scale > 1 ? resizeCanvas(counter, counter.width * scale, TESSERACT_TARGET_HEIGHT) : counter
  const lines = await recognizeLines(worker, input)
  const run = pickFirstDigits(lines, DIGITS)
  return {
    read: run ? { value: run.value, confidence: run.confidence } : null,
    raw: lines.map((l) => l.text).join(' ⏎ '),
  }
}

/**
 * The first `digits` digits, left to right, of the first run that has at
 * least that many. `joinSpaces`: a space is a gap between drum windows
 * ("1 2 3 4 5") rather than a break. Confidence = the lowest of those digits.
 */
export function firstDigitsFromCtc(p: CtcResult, digits: number, joinSpaces: boolean): ModelRead | null {
  let run: { ch: string; conf: number }[] = []
  for (let i = 0; i <= p.text.length; i++) {
    const ch = p.text[i]
    if (ch === CTC_SPACE && joinSpaces) continue
    if (ch !== undefined && ch >= '0' && ch <= '9') {
      run.push({ ch, conf: p.charConfidences[i] ?? p.confidence })
      continue
    }
    // A break (separator, space, or the end of the text).
    if (run.length >= digits) {
      const first = run.slice(0, digits)
      return { value: first.map((d) => d.ch).join(''), confidence: Math.min(...first.map((d) => d.conf)) }
    }
    run = []
  }
  return null
}

/**
 * Horizontal bands of the box PaddleOCR reads: [height share, centre]. The
 * orange box usually also holds the drum-window frame above and below the
 * digits, which the text-line recogniser misreads (a real meter: «60001» at
 * 14% for the whole box, «00001» at 75–98% for the best band), so it reads
 * narrower bands and the whole box, and keeps the surest read. Most likely
 * first; it stops at the first read of at least PADDLE_GOOD_ENOUGH (each band
 * is one model run, which is slow on phones).
 */
export const PADDLE_BANDS: readonly (readonly [number, number])[] = [
  [0.75, 0.5],
  [0.6, 0.65],
  [0.6, 0.5],
  [1, 0.5],
  [0.6, 0.35],
]
export const PADDLE_GOOD_ENOUGH = 0.8

/**
 * PaddleOCR's own reading: the first N digits, left to right, of the surest
 * band (PADDLE_BANDS). A space is first treated as a break (as in
 * yooz-mobile), and only if that finds no long-enough run, as a gap between
 * drum windows.
 */
async function readWithPaddle(counter: HTMLCanvasElement, paddle: PaddleRecognizer, DIGITS: number) {
  let best: { read: ModelRead | null; raw: string } | null = null
  for (const [share, centre] of PADDLE_BANDS) {
    const h = Math.max(8, Math.round(counter.height * share))
    const y = Math.max(0, Math.min(counter.height - h, Math.round(counter.height * centre - h / 2)))
    const band = share === 1 ? counter : cropToCanvas(counter, { x: 0, y, width: counter.width, height: h })
    const p = await paddle(band)
    const read = firstDigitsFromCtc(p, DIGITS, false) ?? firstDigitsFromCtc(p, DIGITS, true)
    if (!best || (read && (!best.read || read.confidence > best.read.confidence))) best = { read, raw: p.text }
    if (best.read && best.read.confidence >= PADDLE_GOOD_ENOUGH) break
  }
  return best ?? { read: null, raw: '' }
}

/**
 * `box` is in source pixels. `checkFocus: false` skips the sharpness gate
 * (photo mode). `digits`: black digits on the counter (default SCAN_CONFIG.digits).
 */
export async function readBox(
  source: Source,
  box: Rect,
  models: Models,
  switches: ModelSwitches,
  options: { checkFocus?: boolean; digits?: number } = {},
): Promise<FrameOutcome> {
  const digits = options.digits ?? SCAN_CONFIG.digits
  const size = sourceSize(source)
  const x0 = Math.max(0, Math.round(box.x))
  const y0 = Math.max(0, Math.round(box.y))
  const x1 = Math.min(size.width, Math.round(box.x + box.width))
  const y1 = Math.min(size.height, Math.round(box.y + box.height))
  const useTesseract = switches.tesseract && models.tesseract != null
  const usePaddle = switches.paddle && models.paddle != null
  if (x1 - x0 < 8 || y1 - y0 < 8) {
    return { kind: 'read', sharpness: 0, tesseract: useTesseract ? null : undefined, paddle: usePaddle ? null : undefined, raw: {} }
  }
  const counter = cropToCanvas(source, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 })

  const sharpness = measureSharpness(counter)
  if (options.checkFocus !== false && sharpness < SHARPNESS_THRESHOLD) return { kind: 'blurry', sharpness }

  // Red drums out: only the black digits reach the models.
  const black = withoutRed(counter)
  const [ts, pd] = await Promise.all([
    useTesseract ? readWithTesseract(black, models.tesseract!, digits) : undefined,
    usePaddle ? readWithPaddle(black, models.paddle!, digits) : undefined,
  ])

  if (import.meta.env.DEV) {
    console.debug(
      ts ? `[SmartScan] tesseract=${ts.read ? `${ts.read.value} (${ts.read.confidence.toFixed(2)})` : 'none'} raw="${ts.raw}"` : '[SmartScan] tesseract=off',
      pd ? `paddle=${pd.read ? `${pd.read.value} (${pd.read.confidence.toFixed(2)})` : 'none'} raw="${pd.raw}"` : 'paddle=off',
      `sharpness=${sharpness.toFixed(2)}`,
    )
  }

  return { kind: 'read', sharpness, tesseract: ts?.read, paddle: pd?.read, raw: { tesseract: ts?.raw, paddle: pd?.raw } }
}
