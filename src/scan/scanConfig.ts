import { METER_DIGITS } from '@/data/types'

/** Fixed scan settings (the adjustable ones live in settings.ts). */
export const SCAN_CONFIG = {
  /**
   * The counter always has this many digits. A read is the first this-many
   * digits, left to right, of a run at least this long (yooz-mobile accepted
   * any run of 4–9 digits).
   */
  digits: METER_DIGITS,
  /** Camera frames are read at most this often, ms. */
  frameInterval: 300,
} as const
