import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { MediaBridge, cleanPlayer } from '../src/bridge.mjs';
import { dialCommand,pushCommand,mediaFeedback,timeLabel,MEDIA_IDS } from '../src/media.mjs';
import { chooseTarget,isVideoUrl,mediaKind } from '../extension/target.js';
import { setTimeout as delay } from 'node:timers/promises';
test('dial commands use sensible steps and distinguish pressed rotation',()=>{
  assert.deepEqual(dialCommand('media-seek',2),{op:'seek',delta:10});
  assert.deepEqual(dialCommand('media-seek',-1,true),{op:'seek',delta:-30});
  assert.deepEqual(dialCommand('media-volume',1,true),{op:'volume',delta:.01});
  assert.equal(dialCommand('media-speed',NaN),null);
  assert.equal(pushCommand('media-speed',true).op,'toggleFast');
  assert.equal(pushCommand('media-speed').op,'resetRate');
  assert.equal(timeLabel(3661),'1:01:01');
});
test('target selection prioritizes the explicit lock, including when it closes',()=>{
  const tabs=[{id:1,lastAccessed:20,player:{available:true,paused:false}},{id:2,lastAccessed:30,player:{available:true,paused:true}}];
  assert.equal(chooseTarget(tabs,2,null).id,2);
  assert.equal(chooseTarget(tabs,2,1).id,1);
  assert.equal(chooseTarget(tabs,2,999),null);
  assert.equal(chooseTarget(tabs,9,null).id,1);
  assert.equal(isVideoUrl('https://www.bilibili.com/video/BVtest'),true);
  assert.equal(isVideoUrl('https://www.bilibili.com.evil.example/video/BVtest'),false);
});
test('browser state is bounded and disconnection does not claim playback',()=>{
  const s=cleanPlayer({available:true,volume:200,opacity:-1,rate:NaN,title:'x'.repeat(1000),duration:Infinity});
  assert.equal(s.volume,1);assert.equal(s.opacity,0);assert.equal(s.rate,1);assert.equal(s.title.length,160);assert.equal(s.duration,0);
  assert.equal(mediaFeedback('media-volume',{connected:false}).value.value,'未连接扩展');
});
test('live rooms reuse the four existing actions without seeking or changing playback speed',()=>{
  for(const url of ['https://live.bilibili.com/123','https://live.bilibili.com/blanc/123/?from=home'])assert.equal(mediaKind(url),'live');
  for(const url of ['https://live.bilibili.com/','https://live.bilibili.com/p/center','https://live.bilibili.com.evil.example/123'])assert.equal(mediaKind(url),null);
  const live=cleanPlayer({available:true,kind:'live',viewMode:'web',tabId:3,mediaKey:'live:123',title:'直播房间',currentTime:95,duration:86400});
  assert.equal(live.duration,0);assert.equal(dialCommand('media-seek',1,false,live),null);
  assert.deepEqual(dialCommand('media-speed',-1,false,live),{op:'viewStep',delta:-1,tabId:3,mediaKey:'live:123'});
  assert.equal(pushCommand('media-speed',false,live).op,'resetView');
  assert.equal(pushCommand('media-speed',true,live).delta,1);
  const show=(id,p)=>mediaFeedback(id,{connected:true,player:p});
  assert.equal(show('media-seek',live).value.value,'直播中');assert.equal(show('media-seek',live).hint.value,'直播房间');
  assert.equal(show('media-seek',live).indicator.enabled,false);
  const modes={normal:'普通窗口',web:'网页模式',fullscreen:'全屏模式'};
  for(const [viewMode,value] of Object.entries(modes)){
    const view=show('media-speed',{...live,viewMode});
    assert.equal(view.value.value,value);assert.equal(view.hint.value,'观看模式');assert.equal(view.icon.value,'imgs/dials/view-'+viewMode+'.png');
  }
  assert.equal(show('media-speed',{...live,kind:'video',rate:1.5}).value.value,'1.5×');
});
test('dial icons describe the actual player state, and off danmaku never shows opacity',()=>{
  const player={available:true,title:'Only the progress dial shows this title',paused:false,volume:.6,muted:false,currentTime:15,duration:60,danmakuSupported:true,danmakuEnabled:true,opacity:.8,rate:1};
  const feedback=(id,change={})=>mediaFeedback(id,{connected:true,player:{...player,...change}});
  assert.equal(feedback('media-seek').icon.value,'imgs/dials/play.png');
  assert.equal(feedback('media-seek',{paused:true}).icon.value,'imgs/dials/pause.png');
  assert.equal(feedback('media-volume',{muted:true}).icon.value,'imgs/dials/muted.png');
  assert.equal(feedback('media-volume',{muted:false}).icon.value,'imgs/dials/volume.png');
  const off=feedback('media-danmaku',{danmakuEnabled:false,opacity:.65});
  assert.equal(off.icon.value,'imgs/dials/danmaku-off.png');assert.equal(off.value.value,'弹幕已关闭');assert.equal(off.indicator.value,0);
  const on=feedback('media-danmaku',{opacity:.65});
  assert.equal(on.value.value,'65%');assert.equal(on.value.font.size,24);
  assert.equal(feedback('media-danmaku',{danmakuSupported:false}).value.value,'不可用');
  for(const [rate,icon] of [[.75,'slow'],[1,'play'],[1.5,'fast-forward']])assert.equal(feedback('media-speed',{rate}).icon.value,`imgs/dials/${icon}.png`);
  assert.equal(feedback('media-seek').hint.value,player.title);
  for(const [id,name] of [['media-volume','音量调节'],['media-danmaku','弹幕调节'],['media-speed','播放速度']])assert.equal(feedback(id).hint.value,name);
});
test('idle feedback hides every control and restores all fields on the next video',()=>{
  for(const id of MEDIA_IDS) {
    const idle=mediaFeedback(id,{connected:true,player:{available:false}},{idleAnimation:false});
    for(const key of ['title','icon','value','hint','indicator'])assert.equal(idle[key].enabled,false);
    assert.deepEqual(idle.idleLogo,{enabled:true,value:'imgs/idle/logo.png'});
    const active=mediaFeedback(id,{connected:true,player:cleanPlayer({available:true,title:'New video',danmakuSupported:true,danmakuEnabled:true})});
    for(const key of ['title','icon','value','hint','indicator'])assert.equal(active[key].enabled,true);
    assert.equal(active.idleLogo.enabled,false);
    const disconnected=mediaFeedback(id,{connected:false});
    assert.equal(disconnected.idleLogo.enabled,false);assert.equal(disconnected.value.enabled,true);
  }
});
test('local bridge rejects website origins, requires pairing, routes commands and handles disconnect',{timeout:15000},async t=>{
  const bridge=new MediaBridge({port:0});bridge.configure('a'.repeat(64));await bridge.start();t.after(()=>bridge.close());
  assert.equal(bridge.server.address().address,'127.0.0.1');
  const url=`ws://127.0.0.1:${bridge.port}/bilibili`;
  const bad=new WebSocket(url,{origin:'https://www.bilibili.com'});
  await new Promise(resolve=>bad.on('error',error=>{assert.match(error.message,/401/);resolve()}));
  const socket=new WebSocket(url,{origin:`chrome-extension://${'a'.repeat(32)}`});
  const received=[];socket.on('message',data=>received.push(JSON.parse(data)));
  await new Promise(resolve=>socket.once('open',resolve));
  socket.send(JSON.stringify({type:'state',player:{available:true,title:'untrusted'}}));await delay(30);assert.equal(bridge.snapshot.player,null);
  const code=bridge.beginPairing().code;
  socket.send(JSON.stringify({type:'auth',token:'中'.repeat(64)}));await delay(30);assert.equal(bridge.snapshot.connected,false);
  socket.send(JSON.stringify({type:'pair',code:'000000'}));await delay(30);assert.equal(bridge.snapshot.connected,false);
  socket.send(JSON.stringify({type:'pair',code}));await delay(30);assert.equal(bridge.snapshot.connected,true);assert.equal(bridge.snapshot.pairing,null);
  assert.equal(received.find(m=>m.type==='paired').token,'a'.repeat(64));
  socket.send(JSON.stringify({type:'state',player:{available:true,title:'video',duration:120,volume:.5}}));await delay(30);assert.equal(bridge.snapshot.player.title,'video');
  socket.on('message',data=>{const m=JSON.parse(data);if(m.type==='command')socket.send(JSON.stringify({type:'result',id:m.id,ok:true,player:{available:true,volume:.6}}))});
  assert.equal((await bridge.command({op:'volume',delta:.1})).ok,true);assert.equal(bridge.snapshot.player.volume,.6);
  socket.close();await delay(30);assert.equal(bridge.snapshot.connected,false);assert.equal(bridge.snapshot.player,null);
  assert.equal((await bridge.command({op:'seek',delta:5})).ok,false);
});
