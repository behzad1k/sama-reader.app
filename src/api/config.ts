/**
 * Backend settings (see src/data/store.api.ts). The default `/api` is the
 * Netlify Function served from the same origin. Vite inlines
 * VITE_* variables at build time; never put secrets here.
 */
export const API_CONFIG = {
  baseUrl: import.meta.env.VITE_API_BASE_URL || '/api',
  timeoutMs: Number(import.meta.env.VITE_API_TIMEOUT_MS) || 15_000,
} as const
