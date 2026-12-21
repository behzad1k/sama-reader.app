/**
 * The smart meter camera (step 1). Live camera only: the rear camera opens by
 * itself. The viewfinder is a rounded rectangle (not a circle, which people
 * tried to fit the round meter into) with the orange box, labelled, as the
 * one thing to aim. «رفتن به مرحله بعد» stays under it, disabled and filling
 * as good frames are counted; it turns on once enough are, while the camera
 * keeps running (and keeps picking the best frame) until it is pressed.
 *
 * Two independent, mandatory conditions (client brief §5):
 *   1. the meter's QR code is READ (anywhere in the whole camera frame) and the
 *      server confirms it is this subscription's meter (`qrMatch`, from the parent);
 *   2. a number is visible in the orange box — the OCR model reads a number in
 *      the box (any confidence), or a digit band is found centred in the box
 *      (`@/scan/digitLocator`).
 * Light / steadiness / sharpness (`analyzeFrame`) only give hints.
 *
 * Frame-based, no timers: every frame the QR code is read from is also read
 * for the number. A frame in which BOTH hold counts; the next-step button
 * fills by one fifth per counted frame. After FRAMES_NEEDED counted frames it
 * turns on; the camera keeps counting until it is pressed, and the photo
 * (`onCapture`) is the counted frame with the highest OCR confidence, never
 * simply the frame in view.
 *
 * The live instruction under the box names the most important problem
 * (`@/scan/guidance`); the QR and digits states are shown separately below.
 *
 * The reads of the counted frames give the suggested number for the result
 * page (`pickGuess`, attached with `attachSuggestion`). The continuous
 * background reader (`@/scan/useLiveScan`) runs only with `?tune`.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { cn } from '@/lib/fa'
import { SHOW_DEMO_TOOLS } from '@/lib/demo'
import { encodeNumericQr } from '@/lib/qrEncode'
import { locateDigits, type DigitPlacement } from '@/scan/digitLocator'
import { viewRectToImageRect, type Rect as ScanRect } from '@/scan/geometry'
import { GUIDANCE_TEXT, guidanceFor, type Conditions, type DigitsCondition, type Guidance, type QrCondition, type QualityCondition } from '@/scan/guidance'
import { sourceSize } from '@/scan/image'
import { getModels, useScanModels } from '@/scan/models'
import { decodeQr } from '@/scan/qr'
import { attachSuggestion, type MeterCapture } from '@/scan/recognize'
import { readBox } from '@/scan/readFrame'
import { getScanSettings } from '@/scan/settings'
import { pickGuess, type FrameReads } from '@/scan/suggestion'
import { ScanTuningPanel } from '@/scan/ScanTuningPanel'
import { useLiveScan } from '@/scan/useLiveScan'
import { Button } from '../components/Button'
import { CameraIcon, CheckIcon, FlaskConicalIcon, HashIcon, QrCodeIcon, RotateCcwIcon, SettingsIcon, Spinner, XIcon, ZapIcon, ZapOffIcon } from '../icons'
import { CounterBox, fitInside } from './CounterBox'
import { analyzeFrame, ANALYSIS_SIZE, captureFrame, drawGuideRegion, QUALITY_THRESHOLDS, type FrameSource, type Rect, type Size } from './frame'
import { checkCameraSupport, classifyCameraError, describeCamera, hasTorch, openCamera, setTorch, stopStream, type CameraErrorKind, type CameraUnsupportedReason } from './media'
import { drawSimulatedMeter } from './simulatedMeter'

/** How often the picture is checked (light, steadiness, sharpness, digits). */
const ANALYSIS_INTERVAL_MS = 200
/** How often the whole frame is searched for the QR code. */
const QR_SCAN_INTERVAL_MS = 400
/** The QR code counts as in view if it was read within this long. */
const QR_VISIBLE_MS = 1500
/** Read a little earlier but not now: "move closer, the QR isn't clear". */
const QR_UNCLEAR_MS = 7000
/** Frames with both the QR code and a number needed before «رفتن به مرحله بعد» turns on. */
const FRAMES_NEEDED = 5
/** The digits pill stays green this long after the last OCR read of a number. */
const NUMBER_SEEN_MS = 1200
/** Consecutive dark checks after which the torch is switched on automatically. */
const DARK_TICKS_FOR_TORCH = 6
/** Steady, hazy, low-contrast picture for this many checks → "clean the lens". */
const HAZY_TICKS_FOR_DIRTY_LENS = 14
/** Below this luma standard deviation (0–255) the picture is "hazy". */
const HAZY_CONTRAST = 13
/**
 * The viewfinder shows the camera zoomed in this much (yooz-mobile: 2). The
 * zoom is done only on screen: the camera keeps delivering the wider frame,
 * which is what the QR code is read from and what is uploaded.
 */
const INITIAL_ZOOM = 2
/** The model tuning panel (testing only) is shown with `?tune` in the address. */
const SHOW_TUNING = typeof location !== 'undefined' && new URLSearchParams(location.search).has('tune')
/** `?debug`: a line under the camera with what each checked frame found (no tuning panel, nothing else changes). */
const SHOW_DEBUG = SHOW_TUNING || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug'))

type CameraStatus = 'idle' | 'starting' | 'live' | 'simulation' | 'unsupported' | CameraErrorKind
type FeedKind = 'live' | 'simulation'

const UNSUPPORTED_MESSAGES: Record<CameraUnsupportedReason, string> = {
  insecure: 'دوربین فقط روی اتصال امن (HTTPS) کار می‌کند.',
  policy: 'این صفحه اجازه استفاده از دوربین ندارد. پیوند را در Safari یا Chrome باز کنید.',
  'no-api': 'این مرورگر از دوربین پشتیبانی نمی‌کند. پیوند را در Safari یا Chrome به‌روز باز کنید.',
}

const ERROR_MESSAGES: Record<CameraErrorKind, string> = {
  denied: '',
  unavailable: 'دوربینی روی این دستگاه پیدا نشد. پیوند را روی گوشی باز کنید.',
  busy: 'برنامه دیگری از دوربین استفاده می‌کند. آن را ببندید و دوباره تلاش کنید.',
  error: 'دوربین باز نشد. دوباره تلاش کنید.',
}

/**
 * Where the orange box starts, as a share of the viewfinder side: a centred
 * strip about the shape of a whole counter window (black and red drums).
 * Demo: exactly around the drawn meter's counter.
 */
function defaultCounterBox(side: number, demo: boolean): ScanRect {
  if (demo) return { x: side * 0.215, y: side * 0.36, width: side * 0.57, height: side * 0.175 }
  const width = side * 0.7
  const height = width / 4
  return { x: (side - width) / 2, y: side * 0.42 - height / 2, width, height }
}

const isCameraError = (status: CameraStatus): status is CameraErrorKind => status in ERROR_MESSAGES

export type MeterCameraProps = {
  /** The captured photo; while set, the camera is off and the photo is shown. */
  image: MeterCapture | null
  /** The photo is being saved: shown on it, and «عکس دوباره» is hidden. */
  saving: boolean
  /** Black digits on the counter (4 or 5): what the OCR reads, and the demo drawing. */
  digits: number
  /**
   * The server's answer for the last QR code reported by `onQrCode`:
   * true = this subscription's meter, false = another meter, null = still checking.
   */
  qrMatch: boolean | null
  /** A QR code was read in the frame; called when its text changes. */
  onQrCode: (text: string) => void
  /** The photo (on «رفتن به مرحله بعد»), with the QR text read for it. */
  onCapture: (capture: MeterCapture, qrCode: string) => void
  /** «عکس دوباره»: the parent clears `image`. */
  onRetake: () => void
  /** CSS width of the (square) viewfinder. */
  size?: string
  /** Demo camera only: the serial on the drawn meter's QR sticker. */
  demoQrSerial?: string
}

export function MeterCamera({ image, saving, digits, qrMatch, onQrCode, onCapture, onRetake, size, demoQrSerial }: MeterCameraProps) {
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [unsupportedReason, setUnsupportedReason] = useState<CameraUnsupportedReason>('no-api')
  const [videoPlaying, setVideoPlaying] = useState(false)
  const [torchAvailable, setTorchAvailable] = useState(false)
  const [torchOn, setTorchOn] = useState(false)
  const [torchUnsupported, setTorchUnsupported] = useState(false)
  const [pageZoom, setPageZoom] = useState(1)
  const pageZoomRef = useRef(1)
  /** The orange box, in viewfinder CSS pixels. */
  const [counterBox, setCounterBox] = useState<ScanRect | null>(null)
  const [viewSide, setViewSide] = useState(0)
  /** What the checks found (smoothed), the instruction, and the countdown. */
  const [conditions, setConditions] = useState<Conditions>({ qr: 'missing', digits: 'missing', quality: 'ok' })
  const [guidance, setGuidance] = useState<Guidance>('start')
  /** 0..1: counted frames / FRAMES_NEEDED. */
  const [progress, setProgress] = useState(0)
  const [placement, setPlacement] = useState<DigitPlacement | null>(null)

  const viewfinderRef = useRef<HTMLDivElement>(null)
  const videoRef = useRef<HTMLVideoElement>(null)
  const simCanvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const sessionRef = useRef(0)
  const feedRef = useRef<FeedKind | null>(null)
  const capturedRef = useRef(false)
  const torchTouchedRef = useRef(false)
  /** Last QR text read, and when. */
  const qrRef = useRef<{ text: string; at: number } | null>(null)
  /**
   * Counted frames (QR code read and matching + a number visible, in the same
   * frame): how many, their OCR reads, and the one with the highest OCR
   * confidence (full-resolution copy) — what the photo is taken from.
   */
  const framesRef = useRef<CountedFrames>(noFrames())
  /** When the digits were last found in a checked frame (OCR read or digit band), for the digits pill. */
  const numberSeenRef = useRef(0)
  /** `?debug` / `?tune`: what the last checked frame found, to diagnose on a phone. */
  const [frameDebug, setFrameDebug] = useState<string | null>(null)
  const [cameraDebug, setCameraDebug] = useState<string | null>(null)
  const qrMatchRef = useRef(qrMatch)
  useEffect(() => {
    qrMatchRef.current = qrMatch
  }, [qrMatch])
  const onQrCodeRef = useRef(onQrCode)
  const onCaptureRef = useRef(onCapture)
  useEffect(() => {
    onQrCodeRef.current = onQrCode
    onCaptureRef.current = onCapture
  }, [onQrCode, onCapture])

  /** The viewfinder is a square showing the feed with object-cover (zoomed on screen for the live camera). */
  const getGuideBox = useCallback((): { viewport: Size; guide: Rect } | null => {
    const el = viewfinderRef.current
    if (!el) return null
    const side = el.clientWidth
    const z = feedRef.current === 'live' ? pageZoomRef.current : 1
    const off = (side * (z - 1)) / 2
    return { viewport: { w: side * z, h: side * z }, guide: { x: off, y: off, w: side, h: side } }
  }, [])

  const currentSource = (): HTMLVideoElement | HTMLCanvasElement | null => (feedRef.current === 'live' ? videoRef.current : simCanvasRef.current)

  const counterBoxRef = useRef<ScanRect | null>(null)
  useEffect(() => {
    counterBoxRef.current = counterBox
  }, [counterBox])
  /** The orange box in source (video / demo canvas) pixels. */
  const getCounterRegion = useCallback((): ScanRect | null => {
    const el = viewfinderRef.current
    const source = feedRef.current === 'live' ? videoRef.current : simCanvasRef.current
    const box = counterBoxRef.current
    if (!el || !source || !box) return null
    const side = el.clientWidth
    const src = sourceSize(source)
    if (!src.width || !src.height) return null
    const z = feedRef.current === 'live' ? pageZoomRef.current : 1
    const off = (side * (z - 1)) / 2
    return viewRectToImageRect({ ...box, x: box.x + off, y: box.y + off }, { width: side * z, height: side * z }, src, 'cover')
  }, [])

  /** The part of the source the viewfinder shows, in source pixels (the QR code is looked for there first). */
  const getVisibleRegion = useCallback((): ScanRect | null => {
    const el = viewfinderRef.current
    const source = feedRef.current === 'live' ? videoRef.current : simCanvasRef.current
    if (!el || !source) return null
    const side = el.clientWidth
    const src = sourceSize(source)
    if (!side || !src.width || !src.height) return null
    const z = feedRef.current === 'live' ? pageZoomRef.current : 1
    const off = (side * (z - 1)) / 2
    return viewRectToImageRect({ x: off, y: off, width: side, height: side }, { width: side * z, height: side * z }, src, 'cover')
  }, [])

  /** Source pixels → viewfinder pixels (inverse of the above), for the tuning overlay. */
  const toView = (r: ScanRect): ScanRect | null => {
    const el = viewfinderRef.current
    const source = currentSource()
    if (!el || !source) return null
    const side = el.clientWidth
    const src = sourceSize(source)
    if (!src.width) return null
    const z = feedRef.current === 'live' ? pageZoomRef.current : 1
    const scale = Math.max((side * z) / src.width, (side * z) / src.height)
    const offX = (side * z - src.width * scale) / 2 - (side * (z - 1)) / 2
    const offY = (side * z - src.height * scale) / 2 - (side * (z - 1)) / 2
    return { x: r.x * scale + offX, y: r.y * scale + offY, width: r.width * scale, height: r.height * scale }
  }

  const stopCamera = useCallback(() => {
    sessionRef.current++
    stopStream(streamRef.current)
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    setVideoPlaying(false)
    setTorchOn(false)
    setTorchAvailable(false)
    setTorchUnsupported(false)
    pageZoomRef.current = 1
    setPageZoom(1)
  }, [])

  const startCamera = useCallback(async () => {
    const support = checkCameraSupport()
    if (!support.ok) {
      setUnsupportedReason(support.reason)
      setStatus('unsupported')
      return
    }
    const session = ++sessionRef.current
    capturedRef.current = false
    framesRef.current = noFrames()
    setProgress(0)
    torchTouchedRef.current = false
    setStatus('starting')
    try {
      const stream = await openCamera()
      if (session !== sessionRef.current) return stopStream(stream)
      streamRef.current = stream
      feedRef.current = 'live'
      const video = videoRef.current!
      video.srcObject = stream
      await video.play().catch(() => {})
      if (session !== sessionRef.current) return
      pageZoomRef.current = INITIAL_ZOOM
      setPageZoom(INITIAL_ZOOM)
      setTorchAvailable(hasTorch(stream.getVideoTracks()[0]))
      if (SHOW_DEBUG) setCameraDebug(describeCamera(stream))
      setStatus('live')
    } catch (err) {
      if (session === sessionRef.current) setStatus(classifyCameraError(err))
    }
  }, [])

  const startSimulation = useCallback(() => {
    stopCamera()
    capturedRef.current = false
    framesRef.current = noFrames()
    setProgress(0)
    feedRef.current = 'simulation'
    setStatus('simulation')
  }, [stopCamera])

  /** Takes the photo from the counted frame with the highest OCR confidence, with the suggestion from all counted frames. */
  const capture = useCallback(() => {
    if (capturedRef.current) return
    const box = getGuideBox()
    const frames = framesRef.current
    const best = frames.best
    if (!box || !best) return
    const source: FrameSource = best.canvas
    try {
      const still = captureFrame(source, box.viewport, box.guide, 'camera', 0)
      attachSuggestion(still, pickGuess(frames.reads))
      capturedRef.current = true
      navigator.vibrate?.([18, 40, 18])
      onCaptureRef.current(still, best.qr)
    } catch {
      setStatus('error')
    }
  }, [getGuideBox])

  // Open the camera straight away (the guide before this page asked for it), unless a photo is shown.
  const imageRef = useRef(image)
  useEffect(() => {
    if (!imageRef.current) void startCamera()
  }, [startCamera])

  // Release the camera when the page is hidden and on unmount.
  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && streamRef.current) {
        stopCamera()
        setStatus('idle')
      } else if (!document.hidden && !imageRef.current && feedRef.current === 'live' && !streamRef.current) void startCamera()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      stopCamera()
    }
  }, [stopCamera, startCamera])

  useEffect(() => {
    imageRef.current = image
    if (image) stopCamera()
  }, [image, stopCamera])

  /** The feed is on screen. */
  const previewing = !image && (status === 'simulation' || (status === 'live' && videoPlaying))
  const feedVisible = !image && (status === 'live' || status === 'simulation')

  // Lay out the orange box once a feed is showing (and again if the size changes).
  useEffect(() => {
    if (!feedVisible) return
    const el = viewfinderRef.current
    if (!el) return
    const side = el.clientWidth
    setViewSide(side)
    setCounterBox((prev) => (prev && side === viewSide ? fitInside(prev, { width: side, height: side }) : defaultCounterBox(side, status === 'simulation')))
  }, [feedVisible, status]) // eslint-disable-line react-hooks/exhaustive-deps

  // QR LOOP: read the QR code anywhere in the whole (unzoomed) frame.
  useEffect(() => {
    if (!previewing) return
    /** Full-resolution copy of the frame being checked (becomes the good frame if it qualifies). */
    let frame = document.createElement('canvas')
    let busy = false
    const timer = window.setInterval(async () => {
      const source = currentSource()
      if (busy || !source || capturedRef.current) return
      const s = sourceSize(source)
      if (!s.width || !s.height) return
      if (frame.width !== s.width || frame.height !== s.height) {
        frame.width = s.width
        frame.height = s.height
      }
      frame.getContext('2d')!.drawImage(source, 0, 0)
      const drawnAt = performance.now()
      busy = true
      try {
        const text = await decodeQr(frame, getVisibleRegion() ?? undefined)
        if (text && !capturedRef.current) {
          const changed = qrRef.current?.text !== text
          qrRef.current = { text, at: drawnAt }
          if (changed) onQrCodeRef.current(text)
          // Counts only once the server confirmed this QR code is the subscription's meter.
          const region = getCounterRegion()
          if (qrMatchRef.current === true && region) {
            // Is a number visible in the box in this very frame?
            const inBox = locateDigits(frame, s, region).inBox
            const readStart = performance.now()
            const reads = await readNumber(frame, region, digits)
            const confidence = Math.max(0, reads?.paddle?.confidence ?? 0, reads?.tesseract?.confidence ?? 0)
            const read = !!(reads?.paddle || reads?.tesseract)
            if (read || inBox) numberSeenRef.current = performance.now()
            if (SHOW_DEBUG) {
              const value = reads?.paddle?.value ?? reads?.tesseract?.value
              setFrameDebug(
                `frames ${framesRef.current.count + (read || inBox ? 1 : 0)}/${FRAMES_NEEDED} · OCR ${value ? `${value} ${Math.round(confidence * 100)}%` : reads ? 'none' : 'not ready'} in ${Math.round(performance.now() - readStart)} ms · band ${inBox ? 'in box' : 'no'}`,
              )
            }
            if (!capturedRef.current && (read || inBox)) {
              const counted = framesRef.current
              counted.count++
              if (reads) counted.reads.push(reads)
              if (!counted.best || confidence >= counted.best.confidence) {
                const previous = counted.best?.canvas
                counted.best = { canvas: frame, confidence, qr: text }
                frame = previous ?? document.createElement('canvas')
              }
              // Enough frames: «رفتن به مرحله بعد» turns on; the camera keeps running and the best frame may still improve.
              setProgress(Math.min(1, counted.count / FRAMES_NEEDED))
            }
          }
        }
      } catch {
        // no code in this frame
      } finally {
        busy = false
      }
    }, QR_SCAN_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [previewing, status, capture, digits]) // eslint-disable-line react-hooks/exhaustive-deps

  // CHECK LOOP: picture quality + digit position + QR state → instruction and countdown.
  useEffect(() => {
    if (!previewing) return
    const analysisCanvas = document.createElement('canvas')
    analysisCanvas.width = analysisCanvas.height = ANALYSIS_SIZE
    let previousGray: Float32Array | null = null
    let darkTicks = 0
    let hazyTicks = 0
    let shown: Guidance = 'start'
    let candidate: Guidance = 'start'
    let candidateTicks = 0

    const timer = window.setInterval(() => {
      if (capturedRef.current) return
      const source = currentSource()
      const box = getGuideBox()
      const region = getCounterRegion()
      if (!source || !box || !region) return
      const now = performance.now()

      // Picture quality (whole viewfinder).
      const ctx = drawGuideRegion(source, box.viewport, box.guide, analysisCanvas)
      if (!ctx) return
      const { quality: q, gray } = analyzeFrame(ctx.getImageData(0, 0, ANALYSIS_SIZE, ANALYSIS_SIZE).data, previousGray)
      previousGray = gray
      let mean = 0
      for (const v of gray) mean += v
      mean /= gray.length
      let variance = 0
      for (const v of gray) variance += (v - mean) ** 2
      const contrast = Math.sqrt(variance / gray.length)
      darkTicks = q.issue === 'dark' ? darkTicks + 1 : 0
      const steady = q.motion <= QUALITY_THRESHOLDS.maxMotion
      hazyTicks = q.issue !== 'dark' && steady && contrast < HAZY_CONTRAST && q.sharpness < QUALITY_THRESHOLDS.minSharpness ? hazyTicks + 1 : 0
      if (darkTicks === DARK_TICKS_FOR_TORCH && !torchTouchedRef.current) {
        const track = streamRef.current?.getVideoTracks()[0]
        if (track && hasTorch(track)) void setTorch(track, true).then((ok) => ok && setTorchOn(true))
      }
      const quality: QualityCondition =
        q.issue === 'dark' ? 'dark' : hazyTicks >= HAZY_TICKS_FOR_DIRTY_LENS ? 'dirtyLens' : q.issue === 'motion' || q.issue === 'blur' ? 'blurry' : 'ok'

      // Digits: a digit band centred in the box, or a recent OCR read of a number.
      const size = sourceSize(source)
      const found = locateDigits(source, size, region)
      setPlacement(found)
      const seenAt = numberSeenRef.current
      const digitsState: DigitsCondition = found.inBox || (seenAt > 0 && now - seenAt < NUMBER_SEEN_MS) ? 'ok' : 'missing'

      // QR: read recently and confirmed by the server?
      const qr = qrRef.current
      const age = qr ? now - qr.at : Infinity
      const qrState: QrCondition =
        age < QR_VISIBLE_MS
          ? qrMatchRef.current === true
            ? 'ok'
            : qrMatchRef.current === false
              ? 'mismatch'
              : 'checking'
          : age < QR_UNCLEAR_MS
            ? 'unclear'
            : 'missing'

      const current: Conditions = { qr: qrState, digits: digitsState, quality }
      setConditions((prev) => (prev.qr === current.qr && prev.digits === current.digits && prev.quality === current.quality ? prev : current))

      // Instruction: change only after it is the same for two checks (no flicker).
      const next = guidanceFor(current)
      if (next === candidate) candidateTicks++
      else {
        candidate = next
        candidateTicks = 1
      }
      if (next !== shown && (candidateTicks >= 2 || next === 'ready')) {
        shown = next
        setGuidance(next)
      }
    }, ANALYSIS_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [previewing, status, getGuideBox, getCounterRegion]) // eslint-disable-line react-hooks/exhaustive-deps

  // DEMO CAMERA: a drawn meter (with its QR sticker) drifting into place.
  const demoQr = useRef<boolean[][] | undefined>(undefined)
  useEffect(() => {
    if (status !== 'simulation' || image) return
    const canvas = simCanvasRef.current
    const viewfinder = viewfinderRef.current
    if (!canvas || !viewfinder) return
    if (demoQrSerial && !demoQr.current) demoQr.current = encodeNumericQr(demoQrSerial)
    const ctx = canvas.getContext('2d')!
    const meterDigits = '12345'.slice(0, digits).padStart(digits, '0')
    const easeOut = (x: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3)
    const start = performance.now()
    let frame = 0
    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const side = viewfinder.clientWidth
      if (canvas.width !== Math.round(side * dpr)) canvas.width = canvas.height = Math.round(side * dpr)
      const t = (now - start) / 1000
      const zoom = 0.6 + 0.4 * easeOut(t / 1.6)
      const shake = 6 * (1 - easeOut(t / 2.2))
      const radius = (side / 2) * 0.9 * zoom
      const cx = side / 2 + Math.sin(t * 5.3) * shake
      const cy = side / 2 - radius * 0.12 + Math.cos(t * 4.1) * shake * 0.7
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      // 4-digit meters show 3 red drums after the black digits.
      drawSimulatedMeter(ctx, side, side, cx, cy, radius * 1.08, meterDigits, digits === 4 ? '678' : '67', t, radius, demoQr.current)
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [status, image, digits, demoQrSerial])

  const retake = () => {
    onRetake()
    liveScan.restart()
    capturedRef.current = false
    qrRef.current = null
    framesRef.current = noFrames()
    setProgress(0)
    setGuidance('start')
    if (feedRef.current === 'simulation') setStatus('simulation')
    else void startCamera()
  }

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0]
    torchTouchedRef.current = true
    if (track && (await setTorch(track, !torchOn))) {
      setTorchOn(!torchOn)
      setTorchUnsupported(false)
      setTorchAvailable(true)
    } else {
      setTorchUnsupported(true)
    }
  }

  // ---------------------------------------------------------------- background reading (suggestion only)
  useScanModels(true)
  // The continuous reader is only for the tuning panel; the counted frames are read in the QR loop.
  const liveScan = useLiveScan(currentSource, getCounterRegion, SHOW_TUNING && previewing && counterBox != null)
  useEffect(() => {
    if (liveScan.result && previewing) liveScan.restart()
  }, [liveScan.result, previewing]) // eslint-disable-line react-hooks/exhaustive-deps

  const problem = status === 'unsupported' ? UNSUPPORTED_MESSAGES[unsupportedReason] : isCameraError(status) ? ERROR_MESSAGES[status] : null
  const ready = progress > 0
  /** Enough good frames: the next step may be taken. */
  const complete = progress >= 1
  const boxColor = ready ? '#16856D' : '#F36F21'
  const hintTop = counterBox && viewSide ? (counterBox.y + counterBox.height + 64 < viewSide ? counterBox.y + counterBox.height + 10 : Math.max(8, counterBox.y - 58)) : 0
  const strip = SHOW_TUNING && placement?.strip ? toView(placement.strip) : null

  // Camera refused / unavailable: explain how to fix it (no viewfinder).
  if (!image && (status === 'denied' || (problem && status !== 'idle' && status !== 'starting'))) {
    return <CameraProblem denied={status === 'denied'} message={problem} onRetry={startCamera} onDemo={SHOW_DEMO_TOOLS ? startSimulation : undefined} />
  }

  return (
    <div className="flex w-full flex-col items-center">
      <div className="relative" style={{ width: size ?? 'min(78vw, 300px)' }}>
        <div
          ref={viewfinderRef}
          style={{ contain: 'paint', transform: 'translateZ(0)' }}
          className={cn('relative isolate aspect-square w-full overflow-hidden rounded-[20px]', image || feedVisible ? 'bg-ink-950' : 'border-2 border-dashed border-[#D8D4D0] bg-white')}
        >
          <video
            ref={videoRef}
            playsInline
            muted
            autoPlay
            onPlaying={() => {
              setVideoPlaying(true)
              if (hasTorch(streamRef.current?.getVideoTracks()[0])) setTorchAvailable(true)
            }}
            className={cn('absolute inset-0 h-full w-full object-cover', feedVisible && status === 'live' ? 'opacity-100' : 'opacity-0')}
            style={pageZoom > 1 ? { transform: `scale(${pageZoom})`, transformOrigin: '50% 50%' } : undefined}
          />
          {status === 'simulation' && !image && <canvas ref={simCanvasRef} className="absolute inset-0 h-full w-full" />}
          {feedVisible && counterBox && (
            <CounterBox
              rect={counterBox}
              bounds={{ width: viewSide, height: viewSide }}
              color={boxColor}
              chip={null}
              label={conditions.digits === 'ok' ? null : 'ارقام کنتور اینجا'}
              pulse={!ready}
              onChange={setCounterBox}
            />
          )}
          {strip && (
            <div className="pointer-events-none absolute z-[6] border border-dashed border-sky-300" style={{ left: strip.x, top: strip.y, width: strip.width, height: strip.height }} />
          )}
          {/* The live instruction, right under the orange box. */}
          {feedVisible && counterBox && (
            <p
              aria-live="polite"
              className={cn(
                'pointer-events-none absolute left-1/2 z-[7] w-max max-w-[84%] -translate-x-1/2 rounded-[10px] px-2.5 py-1.5 text-center text-[12.5px] font-medium leading-5 text-white backdrop-blur-sm transition-colors',
                ready ? 'bg-success/90' : guidance === 'qrMismatch' ? 'bg-danger/90' : 'bg-black/60',
              )}
              style={{ top: hintTop }}
            >
              {complete ? 'تصویر آماده است؛ «رفتن به مرحله بعد» را بزنید.' : GUIDANCE_TEXT[guidance]}
            </p>
          )}
          {image && <img src={image.crop} alt="عکس صفحه کنتور" className="anim-fade absolute inset-0 h-full w-full object-cover" />}
          {(feedVisible || image) && <div className="pointer-events-none absolute inset-0 rounded-[20px] shadow-[inset_0_0_0_3px_rgba(255,255,255,.9),inset_0_0_40px_rgba(0,0,0,.35)]" />}
          {image && saving && (
            <div className="absolute inset-0 grid place-items-center bg-black/35">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[12.5px] text-white">
                <Spinner className="h-3.5 w-3.5" /> در حال ذخیره عکس…
              </span>
            </div>
          )}
          {!image && !feedVisible && (
            <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
              <Spinner className="h-7 w-7 text-brand" />
              <p className="mt-3 text-[13px] text-mute">در حال باز کردن دوربین…</p>
            </div>
          )}
          {status === 'live' && !videoPlaying && !image && (
            <div className="absolute inset-0 grid place-items-center">
              <Spinner className="h-7 w-7 text-white/80" />
            </div>
          )}
          {status === 'simulation' && !image && (
            <span className="absolute left-1/2 top-[7%] z-[7] -translate-x-1/2 whitespace-nowrap rounded-full bg-black/55 px-2.5 py-1 text-[10.5px] text-[#F6D9A3]">حالت نمایشی</span>
          )}
        </div>
      </div>

      <div className="mt-4 flex w-full flex-col items-center">
        {image ? (
          !saving && (
            <button type="button" onClick={retake} className="inline-flex h-9 items-center gap-2 rounded-[10px] px-4 text-[14px] font-medium text-brand hover:bg-brand-50">
              <RotateCcwIcon size={16} /> عکس دوباره
            </button>
          )
        ) : feedVisible ? (
          <div className="flex w-full items-stretch gap-2">
            <StatusPill
              icon={<QrCodeIcon size={16} />}
              tone={conditions.qr === 'ok' ? 'ok' : conditions.qr === 'mismatch' ? 'bad' : conditions.qr === 'checking' ? 'busy' : 'wait'}
              label={conditions.qr === 'ok' ? 'QR تأیید شد' : conditions.qr === 'mismatch' ? 'QR نامعتبر' : conditions.qr === 'checking' ? 'بررسی QR' : 'QR پیدا نشد'}
            />
            <StatusPill
              icon={<HashIcon size={16} />}
              tone={conditions.digits === 'ok' ? 'ok' : 'wait'}
              label={conditions.digits === 'ok' ? 'ارقام داخل کادر' : 'ارقام خارج از کادر'}
            />
            <button
              type="button"
              onClick={toggleTorch}
              aria-pressed={torchOn}
              aria-label={torchOn ? 'خاموش کردن چراغ‌قوه' : 'روشن کردن چراغ‌قوه'}
              title={torchOn ? 'خاموش کردن چراغ‌قوه' : 'روشن کردن چراغ‌قوه'}
              className={cn(
                'grid w-12 shrink-0 place-items-center rounded-[11px] border transition-colors',
                torchOn ? 'border-ink bg-ink text-white' : 'border-line bg-white text-ink',
                !torchAvailable && !torchOn && 'text-mute',
              )}
            >
              {torchOn ? <ZapIcon size={20} /> : <ZapOffIcon size={20} />}
            </button>
          </div>
        ) : null}
        {feedVisible && !image && <NextStepButton progress={progress} onPress={capture} />}
        {torchUnsupported && !image && <p role="status" className="mt-1.5 text-center text-[12px] text-[#8A5A06]">این مرورگر اجازه روشن کردن چراغ‌قوه را نمی‌دهد.</p>}
        {!image && !feedVisible && SHOW_DEMO_TOOLS && status !== 'starting' && (
          <button type="button" onClick={startSimulation} className="mt-2 inline-flex h-10 items-center gap-1.5 px-3 text-[12.5px] text-mute hover:text-ink">
            <FlaskConicalIcon size={14} /> حالت نمایشی (بدون دوربین)
          </button>
        )}
      </div>

      {SHOW_DEBUG && (frameDebug || cameraDebug) && (
        <p dir="ltr" className="mt-3 w-full rounded-[10px] bg-black/80 px-3 py-2 font-mono text-[11px] leading-5 text-white">
          {cameraDebug}
          {cameraDebug && frameDebug && <br />}
          {frameDebug}
        </p>
      )}
      {SHOW_TUNING && <ScanTuningPanel scan={liveScan} className="mt-4 w-full" />}
    </div>
  )
}

/**
 * «رفتن به مرحله بعد»: always shown under the live camera. Disabled while the
 * good frames are being counted (its background fills as they are), enabled
 * once there are enough — the camera stays live until it is pressed.
 */
function NextStepButton({ progress, onPress }: { progress: number; onPress: () => void }) {
  const complete = progress >= 1
  return (
    <button
      type="button"
      disabled={!complete}
      onClick={onPress}
      aria-live="polite"
      className={cn(
        'relative mt-3 flex h-[54px] w-full select-none items-center justify-center gap-2 overflow-hidden rounded-[11px] text-[15px] font-semibold transition-[background-color,color,transform] duration-200',
        complete ? 'anim-scale bg-brand text-white shadow-[0_10px_22px_-12px_rgba(212,89,26,.7)] active:scale-[.985]' : 'cursor-not-allowed bg-[#E7E5E3] text-[#8C8784]',
      )}
    >
      {!complete && (
        <span aria-hidden="true" className="absolute inset-y-0 start-0 bg-success/25 transition-[width] duration-200" style={{ width: `${Math.round(progress * 100)}%` }} />
      )}
      <span className="relative inline-flex items-center gap-2">
        {complete ? (
          <>
            رفتن به مرحله بعد
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </>
        ) : progress > 0 ? (
          <>
            <Spinner className="h-4 w-4" /> در حال بررسی تصویر… {toFaDigits(Math.round(progress * FRAMES_NEEDED))} از {toFaDigits(FRAMES_NEEDED)}
          </>
        ) : (
          'رفتن به مرحله بعد'
        )}
      </span>
    </button>
  )
}

const toFaDigits = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)])

/** QR / digits state, each on its own, with its colour. */
function StatusPill({ icon, tone, label }: { icon: ReactNode; tone: 'ok' | 'bad' | 'busy' | 'wait'; label: string }) {
  return (
    <span
      className={cn(
        'flex h-12 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-[11px] border px-2 text-[12.5px] font-semibold transition-colors',
        tone === 'ok' && 'border-success/30 bg-[#E3F2EE] text-success',
        tone === 'bad' && 'border-danger/30 bg-danger-50 text-danger',
        tone === 'busy' && 'border-line bg-white text-[#5B5F61]',
        tone === 'wait' && 'border-amber/30 bg-amber-50 text-[#8A5A06]',
      )}
    >
      {tone === 'ok' ? <CheckIcon size={15} strokeWidth={2.8} /> : tone === 'bad' ? <XIcon size={15} strokeWidth={2.8} /> : tone === 'busy' ? <Spinner className="h-3.5 w-3.5" /> : icon}
      <span className="truncate">{label}</span>
    </span>
  )
}

/** Camera access refused (with how to allow it again) or not available. */
function CameraProblem({ denied, message, onRetry, onDemo }: { denied: boolean; message: string | null; onRetry: () => void; onDemo?: () => void }) {
  return (
    <div className="anim-rise w-full rounded-[16px] border border-line bg-white p-5">
      <div className="flex items-center gap-3">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-brand-50 text-brand">
          <CameraIcon size={22} />
        </span>
        <h2 className="text-[16px] font-bold text-navy">{denied ? 'دسترسی به دوربین داده نشده است' : 'دوربین در دسترس نیست'}</h2>
      </div>
      {denied ? (
        <div className="mt-3 space-y-2.5 text-[13px] leading-6 text-[#4A5054]">
          <p>برای ثبت کنتورخوانی، سامانه به دوربین گوشی نیاز دارد. دسترسی را دوباره فعال کنید:</p>
          <p className="flex gap-2 rounded-[10px] bg-paper px-3 py-2">
            <SettingsIcon size={16} className="mt-1 shrink-0 text-navy" />
            <span>
              <b className="text-ink">آیفون:</b> در Safari روی «aA» کنار نشانی صفحه بزنید ← Website Settings ← Camera ← Allow.
            </span>
          </p>
          <p className="flex gap-2 rounded-[10px] bg-paper px-3 py-2">
            <SettingsIcon size={16} className="mt-1 shrink-0 text-navy" />
            <span>
              <b className="text-ink">اندروید:</b> در Chrome روی نماد کنار نشانی صفحه بزنید ← Permissions ← Camera ← Allow.
            </span>
          </p>
          <p className="text-[12px] text-mute">اگر پیوند را داخل تلگرام یا برنامه دیگری باز کرده‌اید، آن را در Safari یا Chrome باز کنید.</p>
        </div>
      ) : (
        <p className="mt-3 text-[13px] leading-6 text-[#4A5054]">{message}</p>
      )}
      <Button onClick={onRetry} icon={<RotateCcwIcon size={18} />} className="mt-4">
        تلاش دوباره
      </Button>
      {onDemo && (
        <button type="button" onClick={onDemo} className="mx-auto mt-2 flex h-10 items-center gap-1.5 px-3 text-[12.5px] text-mute hover:text-ink">
          <FlaskConicalIcon size={14} /> حالت نمایشی (بدون دوربین)
        </button>
      )}
    </div>
  )
}

type CountedFrames = {
  count: number
  reads: FrameReads[]
  best: { canvas: HTMLCanvasElement; confidence: number; qr: string } | null
}
const noFrames = (): CountedFrames => ({ count: 0, reads: [], best: null })

/** Reads the number in `region` of this frame with the switched-on, loaded models (null if none is ready). */
async function readNumber(source: HTMLCanvasElement, region: ScanRect, digits: number): Promise<FrameReads | null> {
  const settings = getScanSettings()
  const { models, state } = getModels()
  const switches = { paddle: settings.models.paddle && state.paddle === 'ready', tesseract: settings.models.tesseract && state.tesseract === 'ready' }
  if (!switches.paddle && !switches.tesseract) return null
  try {
    const out = await readBox(source, region, models, switches, { checkFocus: false, digits })
    return out.kind === 'read' ? { paddle: out.paddle, tesseract: out.tesseract } : null
  } catch {
    return null
  }
}
