/**
 * One scan frame: read whatever is inside the guide box with each model that
 * is switched on. Port of yooz-mobile's src/vision/scan/readFrame.ts.
 *
 *   box crop ──Tesseract──▶ text ──pickReading──▶ number + confidence
 *       └─────PaddleOCR──▶ digits (CTC) ─────▶ number + confidence
 *
 * Difference from yooz-mobile: the counter has a fixed number of digits
 * (SCAN_CONFIG.digits = 5). Each model announces the first 5 digits it
 * finds, left to right, of a run with at least 5 digits; shorter runs don't
 * count. yooz-mobile instead accepted any run of 4–9 digits as the reading.
 */
import type { Worker } from 'tesseract.js'
import { pickFirstDigits } from './counterLocator'
import type { ModelRead } from './acceptance'
import type { Rect } from './geometry'
import { cropToCanvas, resizeCanvas, sourceSize, type Source } from './image'
import type { PaddleRecognizer } from './paddle'
import { SCAN_CONFIG } from './scanConfig'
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

const DIGITS = SCAN_CONFIG.digits

async function readWithTesseract(counter: HTMLCanvasElement, worker: Worker) {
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
 * PaddleOCR's own reading: the first 5 digits, left to right. A space is
 * first treated as a break (as in yooz-mobile), and only if that finds no
 * long-enough run, as a gap between drum windows.
 */
async function readWithPaddle(counter: HTMLCanvasElement, paddle: PaddleRecognizer) {
  const p = await paddle(counter)
  const read = firstDigitsFromCtc(p, DIGITS, false) ?? firstDigitsFromCtc(p, DIGITS, true)
  return { read, raw: p.text }
}

/** `box` is in source pixels. `checkFocus: false` skips the sharpness gate (photo mode). */
export async function readBox(
  source: Source,
  box: Rect,
  models: Models,
  switches: ModelSwitches,
  options: { checkFocus?: boolean } = {},
): Promise<FrameOutcome> {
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

  const [ts, pd] = await Promise.all([
    useTesseract ? readWithTesseract(counter, models.tesseract!) : undefined,
    usePaddle ? readWithPaddle(counter, models.paddle!) : undefined,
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
