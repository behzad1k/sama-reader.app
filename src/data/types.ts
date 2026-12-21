/**
 * Shapes shared by the reading flow (writes) and the admin panel (reads).
 * Taken from the designs' demo data so the backend can later return the same.
 */

/**
 * Black (m³) digits on a meter's counter: 5 by default; some meters have 4
 * (followed by 3 red drums). Set per subscription (`meterDigits`).
 */
export const METER_DIGITS = 5
export const METER_DIGIT_OPTIONS = [4, 5] as const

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
  /** meterDigits long, zero-padded; null when there is no prior record (first reading). */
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
export type LinkProblem = 'invalid' | 'expired' | 'subscription_not_found' | 'unavailable'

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
  /** The subscription's current period (by its type's reading cycle). */
  periodLabel?: string
}

// ---------------------------------------------------------------- staff panel

/**
 * Panel roles. What each may do: ROLE_PERMISSIONS (same table on the server).
 * `manager`: the manager dashboard (/manager) only — verified readings, no addresses or phone numbers.
 */
export type Role = 'admin' | 'reviewer' | 'operator' | 'viewer' | 'manager'
export type Permission =
  | 'dashboard'
  | 'readings.view'
  | 'readings.review'
  | 'subscribers.view'
  | 'subscribers.manage'
  | 'links.manage'
  | 'settings.manage'
  | 'users.manage'
  /** the manager dashboard */
  | 'manager.view'
  /** reading cycles per subscriber type, reading costs */
  | 'program.manage'
  /** final readings for subscribers moving out */
  | 'final.request'
  /** organizations (manager accounts): their plan dates and reading limits */
  | 'orgs.manage'

/** The signed-in staff member. `builtIn`: the server's ADMIN_PASSWORD account (username admin). */
export type StaffMe = {
  id: number
  username: string
  displayName: string
  role: Role
  builtIn: boolean
  permissions: Permission[]
  /** The organization this account belongs to (managers); null = every subscriber (our own staff). */
  org: OrgPlan | null
  /** Only these districts of the organization; empty = all of them. */
  districts: string[]
}

/** A panel user, as listed for admins. */
export type StaffUser = {
  id: number
  username: string
  displayName: string
  role: Role
  active: boolean
  createdAt: Date
  lastLoginAt: Date | null
  /** Managers: the organization whose dashboard they see (null = all subscribers). */
  orgId: number | null
  /** Managers: only these districts of it (empty = all). */
  districts: string[]
}

export type StaffUserInput = {
  username?: string
  displayName?: string
  password?: string
  role?: Role
  active?: boolean
  orgId?: number | null
  districts?: string[]
}

/**
 * Rules staff can change. min/maxConsumption: the allowed m³ between the
 * previous and the new reading («شرط جلوگیری»; null = no limit on that side;
 * not checked when the previous reading is zero). highUsageM3: a period's
 * consumption above it counts as high usage in the dashboard.
 */
export type AppSettings = {
  minConsumption: number | null
  maxConsumption: number | null
  highUsageM3: number
  /** Reading cycle (days) of subscriber types not in cycleDaysByType. */
  defaultCycleDays: CycleDays
  /** e.g. { «خانگی»: 30, «تولیدی»: 15 }. */
  cycleDaysByType: Record<string, CycleDays>
  /** Rial: one reading by an agent, and one through the app (null = not set). */
  fieldReadingCost: number | null
  digitalReadingCost: number | null
  updatedAt: Date | null
  updatedBy: string | null
}

/** How often a subscriber type is read: every 15 days, monthly, or every two months. */
export type CycleDays = 15 | 30 | 60
export const CYCLE_OPTIONS: CycleDays[] = [15, 30, 60]

export type ProgramSettingsInput = Pick<AppSettings, 'defaultCycleDays' | 'cycleDaysByType' | 'fieldReadingCost' | 'digitalReadingCost'> & {
  /** Save for this organization (staff not bound to one); an organization's manager always saves their own. Omitted: the defaults. */
  orgId?: number | null
}

// ---------------------------------------------------------------- organizations

/**
 * Where an organization's plan stands. Only `active` (and `limit_reached`, for
 * readings already counted) lets subscribers submit; a manager's dashboard is
 * open while `active` or `limit_reached`.
 */
export type OrgState = 'active' | 'not_started' | 'expired' | 'limit_reached' | 'suspended'

/**
 * A customer with its own manager dashboard («حساب مدیریتی»): a water company
 * (آب و فاضلاب قم) or a region (مناطق تهران). Its plan: from startsAt to endsAt
 * (a year, a month or less), with at most readingLimit readings (null = no limit).
 * A reading = one subscription's reading of one period, submitted in the plan.
 */
export type Organization = {
  id: number
  name: string
  startsAt: Date
  endsAt: Date
  readingLimit: number | null
  active: boolean
  note: string | null
  createdAt: Date
  subscribers: number
  managers: number
  readingsUsed: number
  state: OrgState
}

export type OrganizationInput = Pick<Organization, 'name' | 'startsAt' | 'endsAt' | 'readingLimit' | 'active'> & { note?: string | null }

/** An organization's plan, as its manager sees it. */
export type OrgPlan = Pick<Organization, 'id' | 'name' | 'startsAt' | 'endsAt' | 'readingLimit' | 'readingsUsed' | 'state'>

/** A subscriber as managed in the panel. */
export type Subscriber = {
  id: string
  address: string
  district: string
  type: string
  phone: string | null
  previousReading: string | null
  previousReadingDate: string | null
  /** 4 or 5 black digits. */
  meterDigits: number
  history: number[]
  meterSerials: string[]
  /** The organization (water company / region) it belongs to; null = none. */
  orgId: number | null
}

/** Create / update one subscriber. `replaceMeters`: meterSerials are its only meters. */
export type SubscriberInput = Omit<Subscriber, 'history' | 'previousReading' | 'orgId'> & {
  previousReading: string
  replaceMeters?: boolean
  /** Omitted: unchanged; null: no organization. */
  orgId?: number | null
}

// ---------------------------------------------------------------- manager dashboard

/** A reading for a subscriber moving out («کنتورخوانی پایانی»), and where it stands. */
export type FinalRequest = {
  id: number
  subscriptionId: string
  district: string
  type: string
  note: string | null
  requestedBy: string
  createdAt: Date
  sentAt: Date | null
  expiresAt: Date | null
  url: string | null
  smsText: string | null
  status: 'waiting' | 'submitted' | 'verified' | 'expired' | 'cancelled'
  /** The number read (the approved one once verified). */
  reading: string | null
  trackingCode: string | null
}

export type FinalRequestInput = { subscriptionId: string; note?: string; send?: boolean }
export type FinalRequestCreated = FinalRequest & { sent: boolean; hasPhone: boolean }

/** An approved reading, as the manager sees it (no address or phone). */
export type VerifiedReading = {
  id: string
  subscriptionId: string
  district: string
  type: string
  periodCode: string
  periodLabel: string
  submittedAt: Date
  reviewedAt: Date | null
  capturedAt: Date | null
  digits: number
  previousReading: string | null
  /** The verified number (a reviewer's correction when there was one). */
  reading: string
  /** What the subscriber submitted. */
  submittedReading: string
  rolloverAcknowledged: boolean
  ocrReading: string | null
  ocrConfidence: number | null
  entry: EntryMethod
  meterVerified: boolean | null
  /** The whole camera frame: the meter and around it. */
  photoUrl: string | null
  /** Demo records: the number drawn on a synthetic photo. */
  photoReading?: string
  /** m³ since the previous reading; null = nothing to compare with (new meter). */
  consumption: number | null
  /** The AI read the same number from the photo. */
  aiConfirmed: boolean
  /** A reviewer changed the number. */
  corrected: boolean
  /** A final reading (subscriber moving out). */
  final: boolean
}

/** A reading refused by «شرط جلوگیری». */
export type BlockedReading = {
  id: string
  subscriptionId: string
  district: string
  type: string
  periodCode: string
  reading: string
  previousReading: string | null
  digits: number
  consumption: number
  minConsumption: number | null
  maxConsumption: number | null
  at: Date
  photoUrl: string | null
}

/** Counts for one period (all readings, not only verified ones). */
export type PeriodStat = {
  periodCode: string
  periodLabel: string
  linksIssued: number
  linksSent: number
  linksOpened: number
  submitted: number
  approved: number
  rejected: number
  blocked: number
}

/** A subscriber as the manager sees it: no address or phone; whether a link was ever sent to it, and opened. */
export type ManagerSubscriber = { id: string; district: string; type: string; meterDigits: number; hasPhone: boolean; history: number[]; linkSent: boolean; linkOpened: boolean }

export type CurrentPeriod = { type: string; code: string; label: string; deadline: string; cycleDays: number }

export type ManagerOverview = {
  generatedAt: Date
  /** Whose dashboard this is: an organization, or null = every subscriber. */
  org: OrgPlan | null
  /** Staff not bound to an organization: the organizations they can switch to. */
  organizations: { id: number; name: string }[]
  /** The rules, with the organization's own reading cycles and costs. */
  settings: AppSettings
  currentPeriods: CurrentPeriod[]
  subscribers: ManagerSubscriber[]
  readings: VerifiedReading[]
  periodStats: PeriodStat[]
  blocked: BlockedReading[]
  finalRequests: FinalRequest[]
}
