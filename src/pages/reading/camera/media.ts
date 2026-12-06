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
export async function openCamera(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia(CAMERA_CONSTRAINTS)
  } catch (err) {
    if (err instanceof DOMException && err.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
    }
    throw err
  }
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
