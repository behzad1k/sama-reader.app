/**
 * When a number read from the camera is good enough to SUGGEST to the
 * subscriber. The reading is always theirs to type; a suggestion is only
 * offered (the chip on the counter box, and the card after the photo) and
 * used only when they tap it.
 *
 * A number is suggested when, among the recent frames, either
 *  - it was read with ≥ `strongConfidence` (80%) in at least `strongFrames`
 *    (2) different frames — by either model, or
 *  - both models (PaddleOCR and Tesseract) read it with ≥ `agreeConfidence`
 *    (60%) each.
 * A single photo (one frame) can only pass the second rule.
 *
 * Pure — unit-testable.
 */
import { MODEL_IDS, type ModelId, type ModelRead } from './acceptance'
import { MODEL_LABEL } from './modelLabels'

/** One frame's reads: undefined = model off, null = it found no number. */
export type FrameReads = Partial<Record<ModelId, ModelRead | null>>

export const SUGGESTION_RULE = {
  strongConfidence: 0.8,
  strongFrames: 2,
  agreeConfidence: 0.6,
  /** Live camera: only frames from this long ago count (what is in view now). */
  windowMs: 3000,
}

export type Suggestion = {
  value: string
  /** 0–1: mean confidence of the reads behind it. */
  confidence: number
  /** Which rule(s) it passed. */
  repeated: boolean
  agreed: boolean
  /** Models that read it, for the record («PaddleOCR + Tesseract»). */
  engine: string
}

type Tally = {
  strongFrames: number
  confidences: number[]
  /** Best confidence per model, among reads at or above agreeConfidence. */
  agreeing: Partial<Record<ModelId, number>>
  models: Set<ModelId>
}

export function pickSuggestion(frames: FrameReads[], rule = SUGGESTION_RULE): Suggestion | null {
  const tallies = new Map<string, Tally>()
  for (const frame of frames) {
    const strongHere = new Set<string>()
    for (const model of MODEL_IDS) {
      const read = frame[model]
      if (!read) continue
      const t = tallies.get(read.value) ?? { strongFrames: 0, confidences: [], agreeing: {}, models: new Set() }
      if (read.confidence >= rule.agreeConfidence) {
        t.agreeing[model] = Math.max(t.agreeing[model] ?? 0, read.confidence)
        t.confidences.push(read.confidence)
        t.models.add(model)
      }
      if (read.confidence >= rule.strongConfidence && !strongHere.has(read.value)) {
        strongHere.add(read.value)
        t.strongFrames++
      }
      tallies.set(read.value, t)
    }
  }

  let best: Suggestion | null = null
  let bestRank = -1
  for (const [value, t] of tallies) {
    const repeated = t.strongFrames >= rule.strongFrames
    const agreed = MODEL_IDS.every((m) => t.agreeing[m] != null)
    if (!repeated && !agreed) continue
    const confidence = t.confidences.reduce((s, c) => s + c, 0) / Math.max(1, t.confidences.length)
    // Passing both rules beats one; then the higher confidence.
    const rank = (repeated && agreed ? 1 : 0) + confidence
    if (rank > bestRank) {
      bestRank = rank
      best = {
        value,
        confidence,
        repeated,
        agreed,
        engine: MODEL_IDS.filter((m) => t.models.has(m)).map((m) => MODEL_LABEL[m]).join(' + '),
      }
    }
  }
  return best
}

/** Below this, a read is not even worth showing as a guess. */
export const MIN_GUESS_CONFIDENCE = 0.45

export type Guess = { value: string; confidence: number; engine: string; level: 'confident' | 'low' }

/**
 * For the result page: the suggestion if one passes the rule (`confident`),
 * otherwise the single best read above MIN_GUESS_CONFIDENCE (`low` — shown,
 * but the subscriber is asked to check it), otherwise null.
 */
export function pickGuess(frames: FrameReads[], rule = SUGGESTION_RULE): Guess | null {
  const sure = pickSuggestion(frames, rule)
  if (sure) return { value: sure.value, confidence: sure.confidence, engine: sure.engine, level: 'confident' }
  let best: Guess | null = null
  for (const frame of frames) {
    for (const model of MODEL_IDS) {
      const read = frame[model]
      if (read && read.confidence >= MIN_GUESS_CONFIDENCE && (!best || read.confidence > best.confidence)) {
        best = { value: read.value, confidence: read.confidence, engine: MODEL_LABEL[model], level: 'low' }
      }
    }
  }
  return best
}
