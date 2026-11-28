// Capture original state icons from an isolated, unsigned-in Bilibili player.
import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('.cache/playwright');
const { chromium } = await import('playwright');
const browser = await chromium.launch({channel:'chromium',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page = await browser.newPage();
  await page.goto('https://www.bilibili.com/video/BV1hDWi67E7D/',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>window.player?.getDuration?.()>0&&window.player?.danmaku?.getDanmakuX?.()?.config?.setting,null,{timeout:30000});
  const capture = async(selector,index=0) => page.locator(selector).nth(index).evaluate(element=>{
    const svg=element.cloneNode(true);
    svg.removeAttribute('width');svg.removeAttribute('height');svg.removeAttribute('style');
    svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
    return svg.outerHTML;
  });
  await page.evaluate(()=>{window.player.pause();window.player.setMuted(false);window.player.setVolume(.5);window.player.danmaku.open();});
  await page.waitForTimeout(1200); // Wait for the official Lottie animation to settle.
  const icons = {
    play:await capture('.bpx-player-ctrl-play svg'),
    volume:await capture('.bpx-player-ctrl-volume svg'),
    danmaku:await capture('.bui-danmaku-switch-on svg'),
    'danmaku-off':await capture('.bui-danmaku-switch-off svg')
  };
  await page.evaluate(()=>{window.player.setMuted(true);window.player.play();});
  await page.waitForFunction(()=>!window.player.isPaused());
  await page.waitForTimeout(1200);
  icons.pause=await capture('.bpx-player-ctrl-play svg');
  icons.muted=await capture('.bpx-player-ctrl-volume svg',1);
  assert.notEqual(icons.play,icons.pause);
  assert.notEqual(icons.volume,icons.muted);
  // Read all player SVGs and their ancestors to locate the original speed arrows.
  await page.locator('.bpx-player-video-wrap').click({force:true});
  await page.keyboard.down('ArrowRight');
  await page.waitForTimeout(850);
  const all=await page.evaluate(()=>({
    scripts:[...document.scripts].map(s=>s.src).filter(Boolean),
    icons:[...document.querySelectorAll('.bpx-player-container svg')].map(svg=>({
      parents:[svg.parentElement?.className,svg.parentElement?.parentElement?.className,svg.parentElement?.parentElement?.parentElement?.className],svg:svg.outerHTML
    }))
  }));
  await page.keyboard.up('ArrowRight');
  const fast=all.icons.find(item=>item.parents.includes('bpx-player-three-playrate-hint-icon'));
  assert.ok(fast,'Original fast-play arrows must be present');
  // Keep an untouched capture; the slow indicator is mirrored only at build time.
  icons['fast-forward']=fast.svg.replace(/^<svg[^>]*>/,'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 111 66">');
  await fs.writeFile('research/media-state-icons.json',JSON.stringify(all,null,2));
  for(const [name,svg] of Object.entries(icons))await fs.writeFile(`assets/original/${name}.svg`,svg);
  console.log('Captured original state icons:',Object.fromEntries(Object.entries(icons).map(([k,v])=>[k,v.length])));
  console.log('Player scripts:',all.scripts.filter(url=>url.includes('/player/')));
  console.log('Arrow candidates:',all.icons.map((v,i)=>({i,parents:v.parents})).filter(v=>/speed|seek|progress|toast|quick|rate|skip|jump/i.test(v.parents.join(' '))));
} finally { await browser.close(); }
