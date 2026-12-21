import { useMemo } from 'react'
import { cn } from '@/lib/fa'
import { CameraOffIcon } from '../icons'
import { syntheticMeterPhoto } from '../lib/meterPhoto'

type Props = {
  /** A submission, or anything with its photo fields (e.g. a verified reading). */
  submission: { id: string; photoUrl?: string | null; photoReading?: string }
  /** Pixel size of the synthetic drawing (demo records). */
  size: number
  /** Size and rounding; the fit (cover / contain) is chosen here. */
  className: string
  alt?: string
  loading?: 'lazy' | 'eager'
}

/**
 * The meter photo of a submission: the subscriber's real crop when there is
 * one, otherwise the design's synthetic drawing (demo records), otherwise a
 * placeholder (the photo did not fit in local storage).
 */
export function MeterPhoto({ submission, size, className, alt = '', loading }: Props) {
  const { id, photoUrl, photoReading } = submission
  const synthetic = useMemo(
    () => (!photoUrl && photoReading ? syntheticMeterPhoto(id, photoReading, size) : null),
    [id, photoUrl, photoReading, size],
  )

  if (photoUrl) {
    // Real photos are a crop of the counter (wide), so fit rather than fill.
    return (
      <img
        src={photoUrl}
        alt={alt}
        loading={loading}
        className={cn(className, 'bg-ink-950 object-contain')}
      />
    )
  }
  if (synthetic) return <img src={synthetic} alt={alt} loading={loading} className={cn(className, 'object-cover')} />
  return (
    <div
      role={alt ? 'img' : undefined}
      aria-label={alt || undefined}
      className={cn(className, 'grid place-items-center bg-ink-950 text-white/40')}
    >
      <CameraOffIcon size={size > 200 ? 32 : 18} />
    </div>
  )
}
