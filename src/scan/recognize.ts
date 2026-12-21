/**
 * Meter-reading entry point used by the reading flow, backed by the
 * yooz-mobile models (PaddleOCR + Tesseract in ML Kit's place).
 *
 * The result is only ever a SUGGESTION (see suggestion.ts): the subscriber
 * types the number, and uses a suggested one only by tapping it.
 *
 * Two ways a photo gets its suggestion:
 *  - Camera: the live scan (useLiveScan) watches the counter box over many
 *    frames; when the photo is taken the camera attaches the suggestion it
 *    had (`attachSuggestion`), or a pending single read of the photo.
 *  - Uploaded photo / nothing attached: one read of the counter box by each
 *    switched-on model (`readSuggestionOnce`). With a single frame, only
 *    "both models agree" can pass the rule.
 */
import type { Rect } from './geometry'
import type { Source } from './image'
import { MODEL_IDS } from './acceptance'
import { MODEL_LABEL } from './modelLabels'
import { ensureModel, getModels } from './models'
import { readBox } from './readFrame'
import { getScanSettings } from './settings'
import { pickGuess, type Guess } from './suggestion'

export { MODEL_LABEL }

/** A still taken from the camera or an uploaded photo. */
export type MeterCapture = {
  /** Whole camera frame, unzoomed and uncropped, JPEG data URL (≤1920 px). Uploaded with the reading. */
  full: string
  /** The zoomed circle as shown on screen, JPEG data URL (≤1400 px wide). Shown in the app only. */
  crop: string
  width: number
  height: number
  capturedAt: Date
  source: 'camera' | 'upload'
}

/** A number suggested for the photo: `confident`, or a `low` guess to be checked. */
export type MeterReadResult = {
  /** Exactly `digits` long. */
  reading: string
  /** 0–1: mean confidence of the reads behind it. */
  confidence: number
  /** Which model(s) read it, e.g. «PaddleOCR + Tesseract». */
  engine: string
  level: 'confident' | 'low'
  durationMs: number
}

type Attached = Guess | null | Promise<Guess | null>
const attached = new WeakMap<MeterCapture, Attached>()

/** Called by the camera: the guess for the photo it just took (or a pending read of it). */
export function attachSuggestion(capture: MeterCapture, suggestion: Attached) {
  attached.set(capture, suggestion)
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load the captured image'))
    img.src = src
  })
}

/** One read of `region` (source pixels) of `source` by each switched-on model, judged by the suggestion rule. */
export async function readSuggestionOnce(source: Source, region: Rect, signal?: AbortSignal, digits?: number): Promise<Guess | null> {
  const settings = getScanSettings()
  const wanted = MODEL_IDS.filter((m) => settings.models[m])
  if (wanted.length === 0) return null
  await Promise.all(wanted.map(ensureModel))
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  const { models, state } = getModels()
  const switches = { paddle: settings.models.paddle && state.paddle === 'ready', tesseract: settings.models.tesseract && state.tesseract === 'ready' }
  if (!switches.paddle && !switches.tesseract) return null
  const outcome = await readBox(source, region, models, switches, { checkFocus: false, digits })
  if (outcome.kind !== 'read') return null
  return pickGuess([{ paddle: outcome.paddle, tesseract: outcome.tesseract }])
}

/**
 * The suggested number for a photo, or null when nothing passed the rule.
 * Never fills anything in by itself — the caller only offers it.
 */
export async function recognizeMeter(capture: MeterCapture, options: { signal?: AbortSignal; digits: number }): Promise<MeterReadResult | null> {
  const started = performance.now()
  const { signal, digits } = options
  let suggestion = attached.get(capture)
  if (suggestion === undefined) {
    const img = await loadImage(capture.crop)
    suggestion = readSuggestionOnce(img, { x: 0, y: 0, width: img.naturalWidth, height: img.naturalHeight }, signal, digits)
  }
  const s = await suggestion
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
  if (!s || s.value.length !== digits) return null
  return {
    reading: s.value,
    confidence: s.confidence,
    engine: s.engine,
    level: s.level,
    durationMs: Math.round(performance.now() - started),
  }
}
