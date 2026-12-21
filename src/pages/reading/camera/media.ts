/**
 * getUserMedia helpers for the meter camera (design's `c1`, `o1`, `_f`, `s1`,
 * `Of`, `wf`).
 */

/** Why the camera cannot be used at all in this browser/context. */
export type CameraUnsupportedReason = 'insecure' | 'policy' | 'no-api'

/** Why opening the camera failed. */
export type CameraErrorKind = 'denied' | 'unavailable' | 'busy' | 'error'

/** Rear camera, Full-HD if possible. */
const CAMERA_CONSTRAINTS: MediaStreamConstraints = {
  video: {
    facingMode: { ideal: 'environment' },
    width: { ideal: 1920 },
    height: { ideal: 1080 },
  },
  audio: false,
}

type PermissionsPolicyDocument = Document & {
  permissionsPolicy?: { allowsFeature(feature: string): boolean }
  featurePolicy?: { allowsFeature(feature: string): boolean }
}

/** Can this page use the camera at all? (design's `c1`) */
export function checkCameraSupport(): { ok: true } | { ok: false; reason: CameraUnsupportedReason } {
  if (typeof window === 'undefined') return { ok: false, reason: 'no-api' }
  if (!window.isSecureContext) return { ok: false, reason: 'insecure' }
  if (!navigator.mediaDevices?.getUserMedia) return { ok: false, reason: 'no-api' }
  const doc = document as PermissionsPolicyDocument
  const policy = doc.permissionsPolicy ?? doc.featurePolicy
  try {
    if (policy && !policy.allowsFeature('camera')) return { ok: false, reason: 'policy' }
  } catch {
    // Older implementations throw for unknown features; assume allowed.
  }
  return { ok: true }
}

/** Opens the rear camera; retries without the resolution hint if it is rejected (design's `o1`). */
async function openDefaultCamera(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    }
    throw err
  }
}

const IS_ANDROID = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
/** The rear camera chosen on this phone before (Android only). */
const DEVICE_KEY = 'yooz.cameraDevice.v1'

async function openDevice(deviceId: string): Promise<MediaStream | null> {
  try {
    const video = CAMERA_CONSTRAINTS.video as MediaTrackConstraints
    return await navigator.mediaDevices.getUserMedia({ video: { ...video, facingMode: undefined, deviceId: { exact: deviceId } }, audio: false })
  } catch {
    return null
  }
}

/** The number in an Android camera label ("camera2 0, facing back" → 0), or Infinity. */
function cameraNumber(label: string): number {
  const m = /camera2?\s*(\d+)/i.exec(label)
  return m ? Number(m[1]) : Infinity
}

/**
 * On phones with several rear cameras, Chrome on Android often opens the
 * ultra-wide or telephoto one, which cannot focus on a meter a hand's length
 * away: the picture stays blurry and the QR code is never read. The main rear
 * camera is the one with the lowest number in its label. Returns its id when
 * `stream` is not already using it.
 */
async function mainRearCamera(stream: MediaStream): Promise<string | null> {
  try {
    const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput' && d.deviceId)
    const rear = devices.filter((d) => /back|rear|environment/i.test(d.label))
    if (rear.length < 2) return null
    const main = rear.reduce((a, b) => (cameraNumber(b.label) < cameraNumber(a.label) ? b : a))
    if (cameraNumber(main.label) === Infinity) return null
    const current = stream.getVideoTracks()[0]?.getSettings().deviceId
    return main.deviceId !== current ? main.deviceId : null
  } catch {
    return null
  }
}

/** Asks for continuous autofocus where the camera lets the page choose. */
async function preferContinuousFocus(track: MediaStreamTrack | undefined) {
  if (!track || typeof track.getCapabilities !== 'function') return
  try {
    const caps = track.getCapabilities() as MediaTrackCapabilities & { focusMode?: string[] }
    if (caps.focusMode?.includes('continuous')) {
      await track.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] })
    }
  } catch {
    // not supported: keep the camera's own focus
  }
}

/**
 * Opens the rear camera. On Android it then makes sure it is the main rear
 * camera (see mainRearCamera) and remembers it for next time.
 */
export async function openCamera(): Promise<MediaStream> {
  let stream: MediaStream | null = null
  if (IS_ANDROID) {
    const saved = localStorage.getItem(DEVICE_KEY)
    if (saved) stream = await openDevice(saved)
  }
  stream ??= await openDefaultCamera()
  if (IS_ANDROID) {
    const main = await mainRearCamera(stream)
    if (main) {
      stopStream(stream)
      stream = (await openDevice(main)) ?? (await openDefaultCamera())
    }
    const id = stream.getVideoTracks()[0]?.getSettings().deviceId
    if (id) localStorage.setItem(DEVICE_KEY, id)
  }
  await preferContinuousFocus(stream.getVideoTracks()[0])
  return stream
}

/** One line about the open camera, for `?debug`. */
export function describeCamera(stream: MediaStream): string {
  const track = stream.getVideoTracks()[0]
  if (!track) return 'no video track'
  const s = track.getSettings() as MediaTrackSettings & { focusMode?: string }
  return `${track.label || 'camera'} · ${s.width ?? '?'}×${s.height ?? '?'} · focus ${s.focusMode ?? '?'}`
}

/** Stops every track of a stream (design's `_f`). */
export function stopStream(stream: MediaStream | null | undefined) {
  stream?.getTracks().forEach((track) => track.stop())
}

/** Maps a getUserMedia error to what we tell the user (design's `s1`). */
export function classifyCameraError(err: unknown): CameraErrorKind {
  const name = err instanceof DOMException ? err.name : (err as { name?: string } | null)?.name
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'PermissionDeniedError':
      return 'denied'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'unavailable'
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy'
    default:
      return 'error'
  }
}

type TorchCapabilities = MediaTrackCapabilities & { torch?: boolean }

/** Does this video track have a controllable torch? (design's `Of`) */
export function hasTorch(track: MediaStreamTrack | null | undefined): boolean {
  if (!track || typeof track.getCapabilities !== 'function') return false
  try {
    return !!(track.getCapabilities() as TorchCapabilities).torch
  } catch {
    return false
  }
}

/** Turns the torch on/off; resolves to whether it worked (design's `wf`). */
export async function setTorch(track: MediaStreamTrack, on: boolean): Promise<boolean> {
  try {
    await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
    return true
  } catch {
    return false
  }
}
