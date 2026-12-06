/**
 * Canvas helpers — the web stand-in for yooz-mobile's NitroImage + pixels.ts.
 * Everything works on HTMLCanvasElement / ImageData (always RGBA).
 */
import type { Rect } from './geometry'

export type Source = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap

export function sourceSize(src: Source): { width: number; height: number } {
  if (src instanceof HTMLVideoElement) return { width: src.videoWidth, height: src.videoHeight }
  if (src instanceof HTMLImageElement) return { width: src.naturalWidth, height: src.naturalHeight }
  return { width: src.width, height: src.height }
}

function canvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(width))
  c.height = Math.max(1, Math.round(height))
  return c
}

function ctx2d(c: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('2D canvas not available')
  return ctx
}

/** Copies `rect` (source pixels) of `src` into a new canvas, optionally scaled to `outWidth × outHeight`. */
export function cropToCanvas(src: Source, rect: Rect, outWidth = rect.width, outHeight = rect.height): HTMLCanvasElement {
  const c = canvas(outWidth, outHeight)
  const ctx = ctx2d(c)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(src, rect.x, rect.y, rect.width, rect.height, 0, 0, c.width, c.height)
  return c
}

/** Scales a canvas to the given size. */
export function resizeCanvas(src: HTMLCanvasElement, width: number, height: number): HTMLCanvasElement {
  return cropToCanvas(src, { x: 0, y: 0, width: src.width, height: src.height }, width, height)
}

export function pixels(c: HTMLCanvasElement): ImageData {
  return ctx2d(c).getImageData(0, 0, c.width, c.height)
}
