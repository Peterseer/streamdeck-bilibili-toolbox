import { mediaKind } from './target.js';

const modes = ['normal','web','fullscreen'];

// A dial event arrives over a socket without a browser user gesture. Chrome's
// window API can enter fullscreen while the room displays just its player.
// Remember the prior window state so a tab switch or F11 also releases it.
export function liveViews(inspect) {
  let owner;
  let operations = chrome.storage.session.get('liveFullscreen').then(data => { owner=data.liveFullscreen; });
  function queue(fn) {
    const result=operations.then(fn);
    operations=result.catch(()=>{});
    return result;
  }
  async function release() {
    if (!owner) return;
    const saved=owner;
    const tab=await chrome.tabs.get(saved.tabId).catch(()=>null);
    if (tab && mediaKind(tab.url)==='live') await inspect({...tab,kind:'live'},{op:'clearExpanded'});
    const win=await chrome.windows.get(saved.windowId).catch(()=>null);
    if (win?.state==='fullscreen' && saved.before!=='fullscreen') await chrome.windows.update(saved.windowId,{state:saved.before});
    await chrome.storage.session.remove('liveFullscreen');
    owner=undefined;
  }
  async function reconcile() {
    if (!owner) return;
    const tab=await chrome.tabs.get(owner.tabId).catch(()=>null);
    const win=await chrome.windows.get(owner.windowId).catch(()=>null);
    if (tab?.active && tab.windowId===owner.windowId && win?.state==='fullscreen' && mediaKind(tab.url)==='live') {
      const {player}=await inspect({...tab,kind:'live'});
      if (player?.expandedPlayer && player.mediaKey===owner.mediaKey) return;
    }
    await release();
  }
  return {
    check: () => queue(reconcile),
    observe(tab,player) {
      if (owner?.tabId===tab.id && !player?.expandedPlayer) void queue(reconcile);
    },
    change(tab,command) { return queue(async () => {
      const current=await inspect(tab);
      const s=current.player;
      if (!s?.available || s.kind!=='live' || (command.mediaKey && command.mediaKey!==s.mediaKey)) return {...current,ok:false,error:'直播间已切换或结束'};
      const steps=command.op==='resetView'?0:command.delta;
      if (!Number.isSafeInteger(steps)) return {...current,ok:false,error:'无效的观看模式'};
      const mode=command.op==='resetView'?'normal':modes[(modes.indexOf(s.viewMode)+steps%3+3)%3];
      if (owner && (owner.tabId!==tab.id || mode!=='fullscreen')) await release();
      if (mode===s.viewMode) return current;
      if (mode!=='fullscreen') return inspect(tab,{op:'setLiveView',mode,mediaKey:s.mediaKey});
      const selected=await chrome.tabs.get(tab.id);
      if (!selected.active) return {...current,ok:false,error:'请先切到这个直播标签页'};
      const win=await chrome.windows.get(selected.windowId);
      if (!['normal','maximized','fullscreen'].includes(win.state)) return {...current,ok:false,error:'请先显示直播窗口'};
      owner={tabId:tab.id,windowId:win.id,before:win.state,mediaKey:s.mediaKey};
      try {
        await chrome.storage.session.set({liveFullscreen:owner});
        const result=await inspect(tab,{op:'setLiveView',mode,mediaKey:s.mediaKey});
        if (!result.ok || result.player?.viewMode!==mode) throw Error(result.error||'直播画面未能展开');
        if (!(await chrome.tabs.get(tab.id)).active) throw Error('直播标签页已切换');
        if (win.state!=='fullscreen') await chrome.windows.update(win.id,{state:'fullscreen'});
        return result;
      } catch (error) {
        await release();
        const recovered=s.viewMode==='web'
          ? await inspect(tab,{op:'setLiveView',mode:'web',mediaKey:s.mediaKey})
          : await inspect(tab);
        return {...recovered,ok:false,error:String(error.message || '无法切换全屏')};
      }
    }); }
  };
}
