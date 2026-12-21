/**
 * The app's data layer. Two interchangeable sources with the same functions:
 *
 *   store.api.ts    the API (Netlify function or ASP.NET Core sama.reader.api) — the default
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
export const login = source.login
export const getMe = source.getMe
export const logout = source.logout
export const changeOwnPassword = source.changeOwnPassword
export const listUsers = source.listUsers
export const createUser = source.createUser
export const updateUser = source.updateUser
export const getSettings = source.getSettings
export const saveSettings = source.saveSettings
export const listSubscribers = source.listSubscribers
export const saveSubscriber = source.saveSubscriber
export const saveProgramSettings = source.saveProgramSettings
export const listFinalRequests = source.listFinalRequests
export const createFinalRequest = source.createFinalRequest
export const getManagerOverview = source.getManagerOverview
export const listOrgs = source.listOrgs
export const saveOrg = source.saveOrg

/** True when a staff sign-in (token) is kept in this browser (API mode). */
export const hasStaffSession = () => DATA_SOURCE === 'local' || !!tokenStore.get()

export {
  AdminAuthError,
  AdminRequestError,
  AlreadySubmittedError,
  isConnectionError,
  LinkError,
  MeterMismatchError,
  orgState,
  PlanInactiveError,
  planOpen,
  ReadingRangeError,
  RenewError,
  ROLE_PERMISSIONS,
  SAMPLE_SUBSCRIPTION,
} from './common'
