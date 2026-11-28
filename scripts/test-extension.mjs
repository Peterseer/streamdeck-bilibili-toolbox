import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
process.env.PLAYWRIGHT_BROWSERS_PATH ||= path.resolve('.cache/playwright');
const {chromium}=await import('playwright');
const roomNumber=process.argv.find(arg=>/^--live-room=[1-9]\d*$/.test(arg))?.split('=')[1];
const UUID='com.peter.bilibili';
const sd=new WebSocketServer({port:0,host:'127.0.0.1'});await new Promise(r=>sd.once('listening',r));
let sdSocket,child,context,globals={},output='',bridgePort=0;const events=[];
sd.on('connection',ws=>{sdSocket=ws;ws.on('message',buffer=>{const m=JSON.parse(buffer);events.push(m);if(m.event==='getGlobalSettings')ws.send(JSON.stringify({event:'didReceiveGlobalSettings',id:m.id,payload:{settings:globals}}));if(m.event==='setGlobalSettings')globals=m.payload;});});
async function until(fn,label,ms=12000){const deadline=Date.now()+ms;while(Date.now()<deadline){const v=await fn();if(v)return v;await delay(80)}throw Error(`${label}: timeout. ${output.slice(-1000)}`)}
function emit(event,id,payload={}){sdSocket.send(JSON.stringify({event,action:`${UUID}.${id}`,context:id,device:'test-device',payload}));}
function latestBridge(){return events.filter(e=>e.event==='sendToPropertyInspector'&&e.payload?.bridge).at(-1)?.payload.bridge;}
async function startPlugin(){
  const manifest=JSON.parse(await fs.readFile(`${UUID}.sdPlugin/manifest.json`,'utf8'));
  const info={application:{version:'7.6.1',platform:'windows',platformVersion:'10',language:'zh_CN'},plugin:{uuid:UUID,version:manifest.Version},devices:[{id:'test-device',name:'Test',type:7,size:{columns:4,rows:2}}],colors:{}};
  sdSocket=null;child=spawn(process.execPath,['--import',pathToFileURL(path.resolve('test/mock-network.mjs')).href,'bin/plugin.js','-port',String(sd.address().port),'-pluginUUID',UUID,'-registerEvent','registerPlugin','-info',JSON.stringify(info)],{cwd:path.resolve(`${UUID}.sdPlugin`),windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,BILI_DECK_TEST_PORT:String(bridgePort)}});
  child.stdout.on('data',s=>output+=s);child.stderr.on('data',s=>output+=s);
  await until(()=>sdSocket,'SDK connection');
  for(const id of ['media-seek','media-volume','media-danmaku','media-speed'])emit('willAppear',id,{controller:'Encoder',coordinates:{column:0,row:0},settings:{},isInMultiAction:false});
  emit('propertyInspectorDidAppear','media-seek');emit('sendToPlugin','media-seek',{type:'getStatus'});
  bridgePort=await until(()=>latestBridge()?.port,'isolated bridge port');
}
function fixture(title){return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body><h1 class="video-title">${title}</h1><div class="bpx-player-container"><video></video></div><script>
window.fixture={time:20,duration:600,seeks:[],rates:[],arrows:[],volume:.8,muted:false,paused:true,rate:1,opacity:.8,dm:true};let s=window.fixture;window.player={mediaElement:()=>document.querySelector('video'),getCurrentTime:()=>s.time,getDuration:()=>s.duration,getVolume:()=>s.volume,setVolume:v=>s.volume=v,getMuted:()=>s.muted,setMuted:v=>s.muted=v,isPaused:()=>s.paused,play:()=>{s.paused=false},pause:()=>{s.paused=true},seek:v=>{s.seeks.push(v);s.time=v},getPlaybackRate:()=>s.rate,setPlaybackRate:v=>{s.rates.push(v);s.rate=v},danmaku:{isOpen:()=>s.dm,open:()=>s.dm=true,close:()=>s.dm=false,getDanmakuX:()=>({config:{setting:{opacity:s.opacity}}})},setDanmakuSetting:v=>s.opacity=v.opacity};
if(document.title==='测试视频 A'){
  let timer,original,boosted=false;
  document.addEventListener('keydown',e=>{
    if(e.key!=='ArrowRight')return;
    e.preventDefault();s.arrows.push('down');original=s.rate;
    timer=setTimeout(()=>{boosted=true;s.rate=2.5;s.paused=false;},300);
  });
  document.addEventListener('keyup',e=>{
    if(e.key!=='ArrowRight')return;
    e.preventDefault();clearTimeout(timer);s.arrows.push('up');
    if(boosted)s.rate=original;else window.player.seek(s.time+5);
    boosted=false;
  });
}
</script></body></html>`;}
async function verifyLiveRoom(worker,videoTab) {
  const room=await context.newPage();
  const id=roomNumber||'881122';
  if(!roomNumber) {
    await context.route('https://live.bilibili.com/881122',route=>route.fulfill({contentType:'text/html',body:'<main id="player-ctnr"><iframe src="/blanc/881122" style="width:600px;height:360px"></iframe></main>'}));
    await context.route('https://live.bilibili.com/blanc/881122',route=>route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><meta charset="utf-8"><title>测试直播间</title><div id="live-player-ctnr"><video></video></div><script>
      const info={liveStatus:1,playingStatus:true,volume:{value:65,disabled:false},danmaku:{display:true,opacity:80}};
      window.livePlayer={getPlayerInfo:()=>info,play:()=>info.playingStatus=true,pause:()=>info.playingStatus=false,
        volume:v=>info.volume.value=v,mute:v=>info.volume.disabled=v,updateDMSetting:v=>Object.assign(info.danmaku,v),
        setFullscreenStatus:v=>document.body.classList.toggle('player-full-win',v===1)};
      </script>`}));
  }
  await room.goto('https://live.bilibili.com/'+id,{waitUntil:'domcontentloaded'});
  await room.bringToFront();
  const player=()=>latestBridge()?.player;
  await until(()=>player()?.kind==='live','detect the live room',25000);
  const windowState=()=>worker.evaluate(async()=> (await chrome.windows.getLastFocused()).state);
  const originalWindow=await windowState(), before={...player()};
  const push=id=>{emit('dialDown',id);emit('dialUp',id);};
  const turn=(id,ticks,pressed=false)=>emit('dialRotate',id,{ticks,pressed});
  const mode=async value=>until(()=>player()?.kind==='live'&&player().viewMode===value,'live view '+value);
  const tick=before.volume>.5?-1:1;
  turn('media-volume',tick);await until(()=>Math.abs(player().volume-(before.volume+tick*.05))<.011,'live volume');
  push('media-volume');await until(()=>player().muted,'live mute');
  const dmTick=before.opacity>.5?-1:1;
  turn('media-danmaku',dmTick);await until(()=>Math.abs(player().opacity-(before.opacity+dmTick*.05))<.011,'live danmaku opacity');
  push('media-danmaku');await until(()=>player().danmakuEnabled!==before.danmakuEnabled,'live danmaku switch');
  push('media-seek');await until(()=>player().paused!==before.paused,'live pause');
  push('media-seek');await until(()=>player().paused===before.paused,'resume live');
  turn('media-seek',3);assert.equal(player().duration,0);
  turn('media-speed',1);await mode('web');
  await until(()=>events.some(m=>m.context==='media-speed'&&m.payload?.value?.value==='网页模式'),'live dial feedback');
  assert.equal(await windowState(),originalWindow);
  turn('media-speed',1);await mode('fullscreen');
  await until(async()=>await windowState()==='fullscreen','actual Chrome window fullscreen');
  const liveFrame=room.frames().find(f=>new URL(f.url()).pathname==='/blanc/'+id)||room.mainFrame();
  assert.ok(await liveFrame.evaluate(()=>{const el=document.querySelector('#live-player-ctnr');const box=el.getBoundingClientRect();return Math.abs(box.width-innerWidth)<2&&Math.abs(box.height-innerHeight)<2;}),'player fills the viewport');
  turn('media-speed',1);await mode('normal');
  await until(async()=>await windowState()===originalWindow,'restore prior window state');
  turn('media-speed',-1);await mode('fullscreen');
  emit('dialDown','media-speed');await delay(850);await mode('fullscreen');
  emit('dialUp','media-speed');await mode('normal');
  emit('touchTap','media-speed',{hold:false});await mode('web');
  push('media-speed');await mode('normal');
  turn('media-speed',-1);await mode('fullscreen');
  await room.keyboard.press('Escape');await mode('normal');
  await until(async()=>await windowState()===originalWindow,'Escape restores the window');
  turn('media-speed',-1);await mode('fullscreen');
  if(originalWindow!=='fullscreen'){
    await worker.evaluate(async state=>{const win=await chrome.windows.getLastFocused();await chrome.windows.update(win.id,{state})},originalWindow);
    await mode('normal');
    turn('media-speed',-1);await mode('fullscreen');
  }
  await videoTab.bringToFront();
  await until(async()=>await windowState()===originalWindow,'leaving the tab restores the window');
  await until(()=>player()?.kind==='video','resume VOD controls after leaving the room');
  await room.bringToFront();await mode('normal');
  assert.equal(await liveFrame.evaluate(()=>document.querySelectorAll('[data-bili-deck-view]').length),0);
  await room.close();await videoTab.bringToFront();
  console.log('PASS '+(roomNumber?'real Bilibili room':'embedded live room')+': pause/resume, mute, volume, danmaku switch and opacity, normal/web/fullscreen, reverse, restore, automatic cleanup and VOD return');
}
try{
  await startPlugin();
  await fs.mkdir('.cache',{recursive:true});
  const ext=await fs.mkdtemp(path.resolve('.cache/extension-test-'));
  await fs.cp('dist/Bilibili-Dial-Extension',ext,{recursive:true});
  for(const name of ['background.js','manifest.json']){
    const file=path.join(ext,name),source=await fs.readFile(file,'utf8');
    assert.ok(source.includes('ws://127.0.0.1:29177'));
    await fs.writeFile(file,source.replace('ws://127.0.0.1:29177',`ws://127.0.0.1:${bridgePort}`));
  }
  context=await chromium.launchPersistentContext('',{channel:'chromium',headless:true,args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`]});
  await context.route('https://www.bilibili.com/video/**',route=>route.fulfill({contentType:'text/html',body:fixture(route.request().url().endsWith('A')?'测试视频 A':'测试视频 B')}));
  const errors=[];context.on('weberror',e=>errors.push(e.error().message));
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');const extensionId=new URL(worker.url()).host;
  const first=await context.newPage();await first.goto('https://www.bilibili.com/video/BVTESTA');
  const popup=await context.newPage();await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  emit('sendToPlugin','media-seek',{type:'pairBrowser'});
  const code=await until(()=>latestBridge()?.pairing?.code,'pairing code');
  await popup.locator('#code').fill(code);await popup.locator('button[type=submit]').click();
  await until(()=>latestBridge()?.connected&&latestBridge()?.player?.available,'extension paired with real SDK plugin');
  assert.equal(latestBridge().player.title,'测试视频 A');console.log('PASS pairing and player state feedback');
  const read=()=>first.evaluate(()=>window.fixture);
  const seekStart=events.length;
  for(const ticks of [1,2,-1]){emit('dialRotate','media-seek',{ticks,pressed:false});await delay(70);}
  await until(()=>events.slice(seekStart).some(m=>m.event==='setFeedback'&&m.context==='media-seek'&&m.payload.value?.value==='0:30 / 10:00'&&m.payload.value.color==='#ffadc6'),'local target on the touch strip');
  assert.deepEqual((await read()).seeks,[]);
  await first.evaluate(()=>{window.fixture.time=22;});
  await until(async()=>(await read()).time===30,'single seek to the preview');
  assert.deepEqual((await read()).seeks,[30]);
  emit('dialDown','media-seek');emit('dialUp','media-seek');await until(async()=>(await read()).paused===false,'play');
  emit('dialRotate','media-volume',{ticks:-2,pressed:false});await until(async()=>Math.abs((await read()).volume-.7)<.001,'volume');
  emit('dialDown','media-volume');emit('dialUp','media-volume');await until(async()=>(await read()).muted,'mute');
  emit('dialRotate','media-danmaku',{ticks:3,pressed:false});await until(async()=>Math.abs((await read()).opacity-.95)<.001,'opacity');
  emit('dialDown','media-danmaku');emit('dialUp','media-danmaku');await until(async()=>(await read()).dm===false,'danmaku toggle');
  for(const ticks of [1,2,-1]){emit('dialRotate','media-speed',{ticks,pressed:false});await delay(65);}
  await until(()=>events.some(m=>m.context==='media-speed'&&m.payload?.value?.value==='1.5×'&&m.payload.value.color==='#ffadc6'),'local speed preview');
  assert.deepEqual((await read()).rates,[]);
  await until(async()=>(await read()).rate===1.5,'apply selected speed once');
  assert.deepEqual((await read()).rates,[1.5]);
  emit('touchTap','media-speed',{hold:false});await until(async()=>(await read()).rate===2,'touch rate');
  emit('dialDown','media-speed');emit('dialUp','media-speed');await until(async()=>(await read()).rate===1,'reset rate');
  await until(()=>latestBridge()?.player?.rate===1,'reset acknowledged');
  emit('dialDown','media-speed');
  for(const ticks of [1,2,-2]){emit('dialRotate','media-speed',{ticks,pressed:true});await delay(380);}
  assert.deepEqual((await read()).rates,[1.5,2,1]);
  emit('dialUp','media-speed');await until(async()=>(await read()).rate===1.25,'apply held speed on release');
  emit('dialRotate','media-speed',{ticks:3,pressed:false});
  emit('dialDown','media-speed');emit('dialUp','media-speed');await delay(500);
  assert.deepEqual((await read()).rates,[1.5,2,1,1.25,1]);
  console.log('PASS speed burst and held rotation: zero rate writes while turning, one final assignment, reset cancels a pending preview');
  emit('dialDown','media-seek');
  for(const ticks of [1,1,-1]){emit('dialRotate','media-seek',{ticks,pressed:true});await delay(400);}
  assert.deepEqual((await read()).seeks,[30]);
  emit('dialUp','media-seek');await until(async()=>(await read()).time===60,'held seek on release');
  await delay(450);assert.deepEqual((await read()).seeks,[30,60]);assert.equal((await read()).paused,false);
  console.log('PASS mixed-direction burst: 0 seeks during rotation, 1 after settling; held turns: 0 seeks until release, 1 on release');
  console.log('PASS four dials, push, touch and suppression after held rotation');
  assert.deepEqual((await read()).arrows,[]);
  emit('dialRotate','media-speed',{ticks:2,pressed:false});
  await until(()=>latestBridge()?.player?.rate===1.5,'initial custom rate');
  emit('dialDown','media-speed');
  await until(async()=>(await read()).rate===2.5,'native configured long-press rate');
  await until(()=>events.some(m=>m.context==='media-speed'&&m.payload?.title?.value==='长按快进'),'hold feedback');
  await delay(1750);
  assert.deepEqual((await read()).arrows,['down']);assert.equal((await read()).rate,2.5);
  emit('dialUp','media-speed');await until(()=>latestBridge()?.player?.rate===1.5,'release restores 1.5');
  emit('dialDown','media-speed');await until(()=>latestBridge()?.player?.rate===2.5,'second long press');
  emit('dialRotate','media-speed',{ticks:1,pressed:true});
  await until(async()=>(await read()).rate===1.5,'late held turn ends temporary speed');
  emit('dialUp','media-speed');await until(()=>latestBridge()?.player?.rate===1.75,'held turn applies one step from 1.5');
  assert.deepEqual((await read()).arrows,['down','up','down','up']);
  assert.deepEqual((await read()).seeks,[30,60]);
  emit('dialDown','media-speed');await until(()=>latestBridge()?.player?.rate===2.5,'hold before physical device disconnect');
  sdSocket.send(JSON.stringify({event:'deviceDidDisconnect',device:'test-device'}));
  await until(()=>latestBridge()?.player?.rate===1.75,'unplugging the physical device releases the video');
  sdSocket.send(JSON.stringify({event:'deviceDidConnect',device:'test-device',deviceInfo:{name:'Test',type:7,size:{columns:4,rows:2}}}));
  emit('dialUp','media-speed');await delay(250);assert.equal((await read()).rate,1.75);
  console.log('PASS configured native long press, single paired key events, release to original rate and transition to held rotation');
  await popup.locator('#refresh').click();await until(async()=>(await popup.locator('#target option').count())===2,'video menu');
  const firstId=await popup.locator('#target option').nth(1).getAttribute('value');await popup.locator('#target').selectOption(firstId);
  const second=await context.newPage();await second.goto('https://www.bilibili.com/video/BVTESTB');await second.bringToFront();
  await second.evaluate(()=>{fixture.rate=1.25;});
  emit('dialDown','media-speed');await until(async()=>(await read()).rate===2.5,'hold on pinned original tab');
  await popup.locator('#target').selectOption('auto');await second.bringToFront();
  await until(()=>latestBridge()?.player?.title==='测试视频 B','change the target during a hold');
  await until(async()=>(await read()).rate===1.75,'restore the original tab during target switch');
  emit('dialUp','media-speed');await delay(450);
  assert.deepEqual(await second.evaluate(()=>[fixture.rate,fixture.rates,fixture.arrows]),[1.25,[],[]]);
  await popup.locator('#target').selectOption(firstId);
  await until(()=>latestBridge()?.player?.title==='测试视频 A','return to locked original tab');
  emit('dialRotate','media-seek',{ticks:1,pressed:false});await until(async()=>(await read()).time===65,'locked tab');assert.equal(await second.evaluate(()=>fixture.time),20);
  emit('dialDown','media-seek');emit('dialRotate','media-seek',{ticks:1,pressed:true});
  await first.close();await until(()=>latestBridge()?.player?.available===false,'closed pinned tab');
  await popup.bringToFront();await popup.locator('#refresh').click();await popup.locator('#target').selectOption('auto');await until(()=>latestBridge()?.player?.title==='测试视频 B','automatic fallback after explicitly releasing lock');
  emit('dialUp','media-seek');await delay(450);
  assert.deepEqual(await second.evaluate(()=>({seeks:fixture.seeks,paused:fixture.paused})),{seeks:[],paused:true});
  console.log('PASS multiple tabs and closed lock never silently targets another video');
  emit('dialDown','media-speed');
  await until(async()=>await second.evaluate(()=>fixture.rate===3&&!fixture.paused),'compatible player temporary speed');
  const savedToken=globals.mediaToken;child.kill();await new Promise(r=>child.once('exit',r));
  await until(async()=>await second.evaluate(()=>fixture.rate===1.25),'disconnect restores original speed',4000);
  assert.deepEqual(await second.evaluate(()=>fixture.rates),[3,1.25]);
  events.length=0;
  await startPlugin();await until(()=>latestBridge()?.connected&&latestBridge()?.player?.title==='测试视频 B','automatic reconnect after plugin restart',30000);assert.equal(globals.mediaToken,savedToken);
  await verifyLiveRoom(worker,second);
  await popup.locator('body').screenshot({path:'preview/extension-popup.png'});assert.deepEqual(errors,[]);
  console.log('PASS reconnection without pairing again; no browser script errors');
  console.log('BROWSER E2E PASS');
}catch(error){
  const bridge=latestBridge();
  console.error('Bridge diagnostics:',{connected:bridge?.connected,port:bridge?.port,error:bridge?.error,player:bridge?.player?.title});
  throw error;
}finally{await context?.close();child?.kill();for(const ws of sd.clients)ws.terminate();await new Promise(r=>sd.close(r));}
