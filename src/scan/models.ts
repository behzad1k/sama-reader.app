/**
 * Loads the two models on demand (only when switched on) and tracks their
 * state for the UI. Both loaders cache, so this is cheap to call repeatedly.
 */
import { useEffect, useSyncExternalStore } from 'react'
import type { ModelId } from './acceptance'
import { loadPaddleRecognizer, type PaddleRecognizer } from './paddle'
import type { Models, ModelSwitches } from './readFrame'
import { useScanSettings } from './settings'
import { loadTesseract } from './tesseract'
import type { Worker } from 'tesseract.js'

export type ModelState = 'idle' | 'loading' | 'ready' | 'failed'

type Snapshot = { state: Record<ModelId, ModelState>; models: Models }

let snapshot: Snapshot = {
  state: { paddle: 'idle', tesseract: 'idle' },
  models: { paddle: null, tesseract: null },
}
const listeners = new Set<() => void>()

function set(model: ModelId, state: ModelState, instance?: PaddleRecognizer | Worker) {
  snapshot = {
    state: { ...snapshot.state, [model]: state },
    models: instance ? { ...snapshot.models, [model]: instance } : snapshot.models,
  }
  listeners.forEach((l) => l())
}

/** Starts loading a model if it isn't loaded or loading. */
export function ensureModel(model: ModelId): Promise<void> {
  const s = snapshot.state[model]
  if (s === 'loading' || s === 'ready') return Promise.resolve()
  set(model, 'loading')
  const load: Promise<PaddleRecognizer | Worker> = model === 'paddle' ? loadPaddleRecognizer() : loadTesseract()
  return load.then(
    (instance) => set(model, 'ready', instance),
    (e) => {
      console.warn(`[SmartScan] loading ${model} failed:`, e)
      set(model, 'failed')
    },
  )
}

export function getModels(): Snapshot {
  return snapshot
}

/**
 * The models the current settings ask for, loading them as needed.
 * `active` = switched on AND loaded; `waiting` = a switched-on model is still loading.
 */
export function useScanModels(enabled = true) {
  const settings = useScanSettings()
  const snap = useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => snapshot,
  )

  useEffect(() => {
    if (!enabled) return
    if (settings.models.paddle) void ensureModel('paddle')
    if (settings.models.tesseract) void ensureModel('tesseract')
  }, [enabled, settings.models.paddle, settings.models.tesseract])

  const active: ModelSwitches = {
    paddle: settings.models.paddle && snap.state.paddle === 'ready',
    tesseract: settings.models.tesseract && snap.state.tesseract === 'ready',
  }
  const pendingState = (s: ModelState) => s === 'idle' || s === 'loading'
  const waiting =
    (settings.models.paddle && pendingState(snap.state.paddle)) ||
    (settings.models.tesseract && pendingState(snap.state.tesseract))
  return { state: snap.state, models: snap.models, active, waiting, anyActive: active.paddle || active.tesseract }
}
