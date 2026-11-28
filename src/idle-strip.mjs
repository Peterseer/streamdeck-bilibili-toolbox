// Each encoder controls one viewport on the same physical strip.
export const TILE_WIDTH = 200;
export const STRIP_HEIGHT = 100;
export const STRIP_WIDTH = 4 * TILE_WIDTH;
export const STRIP_FRAME_MS = 200;
export const STRIP_FRAME_COUNT = 40;
export const SWEEP_RADIUS = 72;
const movingFrames = 32;

export function sweepCenter(frame) {
  if (frame == null) return null;
  const phase = frame % STRIP_FRAME_COUNT;
  if (phase >= movingFrames) return null;
  const distance = STRIP_WIDTH + 2 * SWEEP_RADIUS;
  return -SWEEP_RADIUS + distance * phase / (movingFrames - 1);
}

export function stripTilePath(column, frame = null) {
  const base = `imgs/idle/strip/tile-${column}`;
  const center = sweepCenter(frame);
  const left = column * TILE_WIDTH;
  // Returning the same path for untouched slices avoids resending the whole strip.
  if (center === null || center + SWEEP_RADIUS <= left || center - SWEEP_RADIUS >= left + TILE_WIDTH) {
    return `${base}.png`;
  }
  return `${base}-${String(frame % STRIP_FRAME_COUNT).padStart(2, '0')}.png`;
}
