/**
 * The timed live scan from yooz-mobile's MeterScanScreen, for a <video>
 * (or the demo canvas).
 *
 * While `active`, the part of the frame under the guide box is read by every
 * switched-on model every SCAN_CONFIG.frameInterval ms. Reads that clear
 * their model's confidence level go into that model's top 3; after
 * `durationSec` the winner is picked (PaddleOCR decides, Tesseract is the
 * fallback — see acceptance.ts). Blurry frames are skipped.
 *
 * Changing a switch, a level or the duration restarts the scan, as in yooz.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  addTopRead,
  isEligible,
  MODEL_IDS,
  pickScanWinner,
  type Candidate,
  type ModelId,
  type ModelRead,
  type Winner,
} from './acceptance'
import type { Rect } from './geometry'
import { useScanModels } from './models'
import { readBox } from './readFrame'
import { SCAN_CONFIG } from './scanConfig'
import { useScanSettings } from './settings'
import { pickGuess, SUGGESTION_RULE, type FrameReads, type Guess } from './suggestion'

export type ScanStatus = 'loading' | 'noModel' | 'searching' | 'blurry' | 'reading' | 'done' | 'unclear'
/** undefined = model off or not run yet, null = ran but found no number. */
export type LastReads = Partial<Record<ModelId, ModelRead | null>>
export type TopReads = Record<ModelId, ModelRead[]>
export type ScanResult = { winner: Winner | null; candidates: Candidate[]; durationMs: number }

const EMPTY_TOPS: TopReads = { paddle: [], tesseract: [] }
/** A read at least this sure counts as "a number is in the box" (filters noise read from texture). */
export const NUMBER_SEEN_MIN_CONFIDENCE = 0.3

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/** Every model's top reads, flattened into candidates (highest confidence first per model). */
export function toCandidates(tops: TopReads): Candidate[] {
  return MODEL_IDS.flatMap((model) => tops[model].map((r) => ({ ...r, model })))
}

export type LiveScan = {
  status: ScanStatus
  /** 0..1 of the scan time used. */
  elapsed: number
  /** Whole seconds left. */
  remaining: number
  lastReads: LastReads
  tops: TopReads
  /** Set when time is up. */
  result: ScanResult | null
  /** Last measured sharpness of the box (see sharpness.ts). */
  sharpness: number | null
  /**
   * The number read over the frames of the last SUGGESTION_RULE.windowMs
   * (see suggestion.ts): `confident` if it passes the rule, else the best
   * `low` guess, else null. Kept across `restart`; cleared when the scan stops.
   */
  guess: Guess | null
  /** performance.now() of the last frame in which a model read a number (≥ NUMBER_SEEN_MIN_CONFIDENCE); 0 = none. */
  numberSeenAt: () => number
  /** Clears the result and scans again. */
  restart: () => void
}

/**
 * @param getSource the live video (or the demo canvas)
 * @param getBox    the guide box in source pixels, or null if not laid out yet
 * @param active    scan only while true (camera open, preview playing)
 */
export function useLiveScan(
  getSource: () => HTMLVideoElement | HTMLCanvasElement | null,
  getBox: () => Rect | null,
  active: boolean,
): LiveScan {
  const settings = useScanSettings()
  const { models, active: switches, waiting, anyActive } = useScanModels(active)

  const [status, setStatus] = useState<ScanStatus>('searching')
  const [elapsed, setElapsed] = useState(0)
  const [lastReads, setLastReads] = useState<LastReads>({})
  const [tops, setTops] = useState<TopReads>(EMPTY_TOPS)
  const [result, setResult] = useState<ScanResult | null>(null)
  const [sharpness, setSharpness] = useState<number | null>(null)
  const [guess, setGuess] = useState<Guess | null>(null)
  /** Reads of the recent frames, for the suggestion rule. */
  const recent = useRef<{ at: number; reads: FrameReads }[]>([])
  const numberSeen = useRef(0)
  const numberSeenAt = useCallback(() => numberSeen.current, [])
  /** Adds a frame's reads (or none) and re-judges the suggestion over the window. */
  const noteFrame = useCallback((reads: FrameReads | null) => {
    const now = performance.now()
    const kept = recent.current.filter((f) => now - f.at <= SUGGESTION_RULE.windowMs)
    if (reads) kept.push({ at: now, reads })
    if ([reads?.paddle, reads?.tesseract].some((r) => r && r.confidence >= NUMBER_SEEN_MIN_CONFIDENCE)) numberSeen.current = now
    recent.current = kept
    const next = pickGuess(kept.map((f) => f.reads))
    setGuess((prev) => (prev?.value === next?.value && prev?.level === next?.level && prev?.confidence === next?.confidence ? prev : next))
  }, [])

  /** Token of the loop that may run; 0 = none. Starting a new loop retires the old one. */
  const running = useRef(0)
  const latest = useRef({ getSource, getBox })
  useEffect(() => {
    latest.current = { getSource, getBox }
  })

  const reset = useCallback(() => {
    setLastReads({})
    setTops(EMPTY_TOPS)
    setElapsed(0)
    setResult(null)
    setSharpness(null)
  }, [])

  const { thresholds, durationSec } = settings
  const ready = anyActive && !waiting

  const start = useCallback(async () => {
    reset()
    const token = performance.now() + Math.random()
    running.current = token
    const alive = () => running.current === token
    const t0 = performance.now()
    const deadline = t0 + durationSec * 1000
    let collected = EMPTY_TOPS
    setStatus('searching')

    while (alive()) {
      const started = performance.now()
      try {
        const source = latest.current.getSource()
        const box = latest.current.getBox()
        const hasFrame = source != null && (!(source instanceof HTMLVideoElement) || source.readyState >= 2)
        if (source && hasFrame && box) {
          const outcome = await readBox(source, box, models, switches)
          if (!alive()) break
          setSharpness(outcome.sharpness)
          if (outcome.kind === 'blurry') {
            setStatus('blurry')
            noteFrame(null)
          } else {
            noteFrame({ paddle: outcome.paddle, tesseract: outcome.tesseract })
            setLastReads({ paddle: outcome.paddle, tesseract: outcome.tesseract })
            const next = { ...collected }
            for (const model of MODEL_IDS) {
              const read = outcome[model]
              if (isEligible(model, read, thresholds)) next[model] = addTopRead(next[model], read)
            }
            collected = next
            setTops(next)
            setStatus(outcome.paddle || outcome.tesseract ? 'reading' : 'searching')
          }
        }
      } catch (e) {
        console.warn('[SmartScan] frame:', e instanceof Error ? e.message : e)
      }
      if (!alive()) break
      const now = performance.now()
      setElapsed(Math.min(1, (now - t0) / (durationSec * 1000)))
      if (now >= deadline) {
        const candidates = toCandidates(collected)
        const winner = pickScanWinner(candidates)
        setResult({ winner, candidates, durationMs: Math.round(now - t0) })
        setStatus(winner ? 'done' : 'unclear')
        if (winner) navigator.vibrate?.(40)
        running.current = 0
        break
      }
      const wait = SCAN_CONFIG.frameInterval - (now - started)
      if (wait > 0) await sleep(Math.min(wait, deadline - now))
    }
  }, [models, switches.paddle, switches.tesseract, thresholds, durationSec, reset, noteFrame]) // eslint-disable-line react-hooks/exhaustive-deps

  // Scan whenever active and nothing is decided yet; settings changes restart the loop.
  useEffect(() => {
    if (active && ready && !result) void start()
    else running.current = 0
  }, [active, ready, result, start])
  // Not scanning any more (photo taken, camera closed): forget the recent frames.
  useEffect(() => {
    if (active) return
    recent.current = []
    numberSeen.current = 0
    setGuess(null)
  }, [active])
  useEffect(() => () => void (running.current = 0), [])

  const shown: ScanStatus = !anyActive && !waiting ? 'noModel' : waiting ? 'loading' : status

  return {
    status: shown,
    elapsed,
    remaining: Math.max(0, Math.ceil(durationSec * (1 - elapsed))),
    lastReads,
    tops,
    result,
    sharpness,
    guess,
    numberSeenAt,
    restart: reset,
  }
}
