import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer, WebSocket } from 'ws';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { UUID } from '../src/config.mjs';
import { MEDIA_IDS } from '../src/media.mjs';

test('built plugin: shortcuts, account, media state transitions and idle animation lifecycle', {timeout:20000}, async t => {
  const server = new WebSocketServer({ port:0, host:'127.0.0.1' });
  await new Promise(resolve=>server.once('listening',resolve));
  let socket, globals={}, output=''; const messages=[]; const waiters=new Set();
  function waitFor(predicate, from=0) {
    const found=messages.slice(from).find(predicate); if(found)return Promise.resolve(found);
    return new Promise((resolve,reject)=> {
      const waiter=m=>{if(predicate(m)){clearTimeout(timer);waiters.delete(waiter);resolve(m)}};
      const timer=setTimeout(()=>{waiters.delete(waiter);reject(Error(`Timed out waiting for ${predicate}. Child output: ${output}. Recent events: ${messages.slice(-8).map(m=>m.event).join(', ')}`))},5000);
      waiters.add(waiter);
    });
  }
  server.on('connection',ws=>{
    socket=ws;
    ws.on('message',buffer=>{
      const m=JSON.parse(buffer);messages.push(m);
      if(m.event==='getGlobalSettings')ws.send(JSON.stringify({event:'didReceiveGlobalSettings',context:UUID,id:m.id,payload:{settings:globals}}));
      if(m.event==='setGlobalSettings')globals=m.payload;
      for(const fn of waiters)fn(m);
    });
  });
  const devices=['device','other-device'].map(id=>({id,type:7,name:'Stream Deck+',size:{columns:4,rows:2}}));
  const application={application:{version:'7.6.1',platform:'windows',platformVersion:'10',language:'zh_CN',font:'Microsoft YaHei'},plugin:{uuid:UUID,version:'1.1.3.0'},devices,colors:{}};
  const child=spawn(process.execPath,['--import',pathToFileURL(path.resolve('test/mock-network.mjs')).href,'bin/plugin.js','-port',String(server.address().port),'-pluginUUID',UUID,'-registerEvent','registerPlugin','-info',JSON.stringify(application)],{cwd:path.resolve(`${UUID}.sdPlugin`),windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,BILI_DECK_TEST_PORT:'0'}});
  child.stdout.on('data',s=>output+=s);child.stderr.on('data',s=>output+=s);
  t.after(async()=>{child.kill();socket?.terminate();await new Promise(resolve=>server.close(resolve));});
  await waitFor(m=>m.event==='registerPlugin');await waitFor(m=>m.event==='getGlobalSettings');
  const emit=(event,id,context,payload={},device='device')=>socket.send(JSON.stringify({event,action:`${UUID}.${id}`,context,device,payload}));
  const appear=(id,controller='Keypad')=>emit('willAppear',id,id,{controller,settings:{},coordinates:{column:0,row:0},isInMultiAction:false});
  appear('home');appear('dynamic');appear('live');appear('profile');appear('followers');appear('favorites');appear('navigator','Encoder');
  await waitFor(m=>m.event==='setImage'&&m.context==='profile');
  for(const [id,url] of [['home','https://www.bilibili.com/'],['dynamic','https://t.bilibili.com/'],['live','https://link.bilibili.com/#/my-room/start-live']]) {
    const start=messages.length;emit('keyDown',id,id);emit('keyUp',id,id);
    await waitFor(m=>m.event==='openUrl'&&m.payload.url===url,start);
  }
  emit('propertyInspectorDidAppear','profile','profile');
  emit('sendToPlugin','profile','profile',{type:'bind',uid:'2',interval:60});
  await waitFor(m=>m.event==='setGlobalSettings'&&m.payload.uid==='2');
  await waitFor(m=>m.event==='setImage'&&m.context==='profile'&&m.payload.image.startsWith('data:image/png'));
  const fans=await waitFor(m=>m.event==='setImage'&&m.context==='followers'&&m.payload.image.startsWith('data:image/svg+xml')&&Buffer.from(m.payload.image.split(',')[1],'base64').toString().includes('123,456'));
  assert.ok(fans);assert.equal(globals.uid,'2');assert.equal(globals.interval,60);assert.match(globals.mediaToken,/^[0-9a-f]{64}$/);
  let start=messages.length;emit('keyDown','profile','profile');emit('keyUp','profile','profile');
  await waitFor(m=>m.event==='openUrl'&&m.payload.url==='https://space.bilibili.com/2',start);
  start=messages.length;emit('dialRotate','navigator','navigator',{ticks:1,pressed:false});
  await waitFor(m=>m.event==='setFeedback'&&m.context==='navigator'&&m.payload.value==='动态',start);
  emit('dialDown','navigator','navigator');emit('dialUp','navigator','navigator');
  await waitFor(m=>m.event==='openUrl'&&m.payload.url==='https://t.bilibili.com/',start);
  emit('willAppear','followers','fans-dial',{controller:'Encoder',settings:{},coordinates:{column:1,row:0},isInMultiAction:false});
  start=messages.length;emit('dialRotate','followers','fans-dial',{ticks:1,pressed:false});
  await waitFor(m=>m.event==='setFeedback'&&m.context==='fans-dial'&&m.payload.value==='12.35万',start);
  start=messages.length;emit('touchTap','followers','fans-dial',{hold:true,tapPos:[20,20]});
  await waitFor(m=>m.event==='openUrl'&&m.payload.url==='https://space.bilibili.com/2/fans/fans',start);
  start=messages.length;emit('keyDown','followers','followers');await delay(700);emit('keyUp','followers','followers');
  await waitFor(m=>m.event==='openUrl'&&m.payload.url==='https://space.bilibili.com/2/fans/fans',start);
  start=messages.length;emit('sendToPlugin','profile','profile',{type:'bind',uid:'bad',interval:60});
  await waitFor(m=>m.event==='sendToPropertyInspector'&&m.payload.type==='error',start);assert.equal(globals.uid,'2');
  start=messages.length;emit('sendToPlugin','profile','profile',{type:'unbind'});
  await waitFor(m=>m.event==='setGlobalSettings'&&m.payload.uid==='',start);
  await waitFor(m=>m.event==='setImage'&&m.context==='profile'&&m.payload.image==='imgs/keys/profile.png',start);
  await waitFor(m=>m.event==='setImage'&&m.context==='followers'&&Buffer.from(m.payload.image.split(',')[1],'base64').toString().includes('绑定 UID'),start);

  for(const id of MEDIA_IDS)appear(id,'Encoder');
  emit('propertyInspectorDidAppear','media-seek','media-seek');
  start=messages.length;emit('sendToPlugin','media-seek','media-seek',{type:'getStatus'});
  const status=await waitFor(m=>m.event==='sendToPropertyInspector'&&m.payload.bridge?.port>0,start);
  const browser=new WebSocket(`ws://127.0.0.1:${status.payload.bridge.port}/bilibili`,{origin:`chrome-extension://${'a'.repeat(32)}`});
  t.after(()=>browser.terminate());
  await new Promise(resolve=>browser.once('open',resolve));
  start=messages.length;browser.send(JSON.stringify({type:'auth',token:globals.mediaToken}));
  for(const id of MEDIA_IDS)await waitFor(m=>m.event==='setFeedback'&&m.context===id&&m.payload.idleLogo?.enabled===true&&m.payload.value?.enabled===false,start);
  const idleStart=messages.length;
  const frame=await waitFor(m=>m.event==='setFeedback'&&m.context==='media-seek'&&m.payload.idleLogo?.value?.endsWith('logo-01.png'),idleStart);
  assert.deepEqual(Object.keys(frame.payload),['idleLogo'],'animation must send only the changing image');
  // Turning animation off persists a static image and stops repeat updates.
  start=messages.length;
  for(const id of MEDIA_IDS)emit('didReceiveSettings',id,id,{settings:{idleAnimation:false}});
  for(const id of MEDIA_IDS)await waitFor(m=>m.event==='setFeedback'&&m.context===id&&m.payload.idleLogo?.value==='imgs/idle/logo.png',start);
  start=messages.length;await delay(650);
  assert.equal(messages.slice(start).filter(m=>m.event==='setFeedback'&&MEDIA_IDS.includes(m.context)).length,0);

  const place=(id,column,device='device',context=id) => emit('willAppear',id,context,{
    controller:'Encoder', settings:{idleAnimation:false}, coordinates:{column,row:0}, isInMultiAction:false
  },device);
  const remove=(id,context=id,device='device') => emit('willDisappear',id,context,{controller:'Encoder',settings:{}},device);
  const imageAfter=(context,path,after) => waitFor(m=>m.event==='setFeedback'&&m.context===context&&m.payload.idleLogo?.value===path,after);
  for(const id of MEDIA_IDS) remove(id);
  start=messages.length;
  // Missing the last dial locally. A fourth one on another Deck must stay separate.
  for(const column of [2,0,1]) place(MEDIA_IDS[column],column);
  place('media-speed',3,'other-device','other-speed');
  await imageAfter('other-speed','imgs/idle/logo.png',start);
  for(const id of MEDIA_IDS.slice(0,3))await imageAfter(id,'imgs/idle/logo.png',start);
  assert.ok(!messages.slice(start).some(m=>m.payload?.idleLogo?.value?.includes('/strip/')));

  remove('media-volume'); remove('media-danmaku');
  start=messages.length;
  place('media-volume',2);place('media-danmaku',1);place('media-speed',3);
  await imageAfter('media-speed','imgs/idle/logo.png',start);
  assert.ok(!messages.slice(start).some(m=>m.payload?.idleLogo?.value?.includes('/strip/')),'wrong order must not merge');
  remove('media-danmaku'); remove('media-volume');
  start=messages.length;place('media-volume',1);place('media-danmaku',2);
  for(const [column,id] of MEDIA_IDS.entries())await imageAfter(id,`imgs/idle/strip/tile-${column}.png`,start);
  assert.ok(!messages.slice(start).some(m=>m.context==='other-speed'&&m.payload?.idleLogo?.value?.includes('/strip/')));
  for(const id of MEDIA_IDS.slice(0,3))emit('didReceiveSettings',id,id,{settings:{idleAnimation:true}});
  start=messages.length;await delay(500);
  assert.ok(!messages.slice(start).some(m=>m.payload?.idleLogo),'any one static preference freezes all four pieces');
  start=messages.length;emit('didReceiveSettings','media-speed','media-speed',{settings:{idleAnimation:true}});
  const sweep=await waitFor(m=>m.event==='setFeedback'&&m.context==='media-seek'&&/strip\/tile-0-\d+\.png$/.test(m.payload.idleLogo?.value),start);
  assert.deepEqual(Object.keys(sweep.payload),['idleLogo']);

  const player={available:true,title:'Actual test video',paused:false,currentTime:15,duration:120,volume:.6,muted:false,danmakuSupported:true,danmakuEnabled:true,opacity:.8,rate:1};
  browser.on('message',data=>{
    const m=JSON.parse(data);if(m.type!=='command')return;
    const op=m.command.op;
    if(op==='togglePause')player.paused=!player.paused;
    if(op==='toggleMute')player.muted=!player.muted;
    if(op==='toggleDanmaku')player.danmakuEnabled=!player.danmakuEnabled;
    if(op==='rateStep')player.rate=m.command.delta>0?1.5:.75;
    if(op==='resetRate')player.rate=1;
    browser.send(JSON.stringify({type:'result',id:m.id,ok:true,player}));
  });
  start=messages.length;browser.send(JSON.stringify({type:'state',player:{...player,paused:true}}));
  for(const id of MEDIA_IDS)await waitFor(m=>m.event==='setFeedback'&&m.context===id&&m.payload.idleLogo?.enabled===false&&m.payload.value?.enabled===true&&m.payload.indicator?.enabled===true,start);
  await waitFor(m=>m.context==='media-seek'&&m.payload.icon?.value==='imgs/dials/pause.png',start);
  start=messages.length;browser.send(JSON.stringify({type:'state',player}));
  await waitFor(m=>m.context==='media-seek'&&m.payload.icon?.value==='imgs/dials/play.png',start);
  for(const [id,icon] of [['media-seek','pause'],['media-volume','muted'],['media-danmaku','danmaku-off']]){
    start=messages.length;emit('dialDown',id,id);emit('dialUp',id,id);
    const changed=await waitFor(m=>m.event==='setFeedback'&&m.context===id&&m.payload.icon?.value===`imgs/dials/${icon}.png`,start);
    if(id==='media-danmaku')assert.equal(changed.payload.value.value,'弹幕已关闭');
  }
  start=messages.length;emit('dialRotate','media-speed','media-speed',{ticks:-1,pressed:false});
  await waitFor(m=>m.event==='setFeedback'&&m.context==='media-speed'&&m.payload.icon?.value==='imgs/dials/slow.png',start);
  start=messages.length;emit('dialDown','media-speed','media-speed');emit('dialUp','media-speed','media-speed');
  await waitFor(m=>m.event==='setFeedback'&&m.context==='media-speed'&&m.payload.icon?.value==='imgs/dials/play.png',start);
  start=messages.length;emit('dialRotate','media-speed','media-speed',{ticks:1,pressed:false});
  await waitFor(m=>m.event==='setFeedback'&&m.context==='media-speed'&&m.payload.icon?.value==='imgs/dials/fast-forward.png',start);
  start=messages.length;emit('touchTap','media-danmaku','media-danmaku',{hold:false});
  const restored=await waitFor(m=>m.event==='setFeedback'&&m.context==='media-danmaku'&&m.payload.value?.value==='80%',start);
  assert.equal(restored.payload.value.font.size,24,'restore percentage font after the off message');
  start=messages.length;
  for(const id of MEDIA_IDS)emit('didReceiveSettings',id,id,{settings:{idleAnimation:true}});
  browser.send(JSON.stringify({type:'state',player:{available:false}}));
  for(const id of MEDIA_IDS)await waitFor(m=>m.event==='setFeedback'&&m.context===id&&m.payload.idleLogo?.enabled===true&&m.payload.hint?.enabled===false,start);
  // Removing a slice must repair the other dials immediately, even with all motion off.
  for(const id of MEDIA_IDS)emit('didReceiveSettings',id,id,{settings:{idleAnimation:false}});
  start=messages.length;remove('media-speed');
  for(const id of MEDIA_IDS.slice(0,3))await imageAfter(id,'imgs/idle/logo.png',start);
  for(const id of MEDIA_IDS.slice(0,3))remove(id);
  remove('media-speed','other-speed','other-device');
  await delay(100);start=messages.length;await delay(650);
  assert.equal(messages.slice(start).filter(m=>m.event==='setFeedback'&&MEDIA_IDS.includes(m.context)).length,0,'hidden dials must stop animating');
  assert.equal(child.exitCode,null);
});
