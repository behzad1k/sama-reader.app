import { DATA_SOURCE } from '@/data/store'

/**
 * Demo-only helpers (the sample subscription number, the drawn-meter camera)
 * are offered only in local development (`npm run dev`, browser-only data) or
 * when the link has `?demo`. Real subscribers never see them.
 */
export const SHOW_DEMO_TOOLS = DATA_SOURCE === 'local' || (typeof location !== 'undefined' && new URLSearchParams(location.search).has('demo'))
