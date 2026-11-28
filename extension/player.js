// Serialized by chrome.scripting into the MAIN world. Keep every helper inside
// this function. No pairing secrets, browser APIs or account data enter a page.
export async function playerOperation(command = {op:'state'}) {
  if (location.origin !== 'https://www.bilibili.com') return {ok:false,error:'视频页面已切换',player:{available:false}};
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  const finite=(v,fallback=0)=>Number.isFinite(Number(v))?Number(v):fallback;
  const allowed=['state','seek','volume','opacity','rateStep','togglePause','toggleMute','toggleDanmaku','resetRate','toggleFast','speedHold'];
  if(!allowed.includes(command?.op))return {ok:false,error:'不支持的播放器操作'};
  const holdSlot=Symbol.for('com.peter.bilibili.speedHold');
  if(command.op==='speedHold'){
    if(typeof command.holdId!=='string'||!command.holdId.length||command.holdId.length>80||!['start','renew','end'].includes(command.phase))return {ok:false,error:'无效的长按操作'};
    // A release can arrive after the page has replaced or removed the video.
    if(command.phase!=='start'){
      const owner=window[holdSlot];
      if(owner?.id===command.holdId){
        if(command.phase==='renew')owner.renew();else await owner.end();
      }
      return {ok:true};
    }
  }
  const p=window.player;
  const native=p&&['getCurrentTime','getDuration','getVolume','setVolume','getPlaybackRate','setPlaybackRate','getMuted','setMuted','isPaused','play','pause','seek'].every(name=>typeof p[name]==='function');
  const video=(native&&p.mediaElement?.())||document.querySelector('.bpx-player-video-wrap video, .bilibili-player-video video, video');
  if(!video||(!native&&typeof video.play!=='function'))return {ok:false,error:'页面暂未加载视频，请先在网页中开始播放',player:{available:false}};
  const root=video.closest?.('.bpx-player-container, .bilibili-player')||document;
  const dm=p?.danmaku;
  const dmInput=root.querySelector('.bpx-player-dm-switch input, .bpx-player-dm-switch .bui-switch-input, .bilibili-player-video-danmaku-switch input');
  const dmLayer=root.querySelector('.bpx-player-render-dm-wrap, .bpx-player-dm-wrap, .bilibili-player-video-danmaku');
  const canDm=typeof dm?.isOpen==='function'&&typeof dm?.open==='function'&&typeof dm?.close==='function';
  function opacity(){
    const configured=dm?.getDanmakuX?.()?.config?.setting?.opacity;
    if(Number.isFinite(configured))return clamp(configured,0,1);
    const text=root.querySelector('.bpx-player-dm-setting-left-opacity .bui-progress-val')?.textContent;
    if(text&&/\d/.test(text))return clamp(parseFloat(text)/100,0,1);
    return dmLayer?finite(dmLayer.style.opacity||getComputedStyle(dmLayer).opacity,1):1;
  }
  function state(){
    const title=(document.querySelector('h1.video-title, .video-title h1, h1')?.textContent||document.title).trim().replace(/_哔哩哔哩_bilibili$/,'').slice(0,160);
    const url=new URL(location.href);
    const mediaKey=JSON.stringify([url.pathname,url.searchParams.get('p')||'1',url.searchParams.get('bvid'),url.searchParams.get('oid'),url.searchParams.get('cid'),Number(window.cid)||0,title]).slice(0,640);
    return {available:true,holdSupported:true,title,mediaKey,currentTime:finite(native?p.getCurrentTime():video.currentTime),duration:finite(native?p.getDuration():video.duration),volume:clamp(finite(native?p.getVolume():video.volume),0,1),muted:!!(native?p.getMuted():video.muted),paused:!!(native?p.isPaused():video.paused),rate:finite(native?p.getPlaybackRate():video.playbackRate,1),danmakuSupported:canDm||!!dmInput,danmakuEnabled:canDm?!!dm.isOpen():!!dmInput?.checked,opacity:opacity()};
  }
  async function startSpeedHold(){
    const previous=window[holdSlot];
    if(previous?.id===command.holdId){previous.renew();return;}
    if(previous)await previous.end();
    const before=state();
    if(!command.mediaKey||command.mediaKey!==before.mediaKey)throw Error('视频已切换，已取消长按快进');
    const arrow=type=>new KeyboardEvent(type,{key:'ArrowRight',code:'ArrowRight',keyCode:39,which:39,bubbles:true,cancelable:true});
    let nativeShortcut=false,fallbackApplied=false,armed,expiry,ending;
    const owner={id:command.holdId,end,renew};
    function renew(){
      if(ending)return;
      clearTimeout(expiry);
      // A lost browser connection or dial release must never leave a video boosted.
      expiry=setTimeout(release,6000);
    }
    function release(){void end().catch(()=>{});}
    function end(){
      if(!ending)ending=(async()=>{
        clearTimeout(expiry);
        window.removeEventListener('pagehide',release);
        try{
          if(nativeShortcut){
            // Releasing inside Bilibili's short-press window would seek forward five seconds.
            await armed;
            root.dispatchEvent(arrow('keyup'));
          }else if(fallbackApplied){
            const samePlayer=native&&window.player===p&&(!p.mediaElement||p.mediaElement()===video);
            const current=samePlayer?p.getPlaybackRate():video.playbackRate;
            if(current===3){
              if(samePlayer)p.setPlaybackRate(before.rate);else video.playbackRate=before.rate;
            }
          }
        }finally{if(window[holdSlot]===owner)delete window[holdSlot];}
      })();
      return ending;
    }
    window[holdSlot]=owner;
    window.addEventListener('pagehide',release,{once:true});
    renew();
    try{
      // The Bilibili handler consumes this event and owns the configured speed,
      // its native on-screen hint, and restoration of the previous rate.
      nativeShortcut=root!==document&&!root.dispatchEvent(arrow('keydown'));
      if(nativeShortcut){
        armed=new Promise(resolve=>setTimeout(resolve,350));
        await armed;
      }else{
        if(before.paused)await (native?p.play():video.play());
        if(window[holdSlot]!==owner||ending)return;
        fallbackApplied=true;
        if(native)p.setPlaybackRate(3);else video.playbackRate=3;
      }
    }catch(error){await end();throw error;}
  }
  try {
    const s=state();const delta=Number(command.delta);
    const absoluteSeek=command.op==='seek'&&command.position!==undefined;
    const absoluteRate=command.op==='rateStep'&&command.rate!==undefined;
    if(!absoluteSeek&&!absoluteRate&&['seek','volume','opacity','rateStep'].includes(command.op)&&!Number.isFinite(delta))throw Error('无效的调节幅度');
    switch(command.op){
      case 'speedHold':await startSpeedHold();break;
      case 'seek':{
        if(s.duration<=0)throw Error('直播或尚未加载的视频不支持进度调节');
        if(command.mediaKey&&command.mediaKey!==s.mediaKey)throw Error('视频已切换，已取消本次跳转');
        if(absoluteSeek&&!Number.isFinite(command.position))throw Error('无效的目标时间');
        const target=absoluteSeek?command.position:s.currentTime+clamp(delta,-1200,1200);
        const next=clamp(target,0,Math.max(0,s.duration-.1));
        if(Math.abs(next-s.currentTime)>=.001){
          if(native)await p.seek(next);else video.currentTime=next;
        }
        break;
      }
      case 'volume':{
        const next=clamp(Math.round((s.volume+clamp(delta,-1,1))*100)/100,0,1);
        if(native){p.setVolume(next);p.setMuted(next===0)}else{video.volume=next;video.muted=next===0}break;
      }
      case 'toggleMute':if(native)p.setMuted(!s.muted);else video.muted=!s.muted;break;
      case 'togglePause':{
        if(s.paused){await (native?p.play():video.play())}else if(native)p.pause();else video.pause();break;
      }
      case 'opacity':{
        if(!s.danmakuSupported)throw Error('当前播放器没有可控制的弹幕');
        const next=clamp(Math.round((s.opacity+clamp(delta,-1,1))*100)/100,.1,1);
        if(typeof p?.setDanmakuSetting==='function')p.setDanmakuSetting({opacity:next});
        else if(dmLayer)dmLayer.style.opacity=String(next);
        else throw Error('当前播放器不支持弹幕不透明度调节');
        break;
      }
      case 'toggleDanmaku':{
        if(canDm){if(s.danmakuEnabled)dm.close();else dm.open()}
        else if(dmInput)dmInput.click();else throw Error('当前播放器没有可控制的弹幕');break;
      }
      case 'rateStep':case 'resetRate':case 'toggleFast':{
        const rates=command.rateSteps;
        let next=1;
        if(command.op==='toggleFast')next=s.rate===2?1:2;
        if(command.op==='rateStep' && command.mediaKey && command.mediaKey!==s.mediaKey)throw Error('视频已切换，已取消本次倍速调整');
        if(command.op==='rateStep' && command.rate!==undefined){
          if(!rates?.includes(command.rate))throw Error('不支持的播放倍速');
          next=command.rate;
        }else if(command.op==='rateStep'){
          const dir=Math.sign(delta),count=Math.min(8,Math.abs(Math.trunc(delta)));next=s.rate;
          for(let i=0;i<count;i++)next=dir>0?(rates.find(r=>r>next+.001)??3):([...rates].reverse().find(r=>r<next-.001)??.5);
        }
        if(Math.abs(next-s.rate)>=.001){if(native)p.setPlaybackRate(next);else video.playbackRate=next;}break;
      }
    }
    if(command.op!=='state'&&command.op!=='speedHold')await new Promise(resolve=>setTimeout(resolve,80));
    return {ok:true,player:state()};
  } catch(error){
    const message=command.op==='togglePause'?'网页暂未允许播放，请先在网页中手动播放一次':String(error.message||'播放器操作失败');
    let current;try{current=state()}catch{current={available:false,error:'播放器正在加载，请稍后重试'}}
    return {ok:false,error:message,player:current};
  }
}
