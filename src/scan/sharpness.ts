/**
 * Ported from yooz-mobile (src/vision/sharpness.ts): focus check for camera
 * frames. A counter held too close comes out soft and every model misreads
 * it, so frames that fail this check are skipped instead of being read.
 */
import { pixels, resizeCanvas } from './image'

/** Width the counter crop is scaled to before measuring, so scores are comparable. */
const MEASURE_WIDTH = 160

/**
 * Below this the crop is too blurry to read. Calibrated in yooz-mobile on a
 * sample meter photo: sharp ≈ 0.7, slightly soft ≈ 0.23, unreadable ≈ 0.05.
 */
export const SHARPNESS_THRESHOLD = 0.12

/**
 * Variance of the Laplacian, divided by the image's contrast (variance of
 * the pixels) so a dim or low-contrast meter isn't mistaken for a blurry one.
 * `gray` is row-major 0–255. Pure — unit-testable.
 */
export function sharpnessScore(gray: ArrayLike<number>, width: number, height: number): number {
  let n = 0
  let sum = 0
  let sumSq = 0
  let lapSum = 0
  let lapSq = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const v = gray[y * width + x]
      sum += v
      sumSq += v * v
      n++
      if (x > 0 && y > 0 && x < width - 1 && y < height - 1) {
        const i = y * width + x
        const lap = 4 * v - gray[i - 1] - gray[i + 1] - gray[i - width] - gray[i + width]
        lapSum += lap
        lapSq += lap * lap
      }
    }
  }
  const inner = (width - 2) * (height - 2)
  if (inner <= 0) return 0
  const contrast = sumSq / n - (sum / n) ** 2
  if (contrast < 64) return 0 // flat image (std < 8): nothing to read
  const lapVar = lapSq / inner - (lapSum / inner) ** 2
  return lapVar / contrast
}

export function measureSharpness(counter: HTMLCanvasElement): number {
  const height = Math.max(8, Math.round((MEASURE_WIDTH * counter.height) / counter.width))
  const { data, width } = pixels(resizeCanvas(counter, MEASURE_WIDTH, height))
  const gray = new Float32Array(width * height)
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]
  }
  return sharpnessScore(gray, width, height)
}
