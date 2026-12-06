/**
 * Ported from yooz-mobile (src/vision/scan/counterLocator.ts). The web build
 * feeds it Tesseract lines instead of ML Kit lines (same shape).
 *
 * Picks the counter reading out of what ML Kit read inside the guide box.
 * Pure — unit-testable.
 *
 * ML Kit may return the counter as one word ("00000"), split at the plastic
 * ribs ("0 00 0 0" or "0|0|0|0|0"), as letters ("OOOOO" on a new meter) or
 * glued to the unit ("00000m"). Working per character — with each
 * character's x-extent estimated from its word's box — handles all of them.
 * No digit count is needed: any run of minDigits–maxDigits counts, and the
 * tallest wins (the counter is the biggest print in the box).
 */
import { isZeroLike, RIB_CHARS, toDigit } from './textDigits';

export type Box = { left: number; top: number; width: number; height: number };

export type OcrWord = { text: string; confidence?: number; frame?: Box };
export type OcrTextLine = { text: string; confidence?: number; frame?: Box; elements: OcrWord[] };

export type DigitRun = {
  /** Digits only, look-alike letters already mapped (O→0, I→1…). */
  value: string;
  /** Lowest ML Kit confidence among the words it came from (1 if not reported). */
  confidence: number;
  /** Bounding box in the coordinates of the recognised image. */
  box: Box;
};

type Char = { raw: string; digit: string | null; left: number; right: number; top: number; bottom: number; conf: number };

/** Two characters further apart than this × text height belong to different runs. */
const MAX_GAP_FACTOR = 1.2;
/** Neighbouring characters whose heights differ more than this belong to different runs. */
const MAX_HEIGHT_RATIO = 1.6;

function lineChars(line: OcrTextLine): Char[] {
  const chars: Char[] = [];
  for (const word of line.elements) {
    const f = word.frame;
    const text = [...word.text];
    if (!f || text.length === 0) continue;
    const step = f.width / text.length;
    text.forEach((raw, i) => {
      chars.push({
        raw,
        digit: toDigit(raw),
        left: f.left + i * step,
        right: f.left + (i + 1) * step,
        top: f.top,
        bottom: f.top + f.height,
        conf: word.confidence && word.confidence > 0 ? word.confidence : 1,
      });
    });
  }
  return chars;
}

/**
 * A run counts if it has at least one real digit, or is all zero-like
 * letters (a new meter's "OOOOO"). That keeps words like "SOS" out.
 */
function isPlausibleRun(run: Char[]): boolean {
  return run.some(c => c.raw >= '0' && c.raw <= '9') || run.every(c => isZeroLike(c.raw));
}

/** All digit runs in the text, before any length filtering. */
export function digitRuns(lines: OcrTextLine[]): DigitRun[] {
  const runs: DigitRun[] = [];
  for (const line of lines) {
    let run: Char[] = [];
    const flush = () => {
      if (run.length > 0 && isPlausibleRun(run)) {
        const left = Math.min(...run.map(c => c.left));
        const top = Math.min(...run.map(c => c.top));
        const right = Math.max(...run.map(c => c.right));
        const bottom = Math.max(...run.map(c => c.bottom));
        runs.push({
          value: run.map(c => c.digit).join(''),
          confidence: Math.min(...run.map(c => c.conf)),
          box: { left, top, width: right - left, height: bottom - top },
        });
      }
      run = [];
    };
    for (const ch of lineChars(line)) {
      if (RIB_CHARS.has(ch.raw)) continue; // rib between drum windows
      if (ch.digit == null) {
        flush();
        continue;
      }
      const prev = run[run.length - 1];
      if (prev) {
        const prevH = prev.bottom - prev.top;
        const chH = ch.bottom - ch.top;
        const height = Math.max(prevH, chH);
        // Web port addition: also break where the text height jumps, so a small
        // unit label ("m3") next to the counter does not join its digits.
        const sizeJump = height / Math.max(1, Math.min(prevH, chH)) > MAX_HEIGHT_RATIO;
        if (ch.left - prev.right > MAX_GAP_FACTOR * height || sizeJump) flush();
      }
      run.push(ch);
    }
    flush();
  }
  return runs;
}

/** The counter reading in the box: the tallest run of an acceptable length (longer wins a tie). */
export function pickReading(
  lines: OcrTextLine[],
  limits: { minDigits: number; maxDigits: number },
): DigitRun | null {
  let best: DigitRun | null = null;
  for (const run of digitRuns(lines)) {
    if (run.value.length < limits.minDigits || run.value.length > limits.maxDigits) continue;
    if (
      !best ||
      run.box.height > best.box.height * 1.1 ||
      (run.box.height > best.box.height * 0.9 && run.value.length > best.value.length)
    ) {
      best = run;
    }
  }
  return best;
}

/**
 * Web port addition — the fixed-length rule: the counter reading is the
 * first `digits` digits, read left to right, of the counter run. The counter
 * run is the tallest run with at least `digits` digits (the counter is the
 * biggest print in the box); between runs of about the same height the
 * leftmost wins. Extra digits after the first `digits` (the red decimal
 * drums, a unit read as a digit) are dropped.
 */
export function pickFirstDigits(lines: OcrTextLine[], digits: number): DigitRun | null {
  let best: DigitRun | null = null;
  for (const run of digitRuns(lines)) {
    if (run.value.length < digits) continue;
    if (
      !best ||
      run.box.height > best.box.height * 1.1 ||
      (run.box.height > best.box.height * 0.9 && run.box.left < best.box.left)
    ) {
      best = run;
    }
  }
  return best ? { ...best, value: best.value.slice(0, digits) } : null;
}
