/**
 * Shapes shared by the reading flow (writes) and the admin panel (reads).
 * Taken from the designs' demo data so the backend can later return the same.
 */

/** Every meter in this rollout has a fixed 5-digit counter. */
export const METER_DIGITS = 5

/** Subscription numbers are 8 digits, printed on the water bill. */
export const SUBSCRIPTION_DIGITS = 8

export type Subscription = {
  id: string
  address: string
  utilityName: string
  /** «خانگی» / «تجاری» */
  type: string
  period: { label: string; code: string }
  status: 'pending' | 'submitted'
  /** Display string, e.g. «۲۰ آبان ۱۴۰۵». */
  deadline: string
  /** METER_DIGITS long, zero-padded; null when there is no prior record (first reading). */
  previousReading: string | null
  previousReadingDate: string | null
  meterDigits: number
  /**
   * A meter (QR serial) is on file for this subscription: the reading is
   * accepted only with that meter's QR code.
   */
  meterRegistered?: boolean
}

/** Result of checking a scanned meter QR code against a subscription. */
export type MeterCheck = {
  serial: string | null
  /** true = this subscription's meter, false = another meter, null = no meter on file to compare with. */
  match: boolean | null
}

export type SubmissionStatus = 'pending' | 'approved' | 'rejected'

/** How the reading was entered: read from the photo by the models, or typed. */
export type EntryMethod = 'auto' | 'manual'

export type Submission = {
  id: string
  subscriptionId: string
  address: string
  district: string
  type: string
  periodCode: string
  periodLabel: string
  submittedAt: Date
  digits: number
  /** null = no prior record: this is the subscription's first (new) reading. */
  previousReading: string | null
  /** Consumption of the last periods, oldest first (m³). */
  history: number[]
  /**
   * Demo records only: the number "printed" on the synthetic meter photo.
   * Real submissions carry `photoUrl` instead.
   */
  photoReading?: string
  /** Cropped meter photo the subscriber took (data URL). */
  photoUrl?: string
  /** What the models read; null when entered manually. */
  ocrReading: string | null
  ocrConfidence: number | null
  /** Which model decided (real submissions only). */
  ocrEngine?: string
  entry: EntryMethod
  /** What the subscriber finally submitted. */
  reading: string
  rolloverAcknowledged: boolean
  status: SubmissionStatus
  trackingCode?: string
  reviewedAt?: Date
  reviewer?: string
  rejectReason?: string
  /** Set when a reviewer approves a different number than submitted. */
  approvedReading?: string
  /** Serial read from the meter's QR code. */
  meterSerial?: string
  /** true = the QR matched the subscription's meter; null = no meter on file. */
  meterVerified?: boolean | null
  /**
   * Set by the admin panel when the subscriber sent this period's reading more
   * than once: how many times. Only the latest is listed (see mergeBySubscription).
   */
  attempts?: number
  /** Ids of the earlier submissions merged into this row, newest first. */
  earlierIds?: string[]
}

/** A subscriber's personal link (/r/{token}) opened: whose it is, and the receipt if already submitted. */
export type ReadingSession = {
  token: string
  subscription: Subscription
  expiresAt: Date
  /** This period's reading, when the subscriber already submitted it. */
  receipt: SubmitReadingResult | null
}

/** Why a link can't be used. */
export type LinkProblem = 'invalid' | 'expired' | 'subscription_not_found'

/**
 * The number the app read from the photo — only ever a suggestion.
 * `confident`: passed the suggestion rule; `low`: the best guess, to be checked.
 */
export type ReadingSuggestion = {
  reading: string
  confidence: number
  engine: string
  level: 'confident' | 'low'
}

/** The photo the camera took automatically, as uploaded right away. */
export type UploadPhotoInput = {
  /** Generated once per capture; a retried upload returns the same photo. */
  clientId: string
  /** JPEG data URL. */
  photo: string
  capturedAt: Date
  /** Raw text of the meter's QR code (checked again by the server). */
  qrCode: string
  suggestion: ReadingSuggestion | null
}

/** What the reading flow sends on «تأیید و ثبت کنتورخوانی». */
export type SubmitReadingInput = {
  photoId: string
  reading: string
  /** "auto" = the subscriber used the suggested number as is. */
  entry: EntryMethod
  rolloverAcknowledged: boolean
  /** Generated once per confirmation; a retry returns the same receipt. */
  idempotencyKey: string
}

export type SubmitReadingResult = {
  trackingCode: string
  submittedAt: Date
  reading: string
  subscriptionId: string
  ocrReading: string | null
  manuallyCorrected: boolean
}

/** A subscription's reading link, as listed for staff (SMS text to send). */
export type AdminLink = {
  subscriptionId: string
  address: string
  phone: string | null
  /** the meters registered to this subscription (their QR codes) */
  meterSerials: string[]
  state: 'active' | 'expired' | 'none'
  token: string | null
  url: string | null
  smsText: string | null
  expiresAt: Date | null
  sentAt: Date | null
  submitted: boolean
}
