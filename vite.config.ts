import { fileURLToPath, URL } from 'node:url'
import basicSsl from '@vitejs/plugin-basic-ssl'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

/**
 * `npm run dev:phone` sets HTTPS=1: serve over HTTPS with a self-signed
 * certificate, because phones only allow camera access on secure pages.
 */
const https = process.env.HTTPS === '1'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), https && basicSsl()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: {
    // Reachable from a phone on the same network (camera testing).
    host: true,
    // Optional: API_PROXY=https://localhost:8888 forwards /api to a running
    // `netlify dev`, for debugging the backend from a plain-HTTP Vite.
    proxy: process.env.API_PROXY ? { '/api': { target: process.env.API_PROXY, secure: false, changeOrigin: true } } : undefined,
  },
})
