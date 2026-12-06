/**
 * Minimal QR Code encoder: version 1 (21×21), error correction L, numeric mode,
 * mask 0 — enough for a meter serial (up to 41 digits). Used for the guide's
 * meter illustration and the demo camera's meter sticker, so real QR readers
 * (BarcodeDetector, jsQR) decode them. Follows ISO/IEC 18004 (the same steps as
 * Nayuki's reference implementation, reduced to this one case).
 */

const SIZE = 21
const DATA_CODEWORDS = 19
const ECC_CODEWORDS = 7

/** GF(2^8) product modulo x^8 + x^4 + x^3 + x^2 + 1. */
function gfMultiply(x: number, y: number): number {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z & 0xff
}

function reedSolomonRemainder(data: number[], degree: number): number[] {
  const divisor = new Array<number>(degree).fill(0)
  divisor[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      divisor[j] = gfMultiply(divisor[j], root)
      if (j + 1 < degree) divisor[j] ^= divisor[j + 1]
    }
    root = gfMultiply(root, 0x02)
  }
  const result = new Array<number>(degree).fill(0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    divisor.forEach((coef, i) => (result[i] ^= gfMultiply(coef, factor)))
  }
  return result
}

function dataCodewords(digits: string): number[] {
  const bits: number[] = []
  const push = (value: number, length: number) => {
    for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1)
  }
  push(0b0001, 4) // numeric mode
  push(digits.length, 10) // character count (versions 1–9)
  for (let i = 0; i < digits.length; i += 3) {
    const group = digits.slice(i, i + 3)
    push(Number(group), group.length * 3 + 1)
  }
  const capacity = DATA_CODEWORDS * 8
  push(0, Math.min(4, capacity - bits.length)) // terminator
  while (bits.length % 8) bits.push(0)
  const bytes: number[] = []
  for (let i = 0; i < bits.length; i += 8) bytes.push(bits.slice(i, i + 8).reduce((acc, b) => (acc << 1) | b, 0))
  for (let pad = 0xec; bytes.length < DATA_CODEWORDS; pad ^= 0xec ^ 0x11) bytes.push(pad)
  return bytes
}

/** The QR modules for `digits` (row-major, true = dark), without the quiet zone. */
export function encodeNumericQr(digits: string): boolean[][] {
  if (!/^\d{1,41}$/.test(digits)) throw new Error('encodeNumericQr: 1–41 digits')
  const modules = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false))
  const isFunction = Array.from({ length: SIZE }, () => new Array<boolean>(SIZE).fill(false))
  const set = (x: number, y: number, dark: boolean) => {
    modules[y][x] = dark
    isFunction[y][x] = true
  }

  // Timing patterns.
  for (let i = 0; i < SIZE; i++) {
    set(6, i, i % 2 === 0)
    set(i, 6, i % 2 === 0)
  }
  // Finder patterns with their separators.
  for (const [cx, cy] of [
    [3, 3],
    [SIZE - 4, 3],
    [3, SIZE - 4],
  ]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx
        const y = cy + dy
        if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) continue
        const dist = Math.max(Math.abs(dx), Math.abs(dy))
        set(x, y, dist !== 2 && dist !== 4)
      }
    }
  }
  // Format information: error correction L (01), mask 0.
  const formatData = (0b01 << 3) | 0
  let rem = formatData
  for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
  const format = ((formatData << 10) | rem) ^ 0x5412
  const bit = (i: number) => ((format >>> i) & 1) !== 0
  for (let i = 0; i <= 5; i++) set(8, i, bit(i))
  set(8, 7, bit(6))
  set(8, 8, bit(7))
  set(7, 8, bit(8))
  for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i))
  for (let i = 0; i < 8; i++) set(SIZE - 1 - i, 8, bit(i))
  for (let i = 8; i < 15; i++) set(8, SIZE - 15 + i, bit(i))
  set(8, SIZE - 8, true) // dark module

  // Data and error correction, in the zigzag order.
  const data = dataCodewords(digits)
  const codewords = [...data, ...reedSolomonRemainder(data, ECC_CODEWORDS)]
  let i = 0
  for (let right = SIZE - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < SIZE; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const upward = ((right + 1) & 2) === 0
        const y = upward ? SIZE - 1 - vert : vert
        if (!isFunction[y][x] && i < codewords.length * 8) {
          modules[y][x] = ((codewords[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0
          i++
        }
      }
    }
  }
  // Mask 0: invert data modules where (x + y) is even.
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (!isFunction[y][x] && (x + y) % 2 === 0) modules[y][x] = !modules[y][x]
  return modules
}

/** Draws a QR sticker (white card + quiet zone + modules) with its top-left at (x, y). */
export function drawQrSticker(ctx: CanvasRenderingContext2D, modules: boolean[][], x: number, y: number, size: number) {
  const quiet = 2
  const n = modules.length + quiet * 2
  const cell = size / n
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x, y, size, size)
  ctx.fillStyle = '#111111'
  modules.forEach((row, r) =>
    row.forEach((dark, c) => {
      if (dark) ctx.fillRect(x + (c + quiet) * cell, y + (r + quiet) * cell, Math.ceil(cell * 100) / 100 + 0.35, Math.ceil(cell * 100) / 100 + 0.35)
    }),
  )
}
