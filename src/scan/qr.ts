/**
 * Reads the QR code stuck on the meter (it holds the meter's serial).
 *
 * Uses the browser's built-in BarcodeDetector where it exists (Chrome on
 * Android: fast, native) and the jsQR library everywhere else (iPhone Safari).
 */
import jsQR from 'jsqr'

type Detector = { detect(source: CanvasImageSource): Promise<Array<{ rawValue: string }>> }

let detector: Promise<Detector | null> | null = null

function nativeDetector(): Promise<Detector | null> {
  detector ??= (async () => {
    const BD = (window as unknown as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } })
      .BarcodeDetector
    if (!BD) return null
    try {
      const formats = (await BD.getSupportedFormats?.()) ?? ['qr_code']
      return formats.includes('qr_code') ? new BD({ formats: ['qr_code'] }) : null
    } catch {
      return null
    }
  })()
  return detector
}

/**
 * jsQR is slow on big images; this is the longest side it is given. Large
 * enough that a sticker still has enough pixels in the whole (unzoomed) frame.
 */
const JSQR_MAX_SIDE = 1280

type Area = { x: number; y: number; width: number; height: number }

/** jsQR on `area` of `canvas` (the whole canvas if omitted), scaled down to JSQR_MAX_SIDE at most. */
function jsQrIn(canvas: HTMLCanvasElement, area?: Area): string | null {
  const a = area ?? { x: 0, y: 0, width: canvas.width, height: canvas.height }
  const scale = Math.min(1, JSQR_MAX_SIDE / Math.max(a.width, a.height))
  const w = Math.max(1, Math.round(a.width * scale))
  const h = Math.max(1, Math.round(a.height * scale))
  let source = canvas
  if (area || scale < 1) {
    source = document.createElement('canvas')
    source.width = w
    source.height = h
    source.getContext('2d')!.drawImage(canvas, a.x, a.y, a.width, a.height, 0, 0, w, h)
  }
  const data = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h)
  return jsQR(data.data, w, h, { inversionAttempts: 'dontInvert' })?.data || null
}

/**
 * The text of the first QR code found in `canvas`, or null. `focus` is the
 * part of the frame the user sees: with jsQR it is searched first at full
 * resolution, so a small sticker keeps every pixel it has.
 */
export async function decodeQr(canvas: HTMLCanvasElement, focus?: Area): Promise<string | null> {
  const native = await nativeDetector()
  if (native) {
    try {
      const codes = await native.detect(canvas)
      const text = codes.find((c) => c.rawValue)?.rawValue
      if (text) return text
    } catch {
      // fall through to jsQR
    }
  }
  if (focus && focus.width >= 32 && focus.height >= 32) {
    const text = jsQrIn(canvas, clampArea(focus, canvas))
    if (text) return text
  }
  return jsQrIn(canvas)
}

function clampArea(a: Area, canvas: HTMLCanvasElement): Area {
  const x = Math.max(0, Math.round(a.x))
  const y = Math.max(0, Math.round(a.y))
  return { x, y, width: Math.min(canvas.width - x, Math.round(a.width)), height: Math.min(canvas.height - y, Math.round(a.height)) }
}

/** Decodes a QR code from an image URL (e.g. the captured photo's data URL). */
export async function decodeQrFromUrl(url: string): Promise<string | null> {
  const img = new Image()
  img.src = url
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  c.getContext('2d')!.drawImage(img, 0, 0)
  return decodeQr(c)
}
