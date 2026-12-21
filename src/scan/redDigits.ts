/**
 * Colour sensitivity: the red drums are never read. Besides the digit count
 * (each model announces only the first N black digits), the counter crop is
 * cleaned by colour before OCR:
 *
 *   1. the crop is cut just before the first band of red columns to the right
 *      of the black digits (red drums: red background or red digits);
 *   2. any red pixel left is painted white, so a red digit (or a white digit on
 *      a red drum) disappears instead of being read.
 *
 * Pure on RGBA pixels (`findRedCut`, `isRed`), plus a canvas wrapper.
 */
import { cropToCanvas, pixels } from './image'

export const RED_DIGITS = {
  /** A pixel is red when R is this much above both G and B (0–255)… */
  minLead: 45,
  /** …and this many times each of them… */
  minRatio: 1.45,
  /** …and at least this bright. */
  minR: 80,
  /** A column belongs to a red band when this share of its pixels is red. */
  columnShare: 0.08,
  /** A red band is at least this wide (share of the crop width). */
  minBand: 0.04,
  /** Gaps between red columns up to this share of the width still belong to one band. */
  bridge: 0.04,
  /** Red bands starting left of this share of the width are ignored (the black digits come first). */
  minStart: 0.25,
  /** The crop is cut this share of the width before the band (the gap between drums). */
  margin: 0.01,
} as const

export function isRed(r: number, g: number, b: number): boolean {
  return r >= RED_DIGITS.minR && r - Math.max(g, b) >= RED_DIGITS.minLead && r >= g * RED_DIGITS.minRatio && r >= b * RED_DIGITS.minRatio
}

/**
 * Where to cut the crop (x in pixels) so the red drums are left out, or null
 * when there is no red band to the right of the black digits.
 */
export function findRedCut(data: ArrayLike<number>, width: number, height: number): number | null {
  if (width < 8 || height < 4) return null
  const minBand = Math.max(2, Math.round(width * RED_DIGITS.minBand))
  const minStart = Math.round(width * RED_DIGITS.minStart)
  // Thin red strokes leave gaps between red columns: bridge gaps up to this wide.
  const gap = Math.max(2, Math.round(width * RED_DIGITS.bridge))
  let start = -1
  let last = -Infinity
  for (let x = 0; x < width; x++) {
    let red = 0
    for (let y = 0; y < height; y++) {
      const p = (y * width + x) * 4
      if (isRed(data[p], data[p + 1], data[p + 2])) red++
    }
    if (red / height < RED_DIGITS.columnShare) continue
    if (x - last > gap) start = x
    last = x
    if (last - start + 1 >= minBand && start >= minStart) return Math.max(1, start - Math.round(width * RED_DIGITS.margin))
  }
  return null
}

/** Paints every red pixel white, in place; returns how many were changed. */
export function whitenRed(data: Uint8ClampedArray): number {
  let n = 0
  for (let p = 0; p < data.length; p += 4) {
    if (isRed(data[p], data[p + 1], data[p + 2])) {
      data[p] = data[p + 1] = data[p + 2] = 255
      n++
    }
  }
  return n
}

/**
 * The counter crop without its red drums: cut before them, and any other red
 * painted white. Returns the canvas unchanged when it has no red.
 */
export function withoutRed(counter: HTMLCanvasElement): HTMLCanvasElement {
  const img = pixels(counter)
  const cut = findRedCut(img.data, img.width, img.height)
  const out = cut != null && cut < counter.width ? cropToCanvas(counter, { x: 0, y: 0, width: cut, height: counter.height }) : counter
  const data = out === counter ? img : pixels(out)
  if (whitenRed(data.data) === 0 && out === counter) return counter
  if (out === counter) {
    const copy = cropToCanvas(counter, { x: 0, y: 0, width: counter.width, height: counter.height })
    copy.getContext('2d')!.putImageData(data, 0, 0)
    return copy
  }
  out.getContext('2d')!.putImageData(data, 0, 0)
  return out
}
