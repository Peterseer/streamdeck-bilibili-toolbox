import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { Resvg } from '@resvg/resvg-js';
import { STRIP_FRAME_COUNT, TILE_WIDTH, STRIP_HEIGHT, stripTilePath } from '../src/idle-strip.mjs';

test('the shipped PNG slices form a continuous wordmark and highlight the four physical columns from left to right', async () => {
  const cache = new Map();
  const font = { loadSystemFonts:false };
  async function tile(path) {
    if (cache.has(path)) return cache.get(path);
    const png = await fs.readFile(`com.peter.bilibili.sdPlugin/${path}`);
    assert.equal(png.readUInt32BE(16), TILE_WIDTH);
    assert.equal(png.readUInt32BE(20), STRIP_HEIGHT);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><image width="200" height="100" href="data:image/png;base64,${png.toString('base64')}"/></svg>`;
    const pixels = new Resvg(svg, {font}).render().pixels;
    cache.set(path, pixels);
    return pixels;
  }

  const preview = await fs.readFile('preview/idle-strip.svg','utf8');
  const master = new Resvg(preview, {font}).render();
  assert.equal(master.width,800);assert.equal(master.height,100);
  const full = master.pixels;
  const peaks = [];
  for (let column=0; column<4; column++) {
    const still = await tile(stripTilePath(column));
    let bluePixels = 0;
    for (let y=0; y<STRIP_HEIGHT; y++) {
      const start = 4 * (y * master.width + column * TILE_WIDTH);
      assert.ok(still.subarray(y*TILE_WIDTH*4,(y+1)*TILE_WIDTH*4).equals(full.subarray(start,start+TILE_WIDTH*4)), 'tile must match its actual position in the master');
    }
    for (let p=0; p<still.length; p+=4) if(still[p+2]>160)bluePixels++;
    assert.ok(bluePixels>100,'each dial should contain a visible part of the letters');
    let maximum = 0;
    let peakFrame = -1;
    for (let frame=0; frame<STRIP_FRAME_COUNT; frame++) {
      const pixels = await tile(stripTilePath(column,frame));
      let light = 0;
      for (let p=0; p<pixels.length; p+=4) light += Math.max(0,pixels[p]-still[p]);
      if (light>maximum) { maximum=light;peakFrame=frame; }
    }
    assert.ok(maximum>10000,'the sweep must visibly reach this column');
    peaks.push(peakFrame);
  }
  assert.ok(peaks.every((frame,i)=>i===0||frame>peaks[i-1]),`brightness peaks should travel left to right: ${peaks}`);
});
