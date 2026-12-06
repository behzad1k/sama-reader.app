#!/usr/bin/env bash
# Deploys the subscriber app to Liara (React platform, app "yooz-reader"),
# talking to the .NET API on Liara.
#
# Liara builds the uploaded source itself (npm install, npm run build) and
# serves the `build` folder. This script uploads a clean copy of the source
# (no .env, node_modules or Netlify files) with the API address baked in.
#
#   scripts/deploy-liara.sh                 # defaults below
#   APP=… API_BASE_URL=https://…/api scripts/deploy-liara.sh
set -euo pipefail

APP="${APP:-yooz-reader}"
API_BASE_URL="${API_BASE_URL:-https://yooz-reader-api.liara.run/api}"

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

rsync -a \
  --exclude .git --exclude node_modules --exclude dist --exclude build \
  --exclude .netlify --exclude netlify --exclude netlify.toml \
  --exclude '.env' --exclude '.env.*' --exclude public/vendor --exclude .claude \
  "$ROOT/" "$STAGE/"

# Read by Vite at build time (not a secret).
printf 'VITE_API_BASE_URL=%s\n' "$API_BASE_URL" > "$STAGE/.env.production"
# Liara serves `build`, Vite writes `dist` by default.
node -e '
  const fs = require("fs"), p = process.argv[1] + "/package.json", pkg = JSON.parse(fs.readFileSync(p, "utf8"));
  pkg.scripts.build = pkg.scripts.build.replace("vite build", "vite build --outDir build");
  fs.writeFileSync(p, JSON.stringify(pkg, null, 2) + "\n");
' "$STAGE"
printf '{\n  "app": "%s",\n  "platform": "react"\n}\n' "$APP" > "$STAGE/liara.json"

cd "$STAGE"
liara deploy --app "$APP" --platform react --port 80 --no-app-logs "$@"
