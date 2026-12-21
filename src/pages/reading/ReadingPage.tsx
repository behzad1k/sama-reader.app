import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlreadySubmittedError,
  isConnectionError,
  LinkError,
  MeterMismatchError,
  ReadingRangeError,
  submitReading,
  uploadPhoto,
  verifyMeter,
} from '@/data/store'
import { DEMO_METER_SERIAL } from '@/data/store.local'
import type { MeterCheck, ReadingSession, ReadingSuggestion, SubmitReadingResult } from '@/data/types'
import { SHOW_DEMO_TOOLS } from '@/lib/demo'
import { reportError } from '@/lib/errorReport'
import { cn, toFa } from '@/lib/fa'
import { recognizeMeter, type MeterCapture } from '@/scan/recognize'
import { MeterCamera } from './camera/MeterCamera'
import { Button } from './components/Button'
import { PageShell } from './components/AppHeader'
import { CheckIcon, RotateCcwIcon } from './icons'
import { ReadingConfirm } from './ReadingConfirm'
import { checkReading, padReading } from './reading'
import { SuccessPage } from './Receipt'
import { SubscriptionCard } from './SubscriptionCard'
import { TermsModal } from './TermsModal'

/** The number read from the photo is waited for at most this long before saving the photo without it. */
const RECOGNIZE_TIMEOUT_MS = 4000

/** Round viewfinder width: as big as the screen allows next to the rest of step 1, so nothing scrolls. */
const VIEWFINDER_SIZE = 'min(80vw, 320px, max(180px, calc(100dvh - 345px)))'
const PHOTO_SIZE = 'min(64vw, 260px, max(150px, calc(100dvh - 400px)))'

/** «شرط جلوگیری»: the server refused the number (too far from the previous reading). */
const OUT_OF_RANGE_TEXT = 'این عدد با کنتورخوانی قبلی همخوانی ندارد و ثبت نشد. لطفاً ارقام را دوباره با کنتور مقایسه و اصلاح کنید.'

const MISMATCH_TEXT = 'این کنتور با شماره اشتراک شما همخوانی ندارد. لطفاً کنتور درست را بررسی کنید.'

type Step = 'photo' | 'number'

/** Unfinished work for this link, kept in the browser so a reload or a dropped connection loses nothing. */
type Pending = {
  photoId: string
  crop: string
  suggestion: ReadingSuggestion | null
  value: string
  usedSuggestion: boolean
  idempotencyKey: string
}

const pendingKey = (token: string) => `yooz.pending.${token}`
function loadPending(token: string): Pending | null {
  try {
    const raw = localStorage.getItem(pendingKey(token))
    return raw ? (JSON.parse(raw) as Pending) : null
  } catch {
    return null
  }
}
function savePending(token: string, pending: Pending | null) {
  try {
    if (pending) localStorage.setItem(pendingKey(token), JSON.stringify(pending))
    else localStorage.removeItem(pendingKey(token))
  } catch {
    // storage full or blocked: the flow still works, it just won't survive a reload
  }
}

const newId = () => (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).replace(/-/g, '').slice(0, 32)

type Props = {
  session: ReadingSession
  onHelp: () => void
  onLinkProblem: (e: LinkError) => void
}

/**
 * The reading screen:
 *
 * 1. Photo — the live camera checks the meter's QR code and the digits in
 *    the orange box; once enough frames passed, «رفتن به مرحله بعد» turns on
 *    and takes the best of them. The photo is saved on the server right away,
 *    then the page moves on.
 * 2. Number — «عدد پیشنهادی ما» (filled in only when tapped) or typing, the
 *    terms, «تأیید و ثبت کنتورخوانی» → success page.
 */
export function ReadingPage({ session, onHelp, onLinkProblem }: Props) {
  const { token, subscription } = session
  const digits = subscription.meterDigits
  const [restored] = useState(() => loadPending(token))

  const [step, setStep] = useState<Step>(restored ? 'number' : 'photo')
  const [photo, setPhoto] = useState<MeterCapture | null>(null)
  /** The photo shown on the result page (the capture's crop, or the restored one). */
  const [crop, setCrop] = useState<string | null>(restored?.crop ?? null)
  const [photoId, setPhotoId] = useState<string | null>(restored?.photoId ?? null)
  const [suggestion, setSuggestion] = useState<ReadingSuggestion | null>(restored?.suggestion ?? null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<{ text: string; retry: boolean } | null>(null)
  const [value, setValue] = useState(() => restored?.value ?? ' '.repeat(digits))
  const [usedSuggestion, setUsedSuggestion] = useState(restored?.usedSuggestion ?? false)
  const [idempotencyKey, setIdempotencyKey] = useState(() => restored?.idempotencyKey ?? newId())
  const [rolloverAck, setRolloverAck] = useState(false)
  const [agreed, setAgreed] = useState(false)
  const [termsOpen, setTermsOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  /** The last submit was refused as out of range: the digits must change, not a plain retry. */
  const [outOfRange, setOutOfRange] = useState(false)
  const [receipt, setReceipt] = useState<SubmitReadingResult | null>(null)
  /** The last QR code read, and the server's answer for it (null while checking). */
  const [meterCheck, setMeterCheck] = useState<{ code: string; check: MeterCheck | null } | null>(null)
  const meterCodeRef = useRef<string | null>(null)
  /** What to upload (again, if saving failed): the capture, its QR code, id and suggestion. */
  const uploadRef = useRef<{ capture: MeterCapture; qrCode: string; clientId: string; suggestion: ReadingSuggestion | null } | null>(null)
  const submittingRef = useRef(false)

  /** Common error handling; returns the message to show, or null when handled elsewhere. */
  const describeError = useCallback(
    (e: unknown, where: string): string | null => {
      if (e instanceof LinkError) {
        onLinkProblem(e)
        return null
      }
      if (e instanceof AlreadySubmittedError) {
        savePending(token, null)
        setReceipt(e.receipt)
        return null
      }
      if (e instanceof ReadingRangeError) return OUT_OF_RANGE_TEXT
      if (isConnectionError(e)) return 'اتصال اینترنت برقرار نیست. اطلاعات شما محفوظ است؛ دوباره تلاش کنید.'
      reportError(where, e)
      return 'خطایی رخ داد. دوباره تلاش کنید.'
    },
    [onLinkProblem, token],
  )

  /** A QR code was read: ask the server whose meter it is. */
  const handleQrCode = useCallback(
    (code: string) => {
      if (code === meterCodeRef.current) return
      meterCodeRef.current = code
      setMeterCheck({ code, check: null })
      verifyMeter(token, code)
        .then((check) => {
          if (meterCodeRef.current === code) setMeterCheck({ code, check })
        })
        .catch((e: unknown) => {
          if (e instanceof LinkError) return onLinkProblem(e)
          // Not checked (e.g. offline): it is checked again the next time it is read.
          if (meterCodeRef.current === code) meterCodeRef.current = null
          if (!isConnectionError(e)) reportError('verify-meter', e)
        })
    },
    [token, onLinkProblem],
  )
  /** true = this subscription's meter; false = another (or none on file); null = being checked. */
  const qrMatch = meterCheck?.check ? meterCheck.check.match === true : null

  /** Saves the photo on the server; on success moves to step 2. */
  const savePhoto = useCallback(async () => {
    const job = uploadRef.current
    if (!job) return
    setSaving(true)
    setSaveError(null)
    try {
      const id = await uploadPhoto(token, {
        clientId: job.clientId,
        photo: job.capture.full,
        capturedAt: job.capture.capturedAt,
        qrCode: job.qrCode,
        suggestion: job.suggestion,
      })
      setPhotoId(id)
      setIdempotencyKey(newId())
      setStep('number')
    } catch (e) {
      if (e instanceof MeterMismatchError) setSaveError({ text: MISMATCH_TEXT, retry: false })
      else {
        const text = describeError(e, 'upload-photo')
        if (text) setSaveError({ text, retry: true })
      }
    } finally {
      setSaving(false)
    }
  }, [token, describeError])

  /** The camera took the photo: read the number (a suggestion only), then save the photo. */
  const handleCapture = async (capture: MeterCapture, qrCode: string) => {
    setPhoto(capture)
    setCrop(capture.crop)
    setSaving(true)
    setSaveError(null)
    let found: ReadingSuggestion | null = null
    try {
      const result = await Promise.race([
        recognizeMeter(capture, { digits }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), RECOGNIZE_TIMEOUT_MS)),
      ])
      if (result) found = { reading: result.reading, confidence: result.confidence, engine: result.engine, level: result.level }
    } catch {
      // Reading the number failed: continue without a suggestion.
    }
    setSuggestion(found)
    // A new photo: a number filled in from an earlier suggestion goes.
    if (usedSuggestion) {
      setValue(' '.repeat(digits))
      setUsedSuggestion(false)
    }
    uploadRef.current = { capture, qrCode, clientId: newId(), suggestion: found }
    await savePhoto()
  }

  const handleRetake = () => {
    uploadRef.current = null
    meterCodeRef.current = null
    setMeterCheck(null)
    setPhoto(null)
    setSaveError(null)
    setStep('photo')
  }

  const applySuggestion = () => {
    if (!suggestion) return
    setValue(padReading(suggestion.reading, digits))
    setUsedSuggestion(true)
    setRolloverAck(false)
  }

  // Keep unfinished work in the browser.
  useEffect(() => {
    if (photoId && crop && !receipt) savePending(token, { photoId, crop, suggestion, value, usedSuggestion, idempotencyKey })
  }, [token, photoId, crop, suggestion, value, usedSuggestion, idempotencyKey, receipt])

  const check = checkReading(value.includes(' ') ? '' : value, subscription.previousReading)
  const canSubmit = !!photoId && agreed && !value.includes(' ') && check.status === 'ok' && (!check.lowerThanPrevious || rolloverAck) && !submitting

  const handleSubmit = async () => {
    if (submittingRef.current || !canSubmit || !photoId) return
    submittingRef.current = true
    setSubmitting(true)
    setSubmitError(null)
    setOutOfRange(false)
    try {
      const reading = padReading(value, digits)
      const result = await submitReading(token, {
        photoId,
        reading,
        entry: usedSuggestion && suggestion?.reading === reading ? 'auto' : 'manual',
        rolloverAcknowledged: rolloverAck,
        idempotencyKey,
      })
      savePending(token, null)
      setReceipt(result)
    } catch (e) {
      // A retry sends the same idempotency key: never a duplicate reading.
      setOutOfRange(e instanceof ReadingRangeError)
      setSubmitError(describeError(e, 'submit-reading'))
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  if (receipt) return <SuccessPage receipt={receipt} />

  return (
    <PageShell onHelp={onHelp}>
      <main className="flex flex-1 flex-col px-5 pb-[calc(env(safe-area-inset-bottom)+16px)] pt-1">
        <SubscriptionCard subscription={subscription} />
        <Steps step={step} canGoForward={!!photoId} onStep={setStep} />

        {step === 'photo' ? (
          <div className="flex flex-1 flex-col">
            <MeterCamera
              image={photo}
              saving={saving}
              digits={digits}
              qrMatch={qrMatch}
              onQrCode={handleQrCode}
              onCapture={handleCapture}
              onRetake={handleRetake}
              size={photo ? PHOTO_SIZE : VIEWFINDER_SIZE}
              demoQrSerial={SHOW_DEMO_TOOLS ? DEMO_METER_SERIAL : undefined}
            />
            {saveError && (
              <div className="mt-auto pt-3">
                <p role="alert" className="rounded-[10px] bg-danger-50 px-3 py-2.5 text-center text-[12.5px] leading-6 text-danger">
                  {saveError.text}
                </p>
                {saveError.retry && (
                  <Button onClick={savePhoto} loading={saving} icon={<RotateCcwIcon size={18} />} className="mt-2">
                    تلاش دوباره
                  </Button>
                )}
              </div>
            )}
            {!photo && photoId && !saveError && (
              <Button variant="secondary" onClick={() => setStep('number')} className="mt-auto" icon={<CheckIcon size={18} />}>
                ادامه با عکس قبلی
              </Button>
            )}
          </div>
        ) : (
          crop && (
            <ReadingConfirm
              subscription={subscription}
              photo={crop}
              suggestion={suggestion}
              fromSuggestion={usedSuggestion}
              onUseSuggestion={applySuggestion}
              value={value}
              rolloverAck={rolloverAck}
              submitting={submitting}
              submitError={submitError}
              submitErrorIsRetry={!outOfRange}
              agreed={agreed}
              onAgree={setAgreed}
              onOpenTerms={() => setTermsOpen(true)}
              onChange={(next) => {
                setValue(next)
                if (outOfRange) {
                  setSubmitError(null)
                  setOutOfRange(false)
                }
                setRolloverAck(false)
                if (usedSuggestion && next !== suggestion?.reading) setUsedSuggestion(false)
              }}
              onRolloverAck={setRolloverAck}
              onSubmit={handleSubmit}
            />
          )
        )}
      </main>

      <TermsModal
        open={termsOpen}
        onClose={() => setTermsOpen(false)}
        onAccept={() => {
          setAgreed(true)
          setTermsOpen(false)
        }}
      />
    </PageShell>
  )
}

/**
 * Road map of the two steps: a numbered circle for each with its title under
 * it, joined by a line that fills as the subscriber moves on. Reversible: a
 * finished step is tapped to go back, and step 2 once there is a saved photo.
 */
function Steps({ step, canGoForward, onStep }: { step: Step; canGoForward: boolean; onStep: (s: Step) => void }) {
  const items: { key: Step; label: string }[] = [
    { key: 'photo', label: 'عکس کنتور' },
    { key: 'number', label: 'ثبت عدد' },
  ]
  const current = items.findIndex((item) => item.key === step)
  const progress = step === 'number' ? 100 : canGoForward ? 50 : 0

  const renderStep = (item: (typeof items)[number], i: number) => {
    const active = i === current
    const done = i < current
    const reachable = done || (i === current + 1 && canGoForward)
    return (
      <li key={item.key} className="relative z-[1] w-20 shrink-0">
        <button
          type="button"
          disabled={active || !reachable}
          onClick={() => onStep(item.key)}
          aria-current={active ? 'step' : undefined}
          aria-label={done ? `بازگشت به ${item.label}` : item.label}
          className={cn('flex w-full flex-col items-center gap-1 rounded-[10px] pb-0.5 transition-colors', reachable && 'active:bg-white/70')}
        >
          <span
            className={cn(
              'grid h-7 w-7 shrink-0 place-items-center rounded-full text-[13px] font-bold transition-[background-color,box-shadow,color]',
              done && 'bg-brand text-white',
              active && 'bg-navy text-white ring-4 ring-navy/10',
              !done && !active && (reachable ? 'bg-white text-navy ring-2 ring-navy/70' : 'bg-white text-mute ring-2 ring-line'),
            )}
          >
            {done ? <CheckIcon size={15} strokeWidth={3} /> : <span className="num">{toFa(i + 1)}</span>}
          </span>
          <span
            className={cn(
              'whitespace-nowrap text-[12.5px] leading-5',
              active ? 'font-bold text-navy' : done ? 'font-semibold text-brand' : reachable ? 'font-semibold text-navy' : 'text-mute',
            )}
          >
            {item.label}
          </span>
        </button>
      </li>
    )
  }

  return (
    <ol className="relative mb-1.5 mt-2.5 flex items-start justify-between" aria-label="مراحل">
      <li aria-hidden="true" className="absolute inset-x-10 top-[12.5px] h-[3px] overflow-hidden rounded-full bg-line">
        <span className="absolute inset-y-0 start-0 rounded-full bg-brand transition-[width] duration-300" style={{ width: `${progress}%` }} />
      </li>
      {items.map(renderStep)}
    </ol>
  )
}
