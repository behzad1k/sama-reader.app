/**
 * Technical errors are sent to the backend (/api/client-errors) so the team can
 * investigate them. Best effort: reporting never throws and never blocks the app.
 */
import { reportClientError } from '@/data/store'

let currentToken: string | undefined
const recent = new Map<string, number>()

/** The link being used, attached to every report. */
export function setReportToken(token: string | undefined) {
  currentToken = token
}

function describe(error: unknown): { message: string; detail?: string } {
  if (error instanceof Error) return { message: `${error.name}: ${error.message}`, detail: error.stack?.slice(0, 4000) }
  return { message: String(error).slice(0, 1000) }
}

/** Reports an error once per minute per message (so a loop can't flood the log). */
export function reportError(kind: string, error: unknown, extra?: Record<string, unknown>) {
  const { message, detail } = describe(error)
  const key = `${kind}|${message}`
  const now = Date.now()
  if ((recent.get(key) ?? 0) > now - 60_000) return
  recent.set(key, now)
  void reportClientError({
    token: currentToken,
    kind,
    message,
    detail: extra ? `${detail ?? ''}\n${JSON.stringify(extra).slice(0, 2000)}` : detail,
    url: location.pathname.replace(/\/r\/[^/]+/, '/r/…'),
  })
}

/** Uncaught errors and rejected promises anywhere in the app. */
export function installGlobalErrorReporting() {
  window.addEventListener('error', (e) => reportError('window.error', e.error ?? e.message))
  window.addEventListener('unhandledrejection', (e) => reportError('unhandledrejection', e.reason))
}
