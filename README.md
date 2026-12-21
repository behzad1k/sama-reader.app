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
| `/admin`       | staff       | management dashboard: coverage, review progress, consumption by district/type, high and unusual consumers, missing readings |
| `/admin/readings` | staff    | review readings (one row per subscription and period), flags, approve/reject |
| `/admin/subscribers` | staff | define / edit subscribers: **4- or 5-digit meter**, previous reading, phone, meter QR serials |
| `/admin/links` | staff       | each subscription's reading link and SMS text (no SMS provider yet: copy from here) |
| `/admin/orgs`  | admins      | **organizations** (manager accounts): plan dates and reading limit, usage, «مشاهده داشبورد» |
| `/admin/users` | admins      | panel users and their roles (a manager: its organization, optionally some districts) |
| `/admin/settings` | staff    | allowed consumption between two readings («شرط جلوگیری»), the high-usage line, reading cycles and costs |
| `/manager`     | managers    | **management dashboard** (verified readings only, no addresses or phones): monthly consumption and successful-reading trends, cost-reduction progress against the 50% goal, subscriber adoption funnel and Excel lists of non-users by next step, achievements |
| `/manager/consumption` | managers | one subscriber's consumption across months (with photos), alerts (suspected wrong readings, unusual usage), high consumers, by type/district, Excel exports |
| `/manager/photos` | managers | verified meter photos (the whole frame: meter and surroundings), viewer, ZIP download with an index sheet |
| `/manager/rule` | managers   | how «شرط جلوگیری» works, the current range, refused attempts per month and their photos |
| `/manager/final` | managers  | final readings for subscribers moving out (تخلیه واحد): request a link, follow its status |
| `/manager/cycles` | managers | reading cycle per subscription type (monthly / 15 days / 2 months) and the cost of a field vs. app reading |

**Staff sign-in and roles.** Each staff member signs in with a username and
password (`POST /api/admin/login` → a 12-hour signed token). Roles: مدیر
سیستم (everything), مدیر ارشد (only `/manager`: verified readings, reading
cycles and costs, final-reading requests), کارشناس بررسی (dashboard +
approve/reject), اپراتور مشترکین (dashboard + subscribers + SMS links + final
readings), ناظر (view only). The panel sits between subscribers and the
manager: only readings a reviewer approved reach `/manager`, and its API
(`GET /api/admin/manager`) never returns addresses or phone numbers. The server
checks the role on every call; the reviewer recorded on a decision is the
signed-in user. `ADMIN_PASSWORD` remains a built-in admin (username `admin`)
to create the first accounts.

**Organizations («حساب مدیریتی»).** Each customer — a city's water company
(آب و فاضلاب قم) or a region (مناطق تهران) — is an organization with a plan:
from / until (a year, a month or less) and at most N readings (one per
subscription and period, submitted in the plan; empty = no limit). Subscribers
are assigned to one in `/admin/subscribers`, managers in `/admin/users`
(optionally only some districts). A manager sees only their organization's
subscribers; when the plan expires, has not started or is switched off, the
dashboard shows a locked page (`plan_inactive`) and the organization's
subscribers get «کنتورخوانی هوشمند فعال نیست» (`service_unavailable`); when
the readings are used up, only new readings are refused. Each organization
may set its own reading cycles and costs (`/manager/cycles`). Admins see
everything and switch organizations with `?org=id`. Locally (`npm run dev`)
two demo organizations are seeded, and `?as=<username>` signs in as a panel
user made in that browser (e.g. an organization's manager).

**Reading rules.** A reading whose consumption since the previous reading is
outside [min, max] (default 0–200 m³, editable in `/admin/settings`) is refused
(`reading_out_of_range`) and the subscriber is asked to check the digits. Not
checked when the previous reading is zero (a newly defined meter). Each refused
attempt is logged (`blocked_readings`, with its photo) for `/manager/rule`.
Approving a reading makes it the subscription's previous reading (and adds the
consumption to its history), so the next period compares against it.

**Reading periods.** Periods follow the Persian calendar (Iran time): monthly
(`1405-09`, «آذر ۱۴۰۵»), every 15 days (`1405-09-1` / `-2`, «نیمه اول/دوم …»)
or every two months (`1405-B5`). The cycle is set per subscription type in
`/manager/cycles` (default monthly; e.g. production units every 15 days); the
deadline is the period's last day. A link is valid for the current period
only; when a new period starts, send new links from `/admin/links`.
**Final readings** (`F-{id}`) get their own link, valid until it expires.

**Meter size.** Each subscription has 4 or 5 black digits (`meterDigits`; 4-digit
meters show 3 red drums after them). The camera's OCR reads exactly that many
digits, and the red drums are also removed by colour before OCR
(`scan/redDigits.ts`: the crop is cut before the first red band, other red
pixels are painted white), so a red digit is never read.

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

   No timers: each frame with both counts. The viewfinder is a rounded
   rectangle (not a circle — people tried to fit the round meter into it)
   and the orange box is labelled «ارقام کنتور اینجا» until the digits are in
   it. «رفتن به مرحله بعد» is always under the camera: disabled and filling
   one fifth per counted frame; after **5 counted frames** (not necessarily
   in a row) it turns on while the camera stays live and keeps counting.
   Pressing it takes the counted frame with the **highest OCR confidence**,
   saved on the server → next page. Light / steadiness / sharpness only give
   hints (`scan/guidance.ts`).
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
  Settings: `ADMIN_PASSWORD`, `PUBLIC_BASE_URL` (link domain), `LINK_LIFETIME_DAYS`
  (the period now comes from the reading cycles; `PERIOD_*` are no longer
  read). Migration `0008_manager.sql` adds the manager role, cycles, costs,
  final requests and the refused-readings log. No SMS provider yet: SMS
  texts are listed in `/admin/links`.
- **Liara: ASP.NET Core 9** — repo [`sama.reader.api`](../sama.reader.api)
  (deployment notes in its README) on https://api.yoozmeters.ir, with the app on
  https://yoozmeters.ir (`scripts/deploy-liara.sh`). Production builds read the
  API address from `.env.production` (`VITE_API_BASE_URL=https://api.yoozmeters.ir/api`);
  override it there or in the environment for another host.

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

Ported from yooz-mobile's Smart Scan. The counter has the subscription's
**4 or 5 black digits** (`meterDigits`, default `METER_DIGITS` = 5): each model
announces the first N digits it finds, left to right (so the red decimal drums
after them are dropped); runs shorter than N don't count. The live camera opens at 2× zoom, on screen only (the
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
