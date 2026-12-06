/** Pure helpers for the reading flow (design's `Ac`, `Ef`, `jp`). */

/** Above this many m³ in one period the reading counts as high usage. */
const HIGH_USAGE_M3 = 150

export type ReadingCheck = {
  status: 'empty' | 'too-short' | 'ok'
  /** The new reading is lower than the previous one (rollover or a misread digit). */
  lowerThanPrevious: boolean
  /** m³ used this period; null when unknown or negative. */
  consumption: number | null
  highUsage: boolean
}

/**
 * Validates a reading (Latin digits) against the previous one (design's `Ac`).
 * Without a previous reading (first record) there is nothing to compare.
 */
export function checkReading(reading: string, previousReading: string | null): ReadingCheck {
  if (!reading) return { status: 'empty', lowerThanPrevious: false, consumption: null, highUsage: false }
  if (reading.length < 4) return { status: 'too-short', lowerThanPrevious: false, consumption: null, highUsage: false }
  if (previousReading == null) return { status: 'ok', lowerThanPrevious: false, consumption: null, highUsage: false }
  const current = Number.parseInt(reading, 10)
  const previous = Number.parseInt(previousReading, 10)
  const lowerThanPrevious = current < previous
  const consumption = lowerThanPrevious ? null : current - previous
  return {
    status: 'ok',
    lowerThanPrevious,
    consumption,
    highUsage: consumption !== null && consumption > HIGH_USAGE_M3,
  }
}

/** Left-pads a reading with zeros to the meter's digit count (design's `Ef`). */
export function padReading(reading: string, digits: number): string {
  return reading.length >= digits ? reading : reading.padStart(digits, '0')
}

/** «48 •••• 69» — hides the middle of a subscription number (design's `jp`). */
export function maskSubscriptionId(id: string): string {
  if (id.length <= 4) return id
  const keep = id.length <= 8 ? 2 : 3
  return `${id.slice(0, keep)} •••• ${id.slice(-keep)}`
}
