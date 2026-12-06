import { createApiClient } from './client'
import { API_CONFIG } from './config'
import { tokenStore } from './tokenStore'

/** App-wide REST client for when the backend is wired up (see src/data/store.ts). */
export const api = createApiClient({
  baseUrl: API_CONFIG.baseUrl,
  timeoutMs: API_CONFIG.timeoutMs,
  getToken: tokenStore.get,
  onUnauthorized: () => tokenStore.clear(),
})

export { createApiClient } from './client'
export type { ApiClient, ApiClientConfig, RequestOptions, BodyRequestOptions, Query } from './client'
export { ApiError, isApiError, messageFromBody } from './errors'
export type { ApiErrorKind } from './errors'
export { tokenStore } from './tokenStore'
export { API_CONFIG } from './config'
