/**
 * Frame capture and per-frame quality analysis for the meter camera
 * (design's `f1`, `r1`, `d1`, `Ec`).
 *
 * Coordinates: the camera image is shown in an on-screen element ("viewport")
 * with `object-fit: cover`. The guide box is given in the viewport's CSS
 * pixels; these helpers map it back to source (camera) pixels.
 */
import type { MeterCapture } from '@/scan/recognize'

/** Anything that can be drawn on a canvas and has a size. */
export type FrameSource = HTMLVideoElement | HTMLCanvasElement | HTMLImageElement | ImageBitmap

export type Size = { w: number; h: number }
export type Rect = { x: number; y: number; w: number; h: number }

/** Longest side of `MeterCapture.full`. */
const FULL_MAX_SIDE = 1600
/** Maximum width of `MeterCapture.crop`. */
const CROP_MAX_WIDTH = 1400

/** Side of the square the guide box is scaled to for quality analysis. */
export const ANALYSIS_SIZE = 64

/** Thresholds for the auto-capture checks (design's `jv`). */
export const QUALITY_THRESHOLDS = {
  /** Mean luma (0–255) below this → "dark". */
  minBrightness: 58,
  /** Share of blown-out pixels (luma > 248) above this → "glare". */
  maxGlare: 0.06,
  /** Mean absolute luma change vs. the previous frame above this → "motion". */
  maxMotion: 9,
  /** Mean gradient magnitude below this → "blur". */
  minSharpness: 7,
}

export type FrameIssue = 'dark' | 'glare' | 'motion' | 'blur'

export type FrameQuality = {
  brightness: number
  glare: number
  motion: number
  sharpness: number
  /** The first failing check, in priority order; null when the frame is good. */
  issue: FrameIssue | null
}

/** Intrinsic pixel size of a frame source (0×0 when a video has no frame yet). */
export function sourceSize(source: FrameSource): Size {
  if (source instanceof HTMLVideoElement) return { w: source.videoWidth, h: source.videoHeight }
  if (source instanceof HTMLImageElement) return { w: source.naturalWidth, h: source.naturalHeight }
  return { w: source.width, h: source.height }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

/** `object-fit: cover` mapping between a source and the viewport it fills. */
function coverTransform(src: Size, viewport: Size) {
  const scale = Math.max(viewport.w / src.w, viewport.h / src.h)
  return {
    scale,
    offsetX: (viewport.w - src.w * scale) / 2,
    offsetY: (viewport.h - src.h * scale) / 2,
  }
}

/**
 * Takes the still that is sent for recognition and stored with the reading
 * (design's `f1`).
 *
 * @param source   the live `<video>`, the demo canvas or an uploaded image
 * @param viewport on-screen size of the element showing `source` (object-cover)
 * @param guide    guide box in viewport pixels; becomes `crop`
 * @param kind     where the frame came from
 * @param margin   extra space around the guide box, as a fraction of its size
 */
export function captureFrame(
  source: FrameSource,
  viewport: Size,
  guide: Rect,
  kind: MeterCapture['source'],
  margin = 0.08,
): MeterCapture {
  const src = sourceSize(source)
  if (!src.w || !src.h) throw new Error('Camera frame not ready')

  // Whole frame, downscaled to at most FULL_MAX_SIDE.
  const fullScale = Math.min(1, FULL_MAX_SIDE / Math.max(src.w, src.h))
  const full = document.createElement('canvas')
  full.width = Math.round(src.w * fullScale)
  full.height = Math.round(src.h * fullScale)
  full.getContext('2d')!.drawImage(source, 0, 0, full.width, full.height)

  // Guide box (+ margin) mapped back to source pixels.
  const { scale, offsetX, offsetY } = coverTransform(src, viewport)
  const boxX = guide.x - guide.w * margin
  const boxY = guide.y - guide.h * margin
  const boxW = guide.w * (1 + margin * 2)
  const boxH = guide.h * (1 + margin * 2)
  const sx = clamp((boxX - offsetX) / scale, 0, src.w)
  const sy = clamp((boxY - offsetY) / scale, 0, src.h)
  const sw = clamp(boxW / scale, 1, src.w - sx)
  const sh = clamp(boxH / scale, 1, src.h - sy)

  const crop = document.createElement('canvas')
  const cropScale = Math.min(1, CROP_MAX_WIDTH / sw)
  crop.width = Math.round(sw * cropScale)
  crop.height = Math.round(sh * cropScale)
  crop.getContext('2d')!.drawImage(source, sx, sy, sw, sh, 0, 0, crop.width, crop.height)

  return {
    // Uploaded with the reading: kept small enough that a free 1 GB database holds thousands.
    full: full.toDataURL('image/jpeg', 0.82),
    crop: crop.toDataURL('image/jpeg', 0.92),
    width: full.width,
    height: full.height,
    capturedAt: new Date(),
    source: kind,
  }
}

/**
 * Draws the guide-box region of the current frame, scaled into `target`
 * (an ANALYSIS_SIZE² canvas), and returns its context for reading pixels
 * (design's `r1`). Returns null when no frame is available yet.
 */
export function drawGuideRegion(
  source: FrameSource,
  viewport: Size,
  guide: Rect,
  target: HTMLCanvasElement,
): CanvasRenderingContext2D | null {
  const src = sourceSize(source)
  if (!src.w || !src.h) return null
  const { scale, offsetX, offsetY } = coverTransform(src, viewport)
  const ctx = target.getContext('2d', { willReadFrequently: true })
  if (!ctx) return null
  ctx.drawImage(
    source,
    (guide.x - offsetX) / scale,
    (guide.y - offsetY) / scale,
    guide.w / scale,
    guide.h / scale,
    0,
    0,
    target.width,
    target.height,
  )
  return ctx
}

/**
 * Scores one ANALYSIS_SIZE² RGBA frame of the guide region (design's `d1`).
 * Only pixels inside the circular guide are considered. Pass the previous
 * frame's `gray` to measure motion.
 */
export function analyzeFrame(
  rgba: Uint8ClampedArray,
  previousGray: Float32Array | null,
): { quality: FrameQuality; gray: Float32Array } {
  const size = ANALYSIS_SIZE
  const gray = new Float32Array(size * size)
  const center = (size - 1) / 2
  // Squared radius of the analysed disc (90% of the inscribed circle's area).
  const radiusSq = (size / 2) * (size / 2) * 0.9

  let lumaSum = 0
  let count = 0
  let blownOut = 0
  let diffSum = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x
      const luma = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
      gray[i] = luma
      if ((x - center) ** 2 + (y - center) ** 2 > radiusSq) continue
      lumaSum += luma
      count++
      if (luma > 248) blownOut++
      if (previousGray) diffSum += Math.abs(luma - previousGray[i])
    }
  }

  // Sharpness: mean central-difference gradient over a slightly smaller disc.
  let gradientSum = 0
  let gradientCount = 0
  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      if ((x - center) ** 2 + (y - center) ** 2 > radiusSq * 0.7) continue
      const i = y * size + x
      gradientSum += Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + size] - gray[i - size])
      gradientCount++
    }
  }

  const brightness = lumaSum / count
  const glare = blownOut / count
  const motion = previousGray ? diffSum / count : 0
  const sharpness = gradientSum / (gradientCount * 2)
  const t = QUALITY_THRESHOLDS
  const issue: FrameIssue | null =
    brightness < t.minBrightness
      ? 'dark'
      : glare > t.maxGlare
        ? 'glare'
        : motion > t.maxMotion
          ? 'motion'
          : sharpness < t.minSharpness
            ? 'blur'
            : null

  return { quality: { brightness, glare, motion, sharpness, issue }, gray }
}
