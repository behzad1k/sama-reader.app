# Sama Reader (YOOZ Meters)

Web app where subscribers report their water meter reading, plus an admin
panel where the water company reviews what was submitted.

React 19 + TypeScript + Vite + Tailwind v4. UI rebuilt from the YOOZ Meters
designs (`index.html`, `admin.html`); automatic reading uses the models from
`yooz-mobile`.

```bash
npm install
npm run dev        # http://localhost:5173  (subscriber)  ·  /admin  (staff)
npm run build      # production build into dist/
npm run typecheck
npm run lint
```

The camera needs a secure context: `localhost` works; to test on a phone use
HTTPS (or a tunnel) — `npm run dev` already listens on the LAN.

## Pages

| Route          | Who         | What |
| -------------- | ----------- | ---- |
| `/r/{token}`   | subscribers | the personal link from the SMS → guide popup → smart camera → result page → success |
| `/`, others    | —           | "open the link sent to you by SMS" |
| `/admin`       | staff       | review readings (one row per subscription and period), flags, approve/reject |
| `/admin/links` | staff       | each subscription's reading link and SMS text (no SMS provider yet: copy from here) |

The token in the link is random (10 characters), so no other subscription can
be reached by editing the link. Invalid, expired (with «درخواست لینک جدید») and
undefined-subscription links each get their own page.

## Flow (client brief)

1. **Guide popup** (`IntroGuide.tsx`) before the camera: digits in the orange box,
   QR code visible, camera access, three tips, «ورود به کنتورخوانی هوشمند».
   Camera refused → how to allow it again.
2. **Smart camera** (`camera/MeterCamera.tsx`), live rear camera only. Two
   mandatory conditions, checked in the **same frame**:
   - the meter's **QR code is read** anywhere in the whole frame and the server
     confirms it is this subscription's meter;
   - a **number is visible** in the orange box: PaddleOCR reads a number there
     (any confidence), or a digit band is found centred in the box
     (`scan/digitLocator.ts`).

   No timers: each frame with both counts (the ring fills one fifth per
   frame). After **5 counted frames** (not necessarily in a row) the photo is
   taken automatically — the counted frame with the **highest OCR
   confidence** — and saved on the server → next page. Light / steadiness /
   sharpness only give hints (`scan/guidance.ts`).
3. **Result page**: «عدد پیشنهادی ما» (confident / to check / couldn't detect —
   filled in only when tapped), typing, terms, «تأیید و ثبت کنتورخوانی».
4. **Success page**: subscription number, final reading, date and time, tracking code.

OCR never gates anything. Offline: nothing is reported as saved; the photo id,
typed number and retry key are kept in the browser and the same request is
retried (the server never creates a duplicate). Technical errors are reported to
`/api/client-errors`.

## Backend

Two interchangeable backends with the same API (routes, rules, error codes):

- **Now: Netlify** — `netlify/functions/api.mts` on Netlify Database (Postgres,
  `netlify/database/migrations`, applied on deploy) and Netlify Blobs (photos).
  Settings: `ADMIN_PASSWORD`, `PUBLIC_BASE_URL` (link domain), `LINK_LIFETIME_DAYS`,
  `PERIOD_CODE` / `PERIOD_LABEL` / `PERIOD_DEADLINE`. No SMS provider yet: SMS
  texts are listed in `/admin/links`.
- **Liara: ASP.NET Core 9** — repo [`sama.reader.api`](../sama.reader.api)
  (deployment notes in its README) on https://yooz-reader-api.liara.run, with the
  app on https://yooz-reader.liara.run (`scripts/deploy-liara.sh`). Any other host:
  build the app with `VITE_API_BASE_URL=https://<api-host>/api`.

| Command | Data | |
| --- | --- | --- |
| `npm run dev` | browser only (`VITE_DATA=local`) | demo links `/r/demo123456`, `/r/expired123` |
| `npm run dev:phone` | Netlify function + local Postgres/Blobs (`netlify dev`, HTTPS :8888) | run `npx netlify-cli database migrations apply` after adding a migration |
| `npm run dev:dotnet` | the .NET API on `localhost:5080` (proxied) | run `dotnet run` in sama.reader.api first |
| `npx netlify-cli deploy --prod` | production | builds, deploys, applies migrations |
| `scripts/deploy-liara.sh` | Liara (`yooz-reader` → API `yooz-reader-api`) | uploads a clean copy (no `.env`) with `VITE_API_BASE_URL` set; Liara builds it |

Add `?demo` to a link to get the drawn demo meter (its QR belongs to sample
subscription 48271569) instead of a camera; `?tune` shows the model tuning
panel and the detected digit band.

## Automatic reading (`src/scan`)

Ported from yooz-mobile's Smart Scan. The meter counter is fixed at **5
digits** (`METER_DIGITS`): each model announces the first 5 digits it finds,
left to right (so the red decimal drums after them are dropped); runs shorter
than 5 don't count. The live camera opens at 2× zoom, on screen only (the
camera frame itself stays wide), so people hold the phone far enough back to
focus.

| yooz-mobile                         | here                                                        |
| ----------------------------------- | ----------------------------------------------------------- |
| PaddleOCR PP-OCRv5 `.tflite`        | same file, run with **LiteRT.js** (`paddle.ts`)              |
| ML Kit text recognition (Android)   | **Tesseract.js** (`tesseract.ts`) — ML Kit has no web build  |
| `counterLocator`, `textDigits`, `acceptance`, `sharpness` | ported as-is                          |
| timed multi-frame scan              | `useLiveScan.ts` on the live `<video>`                       |
| Photo mode (one read)               | `recognize.ts`, used for uploaded photos                     |

Flow: while the camera is open, the counter box is read every 300 ms by
both models (PaddleOCR and Tesseract), in the background. Entry is **manual
by default**: «ادامه» after the photo always opens empty cells. A number is
only ever *suggested*, by one rule (`src/scan/suggestion.ts`): read at ≥ 80%
in at least 2 of the frames of the last 3 s, **or** both models read it at
≥ 60%. While it holds, a small green bar with the number sits on the counter
box; tapping it takes the photo and fills step 2 with it. After a normal
photo, the same rule decides whether a «پیشنهاد سامانه» card with
«استفاده از این عدد» appears (a single photo can only pass the
"both models agree" part).

Runtime files (LiteRT Wasm, Tesseract worker/core/English model) are copied
from `node_modules` to `public/vendor/` by `scripts/copy-vendor.mjs` before
`dev`/`build`, so nothing is loaded from a CDN.

**Model adjustments (testing only):** `src/scan/ScanTuningPanel.tsx` — model
switches, per-model confidence levels, scan time, live reads and candidates.
Shown under the camera only when the address has `?tune` (e.g. `/?tune`).
