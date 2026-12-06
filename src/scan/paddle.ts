/**
 * PaddleOCR PP-OCRv5 English mobile text-line recogniser (Apache-2.0) — the
 * same .tflite file yooz-mobile ships (ONNX → TFLite float16 via onnx2tf),
 * run in the browser with LiteRT.js. Port of yooz-mobile's
 * src/vision/scan/paddleRecognizer.ts.
 *
 * Preprocessing mirrors PaddleOCR's own: resize to height 48 keeping aspect,
 * BGR, (v/255 − 0.5)/0.5, right-padded with zeros to the fixed 320 px input
 * width. The output is CTC-decoded with the alphabet restricted to digits.
 */
import { loadAndCompile, loadLiteRt, Tensor, type CompiledModel } from '@litertjs/core'
import { pixels, resizeCanvas } from './image'
import { ctcDecodeDigits, type CtcResult } from './textDigits'

const MODEL_URL = '/models/ppocrv5_en_rec_48x320_fp16.tflite'
/** LiteRT.js Wasm runtime, copied from node_modules by scripts/copy-vendor.mjs. */
const LITERT_WASM_DIR = '/vendor/litert/'
const INPUT_H = 48
const INPUT_W = 320

/** Class ids (dictionary line + 1) of the letters that look like digits. */
const LOOKALIKE_CLASSES: Record<number, string> = {
  25: 'O', 51: 'o', 14: 'D', 27: 'Q', 31: 'U', 13: 'C', 19: 'I', 48: 'l', 45: 'i', 91: '|', 63: '!',
  46: 'j', 20: 'J', 85: '[', 87: ']', 36: 'Z', 62: 'z', 11: 'A', 29: 'S', 55: 's', 17: 'G', 38: 'b',
  30: 'T', 12: 'B', 68: '&', 43: 'g', 53: 'q', 125: '°',
  // Last class = the space PaddleOCR appends to its dictionary (438 = blank + 436 + space).
  437: ' ',
}

export type PaddleRecognizer = (line: HTMLCanvasElement) => Promise<CtcResult>

let pending: Promise<PaddleRecognizer> | null = null

/** Loads the runtime and model once; later calls share the same recognizer. */
export function loadPaddleRecognizer(): Promise<PaddleRecognizer> {
  pending ??= create().catch((e) => {
    pending = null
    throw e
  })
  return pending
}

async function create(): Promise<PaddleRecognizer> {
  await loadLiteRt(LITERT_WASM_DIR).catch((e: unknown) => {
    // A dev hot-reload re-runs this module while the runtime stays loaded.
    if (!(e instanceof Error && /already loading|already loaded|loaded/.test(e.message))) throw e
  })
  const model: CompiledModel = await loadAndCompile(MODEL_URL, { accelerator: 'wasm' })

  // onnx2tf produces NHWC; accept NCHW too in case the model is ever re-exported.
  const inShape = Array.from(model.getInputDetails()[0].shape)
  const nchw = inShape[1] === 3
  const outShape = Array.from(model.getOutputDetails()[0].shape)
  const [, timesteps, classes] = outShape
  const input = new Float32Array(INPUT_H * INPUT_W * 3)

  // Runs are serialised: the model and input buffer are shared.
  let queue: Promise<unknown> = Promise.resolve()

  const recognize = async (line: HTMLCanvasElement): Promise<CtcResult> => {
    const width = Math.max(8, Math.min(INPUT_W, Math.round((INPUT_H * line.width) / line.height)))
    const { data } = pixels(resizeCanvas(line, width, INPUT_H))
    input.fill(0)
    for (let y = 0; y < INPUT_H; y++) {
      for (let x = 0; x < width; x++) {
        const p = (y * width + x) * 4
        const r = data[p] / 127.5 - 1
        const g = data[p + 1] / 127.5 - 1
        const b = data[p + 2] / 127.5 - 1
        if (nchw) {
          const plane = INPUT_H * INPUT_W
          const k = y * INPUT_W + x
          input[k] = b
          input[plane + k] = g
          input[2 * plane + k] = r
        } else {
          const k = (y * INPUT_W + x) * 3 // NHWC, BGR
          input[k] = b
          input[k + 1] = g
          input[k + 2] = r
        }
      }
    }

    const tensor = new Tensor(input, inShape)
    try {
      const [out] = await model.run(tensor)
      const host = out.accelerator === 'wasm' ? out : await out.moveTo('wasm')
      try {
        const probs = host.toTypedArray() as Float32Array
        return ctcDecodeDigits(probs, timesteps, classes, (c) => LOOKALIKE_CLASSES[c])
      } finally {
        host.delete()
      }
    } finally {
      tensor.delete()
    }
  }

  if (import.meta.env.DEV) {
    // Debug aid: the shapes and the first rows' sums (≈1 if the output is a softmax).
    ;(window as unknown as Record<string, unknown>).__paddleInfo = async () => {
      const t = new Tensor(new Float32Array(INPUT_H * INPUT_W * 3), inShape)
      const [o] = await model.run(t)
      const p = o.toTypedArray() as Float32Array
      const sums = [0, 1, 2].map((r) => p.slice(r * classes, (r + 1) * classes).reduce((a, b) => a + b, 0))
      t.delete()
      o.delete()
      return { inShape, outShape, sums }
    }
  }

  return (line) => {
    const run = queue.then(() => recognize(line))
    queue = run.catch(() => {})
    return run
  }
}
