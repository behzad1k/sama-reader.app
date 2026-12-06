/**
 * The app's data layer. Two interchangeable sources with the same functions:
 *
 *   store.api.ts    the ASP.NET Core backend (repo sama.reader.api) — the default
 *   store.local.ts  browser-only (localStorage), no backend needed — used when
 *                   VITE_DATA=local (`npm run dev`); demo link /r/demo123456
 */
import { tokenStore } from '@/api'
import * as apiStore from './store.api'
import * as localStore from './store.local'

export const DATA_SOURCE: 'api' | 'local' = import.meta.env.VITE_DATA === 'local' ? 'local' : 'api'
const source = DATA_SOURCE === 'local' ? localStore : apiStore

export const openLink = source.openLink
export const renewLink = source.renewLink
export const verifyMeter = source.verifyMeter
export const uploadPhoto = source.uploadPhoto
export const submitReading = source.submitReading
export const reportClientError = source.reportClientError
export const listSubmissions = source.listSubmissions
export const reviewSubmission = source.reviewSubmission
export const listLinks = source.listLinks
export const issueLinks = source.issueLinks
export const subscribe = source.subscribe
export const clearLocalData = source.clearLocalData

/** Staff sign-in: the admin password is sent with every staff request (API mode only). */
export const setAdminPassword = (password: string | null) => tokenStore.set(password)

export {
  AdminAuthError,
  AlreadySubmittedError,
  isConnectionError,
  LinkError,
  MeterMismatchError,
  RenewError,
  SAMPLE_SUBSCRIPTION,
} from './common'
