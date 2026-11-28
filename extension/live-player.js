// Chrome serializes this function into the page. It operates on one room, including
// the same-origin /blanc/<room> player embedded in some Bilibili event pages.
export async function liveOperation(command = {op:'state'}) {
  const failure = message => ({ok:false, error:message, player:{available:false, error:message}});
  if (location.origin !== 'https://live.bilibili.com') return failure('当前页面不是 B 站直播间');
  let room = window, frame;
  if (!room.livePlayer?.getPlayerInfo) {
    for (const candidate of document.querySelectorAll('#player-ctnr iframe, iframe[src*="/blanc/"]')) {
      try {
        const child = candidate.contentWindow;
        if (child.location.origin === location.origin && child.livePlayer?.getPlayerInfo && candidate.getClientRects().length) {
          room = child; frame = candidate; break;
        }
      } catch { /* Cross-origin widgets are outside the room player. */ }
    }
  }
  const doc = room.document, api = room.livePlayer;
  const root = doc.querySelector('#live-player-ctnr, .live-player-ctnr, .live-player-mounter');
  const marker = 'data-bili-deck-view';
  const expanded = el => !!el?.hasAttribute(marker) && el.matches(':popover-open');
  function collapse(el) {
    if (expanded(el)) el.hidePopover();
  }
  function expand(el) {
    if (!el || expanded(el)) return;
    if (el.hasAttribute('popover') || !el.showPopover) throw Error('当前直播布局无法展开');
    const sheet = el.ownerDocument.createElement('style');
    sheet.textContent = '['+marker+']:popover-open{position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;box-sizing:border-box!important;margin:0!important;padding:0!important;border:0!important;background:#000!important;overflow:hidden!important}';
    el.ownerDocument.head.append(sheet);
    el.setAttribute(marker,''); el.setAttribute('popover','manual');
    const onEscape = event => {
      if (event.key !== 'Escape') return;
      if (doc.body.classList.contains('player-full-win')) api.setFullscreenStatus(0);
      collapse(root); collapse(frame);
    };
    function cleanup() {
      el.ownerDocument.removeEventListener('keydown',onEscape,true);
      el.removeAttribute(marker); el.removeAttribute('popover'); sheet.remove();
    }
    try { el.showPopover(); } catch (error) { cleanup(); throw error; }
    function afterToggle(event) {
      if (event.newState !== 'closed') return;
      el.removeEventListener('toggle',afterToggle);
      cleanup();
    }
    el.addEventListener('toggle',afterToggle);
    el.ownerDocument.addEventListener('keydown',onEscape,true);
  }
  const nativeFull = () => {
    const el = doc.fullscreenElement;
    return !!(el && (el.contains(root) || root?.contains(el)));
  };
  const expandedPlayer = () => expanded(root) && (!frame || expanded(frame));
  const pageMode = () => nativeFull() || expandedPlayer() ? 'fullscreen' :
    doc.body.classList.contains('player-full-win') ? 'web' : 'normal';
  const mediaKey = 'live:' + room.location.pathname.split('/').filter(Boolean).at(-1);
  function state() {
    const info = api?.getPlayerInfo?.();
    if (!root || !info || Number(info.liveStatus) === 0) return {available:false,error:'直播未开播或播放器正在加载'};
    const volume = info.volume, dm = info.danmaku;
    return {available:true,kind:'live',mediaKey,
      title:(doc.querySelector('.live-title-cntr .live-title, .room-title, h1')?.textContent || doc.title || 'B 站直播').replace(/\s*[-_]\s*哔哩哔哩直播.*$/,'').trim().slice(0,160),
      paused:!info.playingStatus, currentTime:0, duration:0, rate:1,
      volume:Math.max(0,Math.min(100,Number(volume?.value)||0))/100,muted:!!volume?.disabled,
      danmakuSupported:!!dm && typeof api.updateDMSetting === 'function',danmakuEnabled:!!dm?.display,
      opacity:Math.max(0,Math.min(100,dm?.opacity ?? 100))/100,viewMode:pageMode(),expandedPlayer:expandedPlayer()};
  }
  try {
    if (command.op === 'clearExpanded') {
      // Also cleans up after navigation or an offline room losing its player.
      for (const current of new Set([document,doc])) {
        for (const el of current.querySelectorAll('['+marker+']')) collapse(el);
      }
      return {ok:true,player:state()};
    }
    const s = state();
    if (command.op === 'state') return {ok:true,player:s};
    if (!s.available) return failure(s.error);
    if (command.mediaKey && command.mediaKey !== mediaKey) throw Error('直播间已切换');
    switch (command.op) {
      case 'togglePause':
        if (s.paused) await api.play(); else await api.pause();
        break;
      case 'volume': {
        if (!Number.isFinite(command.delta)) throw Error('无效的音量');
        const value = Math.max(0,Math.min(100,Math.round((s.volume+command.delta)*100)));
        api.volume(value); api.mute(value === 0); break;
      }
      case 'toggleMute': api.mute(!s.muted); break;
      case 'opacity':
      case 'toggleDanmaku':
        if (!s.danmakuSupported) throw Error('当前直播播放器未提供弹幕调节');
        if (command.op === 'toggleDanmaku') api.updateDMSetting({display:!s.danmakuEnabled});
        else {
          if (!Number.isFinite(command.delta)) throw Error('无效的不透明度');
          api.updateDMSetting({opacity:Math.max(10,Math.min(100,Math.round((s.opacity+command.delta)*100)))});
        }
        break;
      case 'setLiveView': {
        const mode=command.mode;
        if (!['normal','web','fullscreen'].includes(mode)) throw Error('无效的观看模式');
        if (nativeFull()) {
          if (mode === 'fullscreen') break;
          await doc.exitFullscreen();
        }
        if (mode !== 'fullscreen') collapse(root);
        if (mode === 'normal') collapse(frame);
        else expand(frame);
        // Bilibili's web mode retains its chat pane. Fullscreen shows only the
        // player; the extension pairs that layout with Chrome's window API.
        if (mode === 'web' && !doc.body.classList.contains('player-full-win')) api.setFullscreenStatus(1);
        if (mode !== 'web' && doc.body.classList.contains('player-full-win')) api.setFullscreenStatus(0);
        if (mode === 'fullscreen') expand(root);
        break;
      }
      default: throw Error('这项操作不适用于实时直播');
    }
    await new Promise(resolve=>setTimeout(resolve,100));
    return {ok:true,player:state()};
  } catch (error) {
    return {ok:false,error:String(error.message || '直播操作失败'),player:state()};
  }
}
