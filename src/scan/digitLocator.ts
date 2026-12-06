/**
 * Where are the counter digits? — independent of OCR (reading the number is
 * never required to continue; only that the digits sit inside the box).
 *
 * Printed digits make many short vertical edges close together, in a
 * horizontal band. Around the orange box (with a margin, so digits sticking
 * out are seen too):
 *
 *   1. horizontal gradient → binary edge map (threshold kept in a range, so a
 *      QR sticker's hard edges can't push it up)
 *   2. edge density in a small window (integral image) → "text-like" mask
 *   3. per row, the longest run of text-like pixels (short gaps between digits
 *      and drums bridged). The digits are a band of consecutive rows with long
 *      runs; vertical edges (bezel, pipe) and a square QR sticker don't make one.
 *   4. compare the band with the box: inside / too big (too close) / too small
 *      (too far) / tilted (slope of its text pixels)
 *
 * Pure apart from one reused canvas; thresholds are in DIGIT_LOCATOR.
 */
import type { Rect } from './geometry'

export const DIGIT_LOCATOR = {
  /** Search area around the box: extra width / height on each side, as a share of the box. */
  marginX: 0.45,
  marginY: 1.1,
  /** The search area is analysed at this width (px). */
  workWidth: 200,
  /** Edge density window (half size), as a share of the work width / height. */
  windowX: 0.03,
  windowY: 0.04,
  /** A pixel is "text-like" when this share of its window is edges. */
  minDensity: 0.18,
  /** Edge threshold: mean + this × std of the gradient, kept within [min, max]. */
  thresholdStd: 0.6,
  thresholdMin: 18,
  thresholdMax: 55,
  /** Gaps between neighbouring digits up to this share of the work width are bridged. */
  bridgeGap: 0.06,
  /** A row belongs to the band when its longest run is at least this share of the work width. */
  minRunShare: 0.18,
  /** Band shape (width / height). */
  minAspect: 1.8,
  maxAspect: 16,
  /** Digits may stick out of the box by this share of its size and still count as inside. */
  toleranceX: 0.05,
  toleranceY: 0.25,
  /** Band wider than the box by this factor → too close; narrower than this share → too far. */
  tooCloseWidth: 1.06,
  tooFarWidth: 0.45,
  /** Band tilted more than this (degrees) → hold the phone straight. */
  maxTiltDeg: 9,
} as const

export type DigitPlacement = {
  /** A digit band was found near the box. */
  found: boolean
  /** It lies entirely inside the box (and is a sensible size and straight). */
  inside: boolean
  /** Its centre is inside the box and it isn't wider than the box (any tilt or smaller size). */
  inBox: boolean
  tooClose: boolean
  tooFar: boolean
  tilted: boolean
  angleDeg: number
  /** The band, in source pixels (for the tuning overlay). */
  strip: Rect | null
}

const NOT_FOUND: DigitPlacement = { found: false, inside: false, inBox: false, tooClose: false, tooFar: false, tilted: false, angleDeg: 0, strip: null }

let work: HTMLCanvasElement | null = null

/** Tuning aid: what the last call saw, when `DEBUG.on` is set. */
export const DEBUG: { on: boolean; last: unknown } = { on: false, last: null }

/**
 * @param source  video / canvas / image
 * @param size    its pixel size
 * @param box     the orange box, in source pixels
 */
export function locateDigits(source: CanvasImageSource, size: { width: number; height: number }, box: Rect): DigitPlacement {
  const cfg = DIGIT_LOCATOR
  const sx = Math.max(0, box.x - box.width * cfg.marginX)
  const sy = Math.max(0, box.y - box.height * cfg.marginY)
  const sw = Math.min(size.width, box.x + box.width * (1 + cfg.marginX)) - sx
  const sh = Math.min(size.height, box.y + box.height * (1 + cfg.marginY)) - sy
  if (sw < 16 || sh < 8) return NOT_FOUND

  const W: number = cfg.workWidth
  const scale = W / sw
  const H = Math.max(8, Math.min(240, Math.round(sh * scale)))
  work ??= document.createElement('canvas')
  work.width = W
  work.height = H
  const ctx = work.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, W, H)
  const rgba = ctx.getImageData(0, 0, W, H).data

  // 1. Gray + horizontal gradient, and an edge threshold in a sensible range.
  const gray = new Float32Array(W * H)
  for (let i = 0, p = 0; i < gray.length; i++, p += 4) gray[i] = 0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]
  const grad = new Float32Array(W * H)
  let sum = 0
  let sumSq = 0
  for (let y = 0; y < H; y++) {
    for (let x = 1; x < W - 1; x++) {
      const g = Math.abs(gray[y * W + x + 1] - gray[y * W + x - 1])
      grad[y * W + x] = g
      sum += g
      sumSq += g * g
    }
  }
  const n = W * H
  const mean = sum / n
  const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean))
  const threshold = Math.min(cfg.thresholdMax, Math.max(cfg.thresholdMin, mean + cfg.thresholdStd * std))

  // 2. Edge density over a small window (integral image) → text-like mask.
  const integral = new Float32Array((W + 1) * (H + 1))
  for (let y = 0; y < H; y++) {
    let row = 0
    for (let x = 0; x < W; x++) {
      row += grad[y * W + x] > threshold ? 1 : 0
      integral[(y + 1) * (W + 1) + x + 1] = integral[y * (W + 1) + x + 1] + row
    }
  }
  const wx = Math.max(2, Math.round(W * cfg.windowX))
  const wy = Math.max(1, Math.round(H * cfg.windowY))
  const mask = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - wy)
    const y1 = Math.min(H, y + wy + 1)
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - wx)
      const x1 = Math.min(W, x + wx + 1)
      const count = integral[y1 * (W + 1) + x1] - integral[y0 * (W + 1) + x1] - integral[y1 * (W + 1) + x0] + integral[y0 * (W + 1) + x0]
      if (count / ((x1 - x0) * (y1 - y0)) >= cfg.minDensity) mask[y * W + x] = 1
    }
  }

  // 3. Per row, the longest run of text-like pixels (gaps up to `gap` bridged).
  const gap = Math.max(2, Math.round(W * cfg.bridgeGap))
  const runStart = new Int32Array(H).fill(-1)
  const runEnd = new Int32Array(H).fill(-1)
  for (let y = 0; y < H; y++) {
    let bestLen = 0
    let curStart = -1
    let lastOn = -1
    const close = () => {
      if (curStart >= 0 && lastOn - curStart + 1 > bestLen) {
        bestLen = lastOn - curStart + 1
        runStart[y] = curStart
        runEnd[y] = lastOn
      }
    }
    for (let x = 0; x < W; x++) {
      if (!mask[y * W + x]) continue
      if (curStart < 0 || x - lastOn > gap) {
        close()
        curStart = x
      }
      lastOn = x
    }
    close()
  }
  const minRun = W * cfg.minRunShare
  const longRow = (y: number) => y >= 0 && y < H && runStart[y] >= 0 && runEnd[y] - runStart[y] + 1 >= minRun

  // Bands of consecutive long rows (one weak row in between is tolerated).
  const boxW = { x: (box.x - sx) * scale, y: (box.y - sy) * scale, w: box.width * scale, h: box.height * scale }
  const boxCy = boxW.y + boxW.h / 2
  const bands: { top: number; bottom: number; left: number; right: number; score: number }[] = []
  for (let y = 0; y < H; ) {
    if (!longRow(y)) {
      y++
      continue
    }
    const first = y
    let last = y
    while (longRow(last + 1) || longRow(last + 2)) last += longRow(last + 1) ? 1 : 2
    y = last + 1
    const starts: number[] = []
    const ends: number[] = []
    for (let r = first; r <= last; r++) {
      if (!longRow(r)) continue
      starts.push(runStart[r])
      ends.push(runEnd[r])
    }
    starts.sort((a, b) => a - b)
    ends.sort((a, b) => a - b)
    // Median edges: robust to a stray long row (a label line touching the band).
    const left = starts[Math.floor(starts.length / 2)] + wx / 2
    const right = ends[Math.floor(ends.length / 2)] - wx / 2
    // The density window grew the band by about half a window at the top and bottom.
    const top = Math.min(last, first + Math.floor(wy / 2))
    const bottom = Math.max(top, last - Math.floor(wy / 2))
    const bw = Math.max(1, right - left)
    const bh = bottom - top + 1
    const distance = Math.abs((top + bottom) / 2 - boxCy) / Math.max(1, boxW.h)
    const shaped = bh >= 2 && bw / bh >= cfg.minAspect && bw / bh <= cfg.maxAspect
    bands.push({ top, bottom, left, right, score: shaped ? (bw * bh) / (1 + distance) : -1 })
  }
  if (DEBUG.on) DEBUG.last = { W, H, threshold: +threshold.toFixed(1), wx, wy, gap, box: boxW, bands }
  const best = bands.filter((b) => b.score > 0).sort((a, b) => b.score - a.score)[0]
  if (!best) return NOT_FOUND

  // Tilt: least-squares slope of the band's text pixels.
  const x0 = Math.max(0, Math.floor(best.left))
  const x1 = Math.min(W - 1, Math.ceil(best.right))
  let count = 0
  let mx = 0
  let my = 0
  for (let y = best.top; y <= best.bottom; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!mask[y * W + x]) continue
      count++
      mx += x
      my += y
    }
  }
  mx /= Math.max(1, count)
  my /= Math.max(1, count)
  let sxx = 0
  let sxy = 0
  for (let y = best.top; y <= best.bottom; y++) {
    for (let x = x0; x <= x1; x++) {
      if (!mask[y * W + x]) continue
      sxx += (x - mx) ** 2
      sxy += (x - mx) * (y - my)
    }
  }
  const angle = (Math.atan2(sxy, Math.max(1, sxx)) * 180) / Math.PI

  // 4. Compare with the box.
  const stripW = Math.max(1, best.right - best.left)
  const tolX = boxW.w * cfg.toleranceX
  const tolY = boxW.h * cfg.toleranceY
  const touchesBothSides = best.left <= wx && best.right >= W - 1 - wx
  const tooClose = stripW > boxW.w * cfg.tooCloseWidth || touchesBothSides
  const tooFar = stripW < boxW.w * cfg.tooFarWidth
  const tilted = Math.abs(angle) > cfg.maxTiltDeg
  const within =
    best.left >= boxW.x - tolX && best.right <= boxW.x + boxW.w + tolX && best.top >= boxW.y - tolY && best.bottom <= boxW.y + boxW.h + tolY
  const cx = (best.left + best.right) / 2
  const cy = (best.top + best.bottom) / 2
  const centred = cx >= boxW.x && cx <= boxW.x + boxW.w && cy >= boxW.y && cy <= boxW.y + boxW.h
  return {
    found: true,
    inside: within && !tooClose && !tooFar && !tilted,
    inBox: centred && !tooClose,
    tooClose,
    tooFar,
    tilted,
    angleDeg: angle,
    strip: { x: sx + best.left / scale, y: sy + best.top / scale, width: stripW / scale, height: Math.max(1, best.bottom - best.top + 1) / scale },
  }
}
