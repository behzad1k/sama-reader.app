/**
 * Synthetic meter photo for demo records (the design's canvas drawing): a
 * brass water meter on a pipe with an odometer window showing `reading`.
 * Real submissions show the subscriber's photo instead.
 */

type Ctx = CanvasRenderingContext2D

function circle(ctx: Ctx, x: number, y: number, r: number) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
}

function roundedRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

type DrawOptions = {
  width: number
  height: number
  /** Center of the meter face. */
  cx: number
  cy: number
  /** Width of the odometer window. */
  windowWidth: number
  /** Black drums (m³). */
  digits: string
  /** Red drums (fractions); empty in the admin photos. */
  redDigits: string
  /** 0–1: how far the last drum has rolled, and the dial angle. */
  phase: number
  radius?: number
}

function drawMeter(ctx: Ctx, o: DrawOptions) {
  const { width, height, cx, cy, windowWidth, digits, redDigits, phase } = o

  // Background
  const bg = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.8)
  bg.addColorStop(0, '#3a4247')
  bg.addColorStop(1, '#101416')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, width, height)

  // Pipe
  const r = o.radius ?? windowWidth * 0.7
  const pipe = r * 0.5
  const pipeY = cy + r * 0.15
  const pipeGrad = ctx.createLinearGradient(0, pipeY - pipe / 2, 0, pipeY + pipe / 2)
  pipeGrad.addColorStop(0, '#5d564a')
  pipeGrad.addColorStop(0.45, '#a39674')
  pipeGrad.addColorStop(1, '#3b362d')
  ctx.fillStyle = pipeGrad
  ctx.fillRect(0, pipeY - pipe / 2, width, pipe)

  // Brass body
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.55)'
  ctx.shadowBlur = r * 0.18
  const brass = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
  brass.addColorStop(0, '#d8c995')
  brass.addColorStop(0.5, '#8d7b4c')
  brass.addColorStop(1, '#5c4f2e')
  ctx.fillStyle = brass
  circle(ctx, cx, cy + r * 0.12, r)
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#1b1f22'
  circle(ctx, cx, cy + r * 0.12, r * 0.9)
  ctx.fill()

  // Dial face
  const face = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy + r * 0.12, r * 0.84)
  face.addColorStop(0, '#f4f5f1')
  face.addColorStop(1, '#d9dcd6')
  ctx.fillStyle = face
  circle(ctx, cx, cy + r * 0.12, r * 0.84)
  ctx.fill()
  ctx.fillStyle = '#2b3135'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `600 ${r * 0.09}px system-ui, sans-serif`
  ctx.fillText('m³', cx, cy - r * 0.36)
  ctx.font = `500 ${r * 0.055}px system-ui, sans-serif`
  ctx.fillStyle = '#5a6268'
  ctx.fillText('Qn 2.5 m³/h   CLASS B   20°C', cx, cy - r * 0.5)

  // Odometer window
  const count = digits.length + redDigits.length
  const drum = windowWidth / count
  const drumH = drum * 1.45
  const left = cx - windowWidth / 2
  const top = cy - drumH / 2
  ctx.fillStyle = '#0d0f10'
  roundedRect(ctx, left - drum * 0.12, top - drum * 0.12, windowWidth + drum * 0.24, drumH + drum * 0.24, drum * 0.12)
  ctx.fill()

  const all = digits + redDigits
  for (let i = 0; i < count; i++) {
    const red = i >= digits.length
    const x = left + i * drum
    const drumGrad = ctx.createLinearGradient(0, top, 0, top + drumH)
    if (red) {
      drumGrad.addColorStop(0, '#5a0d0d')
      drumGrad.addColorStop(0.5, '#b31b1b')
      drumGrad.addColorStop(1, '#5a0d0d')
    } else {
      drumGrad.addColorStop(0, '#0a0a0a')
      drumGrad.addColorStop(0.5, '#2a2a2a')
      drumGrad.addColorStop(1, '#0a0a0a')
    }
    ctx.fillStyle = drumGrad
    ctx.fillRect(x + drum * 0.06, top, drum * 0.88, drumH)
    ctx.save()
    ctx.beginPath()
    ctx.rect(x + drum * 0.06, top, drum * 0.88, drumH)
    ctx.clip()
    ctx.fillStyle = '#f5f5f2'
    ctx.font = `700 ${drumH * 0.68}px "Liberation Sans", Arial, Helvetica, sans-serif`
    const digit = Number(all[i])
    const roll = i === count - 1 ? (phase * 0.35) % 1 : 0
    const y = top + drumH / 2 + drumH * 0.04 - roll * drumH
    ctx.fillText(String(digit), x + drum / 2, y)
    if (roll > 0) ctx.fillText(String((digit + 1) % 10), x + drum / 2, y + drumH)
    ctx.restore()
  }
  const shade = ctx.createLinearGradient(0, top, 0, top + drumH)
  shade.addColorStop(0, 'rgba(0,0,0,.55)')
  shade.addColorStop(0.3, 'rgba(0,0,0,0)')
  shade.addColorStop(0.7, 'rgba(0,0,0,0)')
  shade.addColorStop(1, 'rgba(0,0,0,.55)')
  ctx.fillStyle = shade
  ctx.fillRect(left, top, windowWidth, drumH)

  // Small dial with needle
  const dialX = cx + r * 0.32
  const dialY = cy + r * 0.42
  ctx.fillStyle = '#ffffff'
  circle(ctx, dialX, dialY, r * 0.13)
  ctx.fill()
  ctx.strokeStyle = '#30363a'
  ctx.lineWidth = r * 0.01
  ctx.stroke()
  ctx.save()
  ctx.translate(dialX, dialY)
  ctx.rotate(phase * 2.2)
  ctx.fillStyle = '#c21d1d'
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.11)
  ctx.lineTo(r * 0.025, 0)
  ctx.lineTo(-r * 0.025, 0)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  ctx.fillStyle = '#5a6268'
  ctx.font = `500 ${r * 0.05}px system-ui, sans-serif`
  ctx.fillText('×0.0001', cx - r * 0.3, cy + r * 0.42)

  // Glass glare
  ctx.save()
  circle(ctx, cx, cy + r * 0.12, r * 0.84)
  ctx.clip()
  const glare = ctx.createLinearGradient(cx - r, cy - r, cx + r * 0.2, cy + r * 0.4)
  glare.addColorStop(0, 'rgba(255,255,255,.28)')
  glare.addColorStop(0.45, 'rgba(255,255,255,.04)')
  glare.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glare
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.restore()

  // Vignette
  const vignette = ctx.createRadialGradient(
    width / 2,
    height / 2,
    Math.min(width, height) * 0.35,
    width / 2,
    height / 2,
    Math.max(width, height) * 0.75,
  )
  vignette.addColorStop(0, 'rgba(0,0,0,0)')
  vignette.addColorStop(1, 'rgba(0,0,0,.55)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, width, height)
}

const cache = new Map<string, string>()

/**
 * JPEG data URL of a square synthetic meter photo showing `reading`. `seed`
 * (the record id) varies the framing slightly so photos don't look identical.
 */
export function syntheticMeterPhoto(seed: string, reading: string, size = 360): string {
  const key = `${seed}:${reading}:${size}`
  const cached = cache.get(key)
  if (cached) return cached

  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return ''
  const radius = (size / 2) * 0.9
  const hash = [...seed].reduce((sum, ch) => sum + ch.charCodeAt(0), 0)
  const offset = ((hash % 7) - 3) * (size / 160)
  drawMeter(ctx, {
    width: size,
    height: size,
    cx: size / 2 + offset,
    cy: size / 2 - radius * 0.12 - offset,
    windowWidth: radius * 1.08 * (reading.length / 6) ** 0.35,
    digits: reading,
    redDigits: '',
    phase: (hash % 10) / 10,
    radius,
  })
  const url = canvas.toDataURL('image/jpeg', 0.82)
  cache.set(key, url)
  return url
}
