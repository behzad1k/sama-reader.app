/**
 * Makes a self-signed HTTPS certificate for `npm run dev:phone` (phones only
 * allow the camera on secure pages). Valid for localhost and this Mac's LAN
 * addresses; regenerated when the addresses change. Kept in .netlify/certs
 * (git-ignored). Uses the system `openssl`.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const dir = join(dirname(fileURLToPath(import.meta.url)), '..', '.netlify', 'certs')
const ips = Object.values(networkInterfaces())
  .flat()
  .filter((n) => n && n.family === 'IPv4' && !n.internal)
  .map((n) => n.address)
const names = ['DNS:localhost', 'IP:127.0.0.1', ...ips.map((ip) => `IP:${ip}`)].join(',')

const stamp = join(dir, 'names.txt')
if (existsSync(join(dir, 'cert.pem')) && existsSync(stamp) && readFileSync(stamp, 'utf8') === names) process.exit(0)

mkdirSync(dir, { recursive: true })
execFileSync(
  'openssl',
  ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '365', '-subj', '/CN=sama-reader-dev',
   '-addext', `subjectAltName=${names}`, '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem')],
  { stdio: 'ignore' },
)
writeFileSync(stamp, names)
console.log(`dev certificate for ${names}`)
