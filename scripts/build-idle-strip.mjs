import fs from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import {
  TILE_WIDTH, STRIP_HEIGHT, STRIP_WIDTH, STRIP_FRAME_MS, STRIP_FRAME_COUNT,
  SWEEP_RADIUS, stripTilePath, sweepCenter
} from '../src/idle-strip.mjs';

// The source wordmark is a single compound path. Keep each glyph, its dots and
// its counters together when adding tracking for the unusually wide screen.
const glyphContours = [
  [14, 16], [3, 7, 10], [1], [4, 8, 12],  // bili
  [15, 17], [2, 6, 11], [0], [5, 9, 13]   // bili
];
const tracking = [0, 24, 96, 120, 204, 228, 300, 324];

function wordmarkClip(source) {
  // resvg converts relative subpaths to absolute coordinates before splitting.
  const svg = new Resvg(source, {font:{loadSystemFonts:false}}).toString();
  const contours = svg.match(/<path\b[^>]*\sd="([^"]+)"/)?.[1].match(/M[^M]*/g);
  if (contours?.length !== 18) throw Error('The Bilibili wordmark contours have changed.');
  const scale = 88 / 1024;
  const left = (STRIP_WIDTH - 2240 * scale - tracking.at(-1)) / 2;
  return glyphContours.map((indexes, i) => {
    const path = indexes.map(index => contours[index]).join(' ');
    return `<path transform="translate(${left + tracking[i]} 6) scale(${scale})" d="${path}"/>`;
  }).join('');
}

function stripScene(clip, center, animate = '') {
  const x = center ?? 0;
  const fill = center === null ? '#00aeec' : 'url(#light)';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${STRIP_WIDTH}" height="${STRIP_HEIGHT}" viewBox="0 0 ${STRIP_WIDTH} ${STRIP_HEIGHT}">
    <defs>
      <clipPath id="wordmark">${clip}</clipPath>
      <linearGradient id="light" gradientUnits="userSpaceOnUse" x1="${x-SWEEP_RADIUS}" x2="${x+SWEEP_RADIUS}" y1="0" y2="0">
        <stop stop-color="#00aeec"/><stop offset=".25" stop-color="#3dcdf5"/><stop offset=".5" stop-color="#c7f5ff"/><stop offset=".75" stop-color="#3dcdf5"/><stop offset="1" stop-color="#00aeec"/>${animate}
      </linearGradient>
    </defs>
    <rect width="800" height="100" fill="#14171e"/>
    <rect width="800" height="100" clip-path="url(#wordmark)" fill="${fill}"/>
  </svg>`;
}

export async function buildIdleStrip(root, source) {
  const clip = wordmarkClip(source);
  await fs.mkdir(`${root}/imgs/idle/strip`, { recursive: true });
  // Each PNG is an exact crop of one 800 × 100 master, including at a seam.
  for (let frame = -1; frame < STRIP_FRAME_COUNT; frame++) {
    const time = frame < 0 ? null : frame;
    const scene = stripScene(clip, sweepCenter(time));
    for (let column = 0; column < STRIP_WIDTH / TILE_WIDTH; column++) {
      const path = stripTilePath(column, time);
      if (time !== null && path === stripTilePath(column)) continue;
      const left = column * TILE_WIDTH;
      const crop = { left, right:left + TILE_WIDTH, top:0, bottom:STRIP_HEIGHT };
      const tile = new Resvg(scene, { crop, font:{loadSystemFonts:false} }).render().asPng();
      await fs.writeFile(`${root}/${path}`, tile);
    }
  }

  // The preview steps through the same positions and timing as the device.
  const centers = Array.from({length:STRIP_FRAME_COUNT}, (_, f) => sweepCenter(f) ?? -SWEEP_RADIUS);
  const motion = `<animateTransform attributeName="gradientTransform" type="translate" values="${centers.join(';')}" calcMode="discrete" dur="${STRIP_FRAME_COUNT*STRIP_FRAME_MS}ms" repeatCount="indefinite"/>`;
  await fs.writeFile('preview/idle-strip.svg', stripScene(clip, 0, motion));
}
