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

/** The text of the first QR code found in `canvas`, or null. */
export async function decodeQr(canvas: HTMLCanvasElement): Promise<string | null> {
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
  const scale = Math.min(1, JSQR_MAX_SIDE / Math.max(canvas.width, canvas.height))
  const w = Math.max(1, Math.round(canvas.width * scale))
  const h = Math.max(1, Math.round(canvas.height * scale))
  let source = canvas
  if (scale < 1) {
    source = document.createElement('canvas')
    source.width = w
    source.height = h
    source.getContext('2d')!.drawImage(canvas, 0, 0, w, h)
  }
  const data = source.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, w, h)
  return jsQR(data.data, w, h, { inversionAttempts: 'dontInvert' })?.data || null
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
