/**
 * The adjustable scan settings — same knobs as yooz-mobile's scan screen:
 * which models run, each model's confidence level, and the scan time.
 * Remembered per browser. Shared by the scanner and the tuning panel.
 */
import { useSyncExternalStore } from 'react'
import { DEFAULT_THRESHOLDS, type ModelId, type ModelThresholds } from './acceptance'
import { clamp } from './geometry'
import type { ModelSwitches } from './readFrame'

export type ScanSettings = { models: ModelSwitches; thresholds: ModelThresholds; durationSec: number }

// v3: new defaults (Tesseract off, 3 s) replace settings saved by earlier versions.
const KEY = 'yooz.scanSettings.v3'

export const DEFAULT_SETTINGS: ScanSettings = {
  // Tesseract (the ML Kit slot) is off for now: PaddleOCR only. With one model
  // the "both models agree" part of the suggestion rule can't apply.
  models: { paddle: true, tesseract: false },
  thresholds: DEFAULT_THRESHOLDS,
  durationSec: 3,
}
export const DURATION_MIN = 1
export const DURATION_MAX = 60
/** Per-model confidence level control: range and step (0–1). */
export const LEVEL_MIN = 0.1
export const LEVEL_MAX = 0.99
export const LEVEL_STEP = 0.05

function load(): ScanSettings {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return DEFAULT_SETTINGS
    const saved = JSON.parse(raw) as Partial<ScanSettings>
    return {
      models: { ...DEFAULT_SETTINGS.models, ...saved.models },
      thresholds: { ...DEFAULT_SETTINGS.thresholds, ...saved.thresholds },
      durationSec: clamp(Number(saved.durationSec) || DEFAULT_SETTINGS.durationSec, DURATION_MIN, DURATION_MAX),
    }
  } catch {
    return DEFAULT_SETTINGS
  }
}

let current = load()
const listeners = new Set<() => void>()

export function getScanSettings(): ScanSettings {
  return current
}

export function updateScanSettings(update: (prev: ScanSettings) => ScanSettings) {
  current = update(current)
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // storage unavailable — keep for this session
  }
  listeners.forEach((l) => l())
}

export const setModelOn = (model: ModelId, on: boolean) =>
  updateScanSettings((s) => ({ ...s, models: { ...s.models, [model]: on } }))

export const stepThreshold = (model: ModelId, dir: 1 | -1) =>
  updateScanSettings((s) => ({
    ...s,
    thresholds: {
      ...s.thresholds,
      [model]: clamp(Math.round((s.thresholds[model] + dir * LEVEL_STEP) * 100) / 100, LEVEL_MIN, LEVEL_MAX),
    },
  }))

export const setDuration = (sec: number) =>
  updateScanSettings((s) => ({ ...s, durationSec: clamp(Math.round(sec) || s.durationSec, DURATION_MIN, DURATION_MAX) }))

export const resetScanSettings = () => updateScanSettings(() => DEFAULT_SETTINGS)

export function useScanSettings(): ScanSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}
