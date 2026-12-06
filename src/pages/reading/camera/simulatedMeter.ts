import { drawQrSticker } from '@/lib/qrEncode'

/**
 * Canvas drawing of a water meter, used by the camera's demo mode (no camera)
 * in place of the live video (design's `Mc`, `wu`, `Yv`).
 */

/**
 * Paints one frame of the simulated meter.
 *
 * @param ctx        target context (already scaled for devicePixelRatio)
 * @param width      canvas width (CSS px)
 * @param height     canvas height (CSS px)
 * @param cx         meter centre x
 * @param cy         meter centre y
 * @param windowWidth width of the digit window
 * @param digits     black (m³) digits
 * @param decimals   red (fraction) digits
 * @param time       seconds since start; rolls the last digit and spins the dial
 * @param faceRadius radius of the meter body (defaults to 0.7 × windowWidth)
 * @param qr         modules of the meter's QR sticker (encodeNumericQr), drawn on the dial's lower left
 */
export function drawSimulatedMeter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  cx: number,
  cy: number,
  windowWidth: number,
  digits: string,
  decimals: string,
  time = 0,
  faceRadius?: number,
  qr?: boolean[][],
) {
  // Background: dark wall.
  const wall = ctx.createRadialGradient(cx, cy, 10, cx, cy, Math.max(width, height) * 0.8)
  wall.addColorStop(0, '#3a4247')
  wall.addColorStop(1, '#101416')
  ctx.fillStyle = wall
  ctx.fillRect(0, 0, width, height)

  const r = faceRadius ?? windowWidth * 0.7

  // Pipe behind the meter.
  const pipeH = r * 0.5
  const pipe = ctx.createLinearGradient(0, cy + r * 0.15 - pipeH / 2, 0, cy + r * 0.15 + pipeH / 2)
  pipe.addColorStop(0, '#5d564a')
  pipe.addColorStop(0.45, '#a39674')
  pipe.addColorStop(1, '#3b362d')
  ctx.fillStyle = pipe
  ctx.fillRect(0, cy + r * 0.15 - pipeH / 2, width, pipeH)

  // Brass body with a drop shadow.
  ctx.save()
  ctx.shadowColor = 'rgba(0,0,0,.55)'
  ctx.shadowBlur = r * 0.18
  const brass = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
  brass.addColorStop(0, '#d8c995')
  brass.addColorStop(0.5, '#8d7b4c')
  brass.addColorStop(1, '#5c4f2e')
  ctx.fillStyle = brass
  circlePath(ctx, cx, cy + r * 0.12, r)
  ctx.fill()
  ctx.restore()

  // Bezel and dial face.
  ctx.fillStyle = '#1b1f22'
  circlePath(ctx, cx, cy + r * 0.12, r * 0.9)
  ctx.fill()
  const face = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy + r * 0.12, r * 0.84)
  face.addColorStop(0, '#f4f5f1')
  face.addColorStop(1, '#d9dcd6')
  ctx.fillStyle = face
  circlePath(ctx, cx, cy + r * 0.12, r * 0.84)
  ctx.fill()

  // Face labels.
  ctx.fillStyle = '#2b3135'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `600 ${r * 0.09}px system-ui, sans-serif`
  ctx.fillText('m³', cx, cy - r * 0.36)
  ctx.font = `500 ${r * 0.055}px system-ui, sans-serif`
  ctx.fillStyle = '#5a6268'
  ctx.fillText('Qn 2.5 m³/h   CLASS B   20°C', cx, cy - r * 0.5)

  // Digit window.
  const cells = digits.length + decimals.length
  const cellW = windowWidth / cells
  const cellH = cellW * 1.45
  const left = cx - windowWidth / 2
  const top = cy - cellH / 2
  ctx.fillStyle = '#0d0f10'
  roundRectPath(ctx, left - cellW * 0.12, top - cellW * 0.12, windowWidth + cellW * 0.24, cellH + cellW * 0.24, cellW * 0.12)
  ctx.fill()

  const all = digits + decimals
  for (let i = 0; i < cells; i++) {
    const isDecimal = i >= digits.length
    const x = left + i * cellW
    const drum = ctx.createLinearGradient(0, top, 0, top + cellH)
    if (isDecimal) {
      drum.addColorStop(0, '#5a0d0d')
      drum.addColorStop(0.5, '#b31b1b')
      drum.addColorStop(1, '#5a0d0d')
    } else {
      drum.addColorStop(0, '#0a0a0a')
      drum.addColorStop(0.5, '#2a2a2a')
      drum.addColorStop(1, '#0a0a0a')
    }
    ctx.fillStyle = drum
    ctx.fillRect(x + cellW * 0.06, top, cellW * 0.88, cellH)

    ctx.save()
    ctx.beginPath()
    ctx.rect(x + cellW * 0.06, top, cellW * 0.88, cellH)
    ctx.clip()
    ctx.fillStyle = '#f5f5f2'
    ctx.font = `700 ${cellH * 0.68}px "Liberation Sans", Arial, Helvetica, sans-serif`
    const value = Number(all[i])
    // The last drum rolls slowly, showing the next digit coming up.
    const roll = i === cells - 1 ? (time * 0.35) % 1 : 0
    const textY = top + cellH / 2 + cellH * 0.04 - roll * cellH
    ctx.fillText(String(value), x + cellW / 2, textY)
    if (roll > 0) ctx.fillText(String((value + 1) % 10), x + cellW / 2, textY + cellH)
    ctx.restore()
  }

  // Drum shading.
  const shade = ctx.createLinearGradient(0, top, 0, top + cellH)
  shade.addColorStop(0, 'rgba(0,0,0,.55)')
  shade.addColorStop(0.3, 'rgba(0,0,0,0)')
  shade.addColorStop(0.7, 'rgba(0,0,0,0)')
  shade.addColorStop(1, 'rgba(0,0,0,.55)')
  ctx.fillStyle = shade
  ctx.fillRect(left, top, windowWidth, cellH)

  // Small spinning dial.
  const dialX = cx + r * 0.32
  const dialY = cy + r * 0.42
  ctx.fillStyle = '#ffffff'
  circlePath(ctx, dialX, dialY, r * 0.13)
  ctx.fill()
  ctx.strokeStyle = '#30363a'
  ctx.lineWidth = r * 0.01
  ctx.stroke()
  ctx.save()
  ctx.translate(dialX, dialY)
  ctx.rotate(time * 2.2)
  ctx.fillStyle = '#c21d1d'
  ctx.beginPath()
  ctx.moveTo(0, -r * 0.11)
  ctx.lineTo(r * 0.025, 0)
  ctx.lineTo(-r * 0.025, 0)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
  // The meter's QR sticker (its serial).
  if (qr) {
    const side = r * 0.4
    drawQrSticker(ctx, qr, cx - r * 0.56, cy + r * 0.2, side)
  }

  // Glass reflection.
  ctx.save()
  circlePath(ctx, cx, cy + r * 0.12, r * 0.84)
  ctx.clip()
  const glass = ctx.createLinearGradient(cx - r, cy - r, cx + r * 0.2, cy + r * 0.4)
  glass.addColorStop(0, 'rgba(255,255,255,.28)')
  glass.addColorStop(0.45, 'rgba(255,255,255,.04)')
  glass.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = glass
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2)
  ctx.restore()

  // Vignette.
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

function circlePath(ctx: CanvasRenderingContext2D, x: number, y: number, radius: number) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, Math.PI * 2)
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, radius: number) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}
