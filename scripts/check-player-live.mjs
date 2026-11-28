import assert from 'node:assert/strict';
import path from 'node:path';
import { playerOperation } from '../extension/player.js';
import { PLAYBACK_RATES } from '../extension/rates.js';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('.cache/playwright');
const { chromium } = await import('playwright');
const browser=await chromium.launch({channel:'chromium',headless:true});
try{
  const page=await browser.newPage();
  await page.goto('https://www.bilibili.com/video/BV1hDWi67E7D/',{waitUntil:'domcontentloaded',timeout:30000});
  await page.waitForFunction(()=>window.player?.getDuration?.()>0&&window.player?.danmaku?.getDanmakuX?.()?.config?.setting,null,{timeout:25000});
  await page.evaluate(()=>window.player.pause());
  let before=(await page.evaluate(playerOperation)).player;
  const previewPosition=Math.min(before.duration/2, 30);
  const stale=await page.evaluate(playerOperation,{op:'seek',position:previewPosition,mediaKey:'previous-video'});
  assert.equal(stale.ok,false);assert.match(stale.error,/视频已切换/);
  const operations=[{op:'seek',position:previewPosition,mediaKey:before.mediaKey},{op:'seek',delta:5},{op:'volume',delta:-.05},{op:'toggleMute'},{op:'opacity',delta:-.05},{op:'toggleDanmaku'},{op:'rateStep',delta:1},{op:'rateStep',rate:1.75,mediaKey:before.mediaKey},{op:'resetRate'},{op:'toggleFast'}];
  for(const command of operations){
    const result=await page.evaluate(playerOperation,command.op==='rateStep'?{...command,rateSteps:PLAYBACK_RATES}:command);assert.equal(result.ok,true,result.error);const s=result.player;
    if(command.op==='seek')assert.ok(Math.abs(s.currentTime-(command.position??before.currentTime+5))<1);
    if(command.op==='volume')assert.ok(Math.abs(s.volume-Math.max(0,before.volume-.05))<.015);
    if(command.op==='toggleMute')assert.equal(s.muted,!before.muted);
    if(command.op==='opacity')assert.ok(Math.abs(s.opacity-Math.max(.1,before.opacity-.05))<.015,`opacity was ${before.opacity}, now ${s.opacity}`);
    if(command.op==='toggleDanmaku')assert.equal(s.danmakuEnabled,!before.danmakuEnabled);
    if(command.rate!==undefined)assert.equal(s.rate,command.rate);
    if(command.op==='resetRate')assert.equal(s.rate,1);
    if(command.op==='toggleFast')assert.equal(s.rate,2);
    console.log(command.op,JSON.stringify({time:s.currentTime,volume:s.volume,muted:s.muted,opacity:s.opacity,danmaku:s.danmakuEnabled,rate:s.rate}));before=s;
  }
  // Compare the dial against a real keyboard hold on the same Bilibili player.
  const original=1.5;
  await page.evaluate(playerOperation,{op:'rateStep',rate:original,rateSteps:PLAYBACK_RATES});
  const hint=page.locator('.bpx-player-three-playrate-hint').first();
  const visibleHint=()=>hint.evaluate(el=>getComputedStyle(el).display!=='none'&&getComputedStyle(el).visibility!=='hidden'&&el.getBoundingClientRect().width>0);
  await page.keyboard.down('ArrowRight');
  await page.waitForFunction(rate=>window.player.getPlaybackRate()!==rate,original,{timeout:5000});
  const keyboardRate=await page.evaluate(()=>window.player.getPlaybackRate());
  assert.ok(await visibleHint());
  await page.keyboard.up('ArrowRight');
  await page.waitForFunction(rate=>window.player.getPlaybackRate()===rate,original);
  const hold={op:'speedHold',holdId:'real-player-press',mediaKey:before.mediaKey};
  const begin=await page.evaluate(playerOperation,{...hold,phase:'start'});
  assert.equal(begin.ok,true,begin.error);assert.equal(begin.player.rate,keyboardRate);
  assert.ok(await visibleHint(),'Bilibili shows its native long-press overlay');
  await page.evaluate(playerOperation,{...hold,phase:'renew'});
  await page.evaluate(playerOperation,{...hold,phase:'end'});
  await page.waitForFunction(rate=>window.player.getPlaybackRate()===rate,original);
  await hint.waitFor({state:'hidden',timeout:5000});
  assert.equal(await page.evaluate(()=>window.player.isPaused()),false);
  // An early release must restore the rate without invoking Bilibili's 5-second short seek.
  await page.evaluate(()=>window.player.pause());
  const position=await page.evaluate(()=>window.player.getCurrentTime());
  const early={...hold,holdId:'released-while-arming'};
  const starting=page.evaluate(playerOperation,{...early,phase:'start'});
  await page.waitForFunction(id=>window[Symbol.for('com.peter.bilibili.speedHold')]?.id===id,early.holdId);
  await page.evaluate(playerOperation,{...early,phase:'end'});
  await starting;
  const ended=(await page.evaluate(playerOperation)).player;
  assert.equal(ended.rate,original);assert.equal(ended.paused,false);
  assert.ok(Math.abs(ended.currentTime-position)<3,'early release must not skip forward five seconds');
  console.log('PASS Bilibili native right-arrow and dial hold at '+keyboardRate+'×, both release to '+original+'×, early release has no seek');
  // Asset extraction is a separate operation: verification must not overwrite
  // stable state icons with an arbitrary intermediate animation frame.
  await page.screenshot({path:'preview/live-player-test.png'});
  console.log('LIVE PLAYER PASS');
}finally{await browser.close();}
