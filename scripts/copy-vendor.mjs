/**
 * Copies the scan models' runtime files out of node_modules into
 * public/vendor so the app serves them itself instead of fetching from a CDN
 * (CDNs are often unreachable for our users). Runs before `dev` and `build`.
 *
 *   public/vendor/litert/          LiteRT.js Wasm runtime (runs the PaddleOCR .tflite)
 *   public/vendor/tesseract/       Tesseract.js worker + LSTM cores
 *   public/vendor/tesseract/lang/  English LSTM model (eng.traineddata.gz)
 */
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const nm = join(root, 'node_modules')
const out = join(root, 'public', 'vendor')

function copy(from, to) {
  if (!existsSync(from)) throw new Error(`Missing ${from} — run npm install`)
  mkdirSync(dirname(to), { recursive: true })
  cpSync(from, to, { recursive: true })
}

copy(join(nm, '@litertjs/core/wasm'), join(out, 'litert'))

copy(join(nm, 'tesseract.js/dist/worker.min.js'), join(out, 'tesseract/worker.min.js'))
const core = join(nm, 'tesseract.js-core')
for (const f of readdirSync(core).filter((f) => /^tesseract-core.*-lstm\.wasm\.js$/.test(f))) {
  copy(join(core, f), join(out, 'tesseract', f))
}
copy(join(nm, '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'), join(out, 'tesseract/lang/eng.traineddata.gz'))

console.log('vendor files copied to public/vendor')
