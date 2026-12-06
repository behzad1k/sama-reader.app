/**
 * Ported verbatim from yooz-mobile (src/vision/geometry.ts).
 *
 * Mapping between the on-screen guide box (view points) and image pixels.
 * Pure — no React Native imports, so it is unit-testable in node.
 */

export type Rect = { x: number; y: number; width: number; height: number };
export type Size = { width: number; height: number };

/** How an image is fitted into its view, same meaning as RN's resizeMode. */
export type FitMode = 'cover' | 'contain';

/**
 * Converts `rect` (in view coordinates) into the matching pixel rectangle of
 * an image that is displayed inside `view` with the given fit mode.
 * The result is rounded and clamped to the image bounds.
 */
export function viewRectToImageRect(rect: Rect, view: Size, image: Size, fit: FitMode): Rect {
  const sx = view.width / image.width;
  const sy = view.height / image.height;
  const scale = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const offsetX = (view.width - image.width * scale) / 2;
  const offsetY = (view.height - image.height * scale) / 2;

  const x0 = clamp((rect.x - offsetX) / scale, 0, image.width);
  const y0 = clamp((rect.y - offsetY) / scale, 0, image.height);
  const x1 = clamp((rect.x + rect.width - offsetX) / scale, 0, image.width);
  const y1 = clamp((rect.y + rect.height - offsetY) / scale, 0, image.height);
  const x = Math.round(x0);
  const y = Math.round(y0);
  return { x, y, width: Math.round(x1) - x, height: Math.round(y1) - y };
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}
