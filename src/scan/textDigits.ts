/**
 * Ported verbatim from yooz-mobile (src/vision/scan/textDigits.ts).
 *
 * Turning general-purpose OCR output into a meter reading. Pure — unit-testable.
 */

/** Letters OCR engines commonly return for drum digits. */
const LOOKALIKES: Record<string, string> = {
  O: '0', o: '0', D: '0', Q: '0', U: '0', C: '0', '°': '0',
  I: '1', l: '1', i: '1', j: '1', J: '1',
  Z: '2', z: '2',
  A: '4',
  S: '5', s: '5',
  G: '6', b: '6',
  T: '7',
  B: '8', '&': '8',
  g: '9', q: '9',
};

/**
 * The plastic ribs between drum windows come back as these. They are skipped
 * inside a digit run rather than read as '1' (which made "0|0|0|0|0" a
 * nine-digit number) or treated as a break.
 */
export const RIB_CHARS = new Set(['|', '[', ']', '!', '¦']);

/**
 * Web port addition: PaddleOCR often reads the gap between drum windows as
 * a space ("1 2 3 4 5"). The decoder keeps it as this character so the
 * caller can try the run both ways (see readFrame.ts).
 */
export const CTC_SPACE = ' ';

/** Letters that stand for zero — a new meter showing 00000 often reads as "OOOOO". */
const ZERO_LOOKALIKES = new Set(['O', 'o', 'D', 'Q', 'U', 'C', '°']);

export function isZeroLike(ch: string): boolean {
  return ch === '0' || ZERO_LOOKALIKES.has(ch);
}

export function toDigit(ch: string): string | null {
  if (ch >= '0' && ch <= '9') return ch;
  return LOOKALIKES[ch] ?? null;
}

/** Stands in for any non-digit character in decoded text, so digit runs stay apart. */
export const CTC_SEPARATOR = '·';

export type CtcResult = {
  text: string;
  /** Lowest probability among the digits in `text`. */
  confidence: number;
  /** Web port addition: the probability of each character of `text` (1 for separators). */
  charConfidences: number[];
};

/**
 * Greedy CTC decoding of a PaddleOCR recognition output, restricted to
 * digits. `probs` is [timesteps × classes] row-major softmax output where
 * class 0 is the CTC blank and classes 1..10 are '0'..'9' (true for the
 * PP-OCR English dictionaries). `charForClass` maps other classes back to
 * characters so look-alike letters can still count as digits; any other
 * symbol becomes CTC_SEPARATOR.
 */
export function ctcDecodeDigits(
  probs: ArrayLike<number>,
  timesteps: number,
  classes: number,
  charForClass: (cls: number) => string | undefined,
): CtcResult {
  let text = '';
  let confidence = 1;
  const charConfidences: number[] = [];
  let last = '';
  for (let t = 0; t < timesteps; t++) {
    const row = t * classes;
    let best = 0;
    for (let c = 1; c < classes; c++) if (probs[row + c] > probs[row + best]) best = c;
    let symbol = '';
    if (best !== 0) {
      const ch = best >= 1 && best <= 10 ? String(best - 1) : charForClass(best);
      symbol = ch === CTC_SPACE ? CTC_SPACE : ch && RIB_CHARS.has(ch) ? '' : (ch && toDigit(ch)) || CTC_SEPARATOR;
    }
    if (symbol !== last && symbol !== '') {
      text += symbol;
      const isDigit = symbol !== CTC_SEPARATOR && symbol !== CTC_SPACE;
      if (isDigit) confidence = Math.min(confidence, probs[row + best]);
      charConfidences.push(isDigit ? probs[row + best] : 1);
    }
    last = symbol;
  }
  return { text, confidence: /\d/.test(text) ? confidence : 0, charConfidences };
}
