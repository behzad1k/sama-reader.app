/**
 * Ported from yooz-mobile (src/vision/scan/acceptance.ts). Only change: the
 * second model is Tesseract.js (`tesseract`) instead of ML Kit (`mlkit`),
 * because ML Kit has no web build. Pure — unit-testable.
 *
 * Scan rule: a timed scan with per-model confidence levels.
 *
 * 1. For the chosen number of seconds, every frame is read by each model
 *    that is switched on.
 * 2. A read counts only if its confidence is at or above that model's level.
 * 3. Each model keeps its 3 highest-confidence reads (the same number may
 *    appear more than once — a model that keeps seeing it is evidence).
 * 4. When time is up, PaddleOCR decides: its candidates are grouped by
 *    number and the number with the highest total confidence wins (ties go
 *    to the higher single confidence). Tesseract's candidates are only used
 *    if PaddleOCR has none — PaddleOCR is restricted to digits and proved far
 *    more reliable on meter counters, and the two models' confidence scales
 *    don't compare, so their scores are never added together.
 */

export type ModelId = 'tesseract' | 'paddle'
export const MODEL_IDS: readonly ModelId[] = ['paddle', 'tesseract']
export type ModelRead = { value: string; confidence: number }
export type ModelThresholds = Record<ModelId, number>
export type Candidate = ModelRead & { model: ModelId }

export const DEFAULT_THRESHOLDS: ModelThresholds = { tesseract: 0.5, paddle: 0.7 }
export const TOP_PER_MODEL = 3

export function isEligible(model: ModelId, read: ModelRead | null | undefined, thresholds: ModelThresholds): read is ModelRead {
  return read != null && read.confidence >= thresholds[model]
}

/** Adds `read` to a model's best-so-far list, keeping the `size` highest confidences (highest first). */
export function addTopRead(list: ModelRead[], read: ModelRead, size = TOP_PER_MODEL): ModelRead[] {
  const next = [...list, read].sort((a, b) => b.confidence - a.confidence)
  return next.slice(0, size)
}

export type Winner = {
  value: string
  /** The model whose candidates decided. */
  decidedBy: ModelId
  /** Sum of the confidences of the candidates with this number. */
  score: number
  /** How many of the candidates are this number. */
  votes: number
  /** The candidates for this number. */
  support: Candidate[]
}

/** Highest total confidence among the candidates; ties go to the higher single confidence. */
export function pickWinner(candidates: Candidate[]): Winner | null {
  const groups = new Map<string, Candidate[]>()
  for (const c of candidates) groups.set(c.value, [...(groups.get(c.value) ?? []), c])

  const EPS = 1e-9
  let best: Winner | null = null
  let bestTop = -1
  groups.forEach((support, value) => {
    const score = support.reduce((sum, c) => sum + c.confidence, 0)
    const top = Math.max(...support.map((c) => c.confidence))
    const current = best?.score ?? -1
    if (score > current + EPS || (Math.abs(score - current) <= EPS && top > bestTop + EPS)) {
      best = { value, decidedBy: support[0].model, score, votes: support.length, support }
      bestTop = top
    }
  })
  return best
}

/** The order in which models get to decide. */
export const DECIDING_ORDER: ModelId[] = ['paddle', 'tesseract']

/** PaddleOCR's winner if it has any candidates, otherwise Tesseract's. */
export function pickScanWinner(candidates: Candidate[]): Winner | null {
  for (const model of DECIDING_ORDER) {
    const own = candidates.filter((c) => c.model === model)
    if (own.length > 0) return pickWinner(own)
  }
  return null
}

/**
 * The winner's confidence on a 0–1 scale, for the reading flow: the mean
 * confidence of the reads that voted for it.
 */
export function winnerConfidence(w: Winner): number {
  return w.score / Math.max(1, w.votes)
}
