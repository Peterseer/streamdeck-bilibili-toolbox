import { stripTilePath } from './idle-strip.mjs';

export const MEDIA_IDS = ['media-seek', 'media-volume', 'media-danmaku', 'media-speed'];
export const BRIDGE_PORT = 29177;
export const IDLE_FRAME_MS = 500;
export const IDLE_FRAME_COUNT = 16;
export const MEDIA_COMMANDS = new Set(['seek','volume','opacity','rateStep','togglePause','toggleMute','toggleDanmaku','resetRate','toggleFast','viewStep','resetView','speedHold']);
export const isMedia = id => MEDIA_IDS.includes(id);
function liveViewCommand(player, op, delta) {
  return {op, ...(delta === undefined ? {} : {delta}), tabId:player.tabId, mediaKey:player.mediaKey};
}
export function dialCommand(id, ticks, pressed = false, player) {
  if (!Number.isSafeInteger(ticks) || !ticks) return null;
  if (player?.kind === 'live') {
    if (id === 'media-seek') return null;
    if (id === 'media-speed') return liveViewCommand(player, 'viewStep', ticks % 3);
  }
  if (id === 'media-seek') return { op:'seek', delta:ticks * (pressed ? 30 : 5) };
  ticks = Math.max(-40, Math.min(40, ticks));
  if (id === 'media-volume') return { op:'volume', delta:ticks * (pressed ? .01 : .05) };
  if (id === 'media-danmaku') return { op:'opacity', delta:ticks * (pressed ? .01 : .05) };
  if (id === 'media-speed') return { op:'rateStep', delta:ticks };
  return null;
}
export function pushCommand(id, touch = false, player) {
  if (id === 'media-speed' && player?.kind === 'live') return liveViewCommand(player, touch ? 'viewStep' : 'resetView', touch ? 1 : undefined);
  return {op: ({'media-seek':'togglePause','media-volume':'toggleMute','media-danmaku':'toggleDanmaku','media-speed':touch?'toggleFast':'resetRate'})[id]};
}
export function timeLabel(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '--:--';
  const n = Math.floor(seconds), s = String(n % 60).padStart(2,'0'), m = Math.floor(n / 60);
  return m >= 60 ? `${Math.floor(m/60)}:${String(m%60).padStart(2,'0')}:${s}` : `${m}:${s}`;
}
export const mediaIsIdle = bridge => bridge.connected && !bridge.player?.available;
export function idleLogo(frame = 0, animate = true) {
  const index = ((Math.floor(frame) % IDLE_FRAME_COUNT) + IDLE_FRAME_COUNT) % IDLE_FRAME_COUNT;
  return animate ? `imgs/idle/logo-${String(index).padStart(2,'0')}.png` : 'imgs/idle/logo.png';
}
function visibleFeedback(feedback) {
  const result = {idleLogo:{enabled:false}};
  for (const [key,value] of Object.entries(feedback)) {
    result[key] = {enabled:true,...(typeof value === 'object' ? value : {value})};
    // Feedback is merged by the host: restore the normal font after a text state.
    if (key === 'value') result[key].font = {size:24,weight:600,...result[key].font};
  }
  return result;
}
export function mediaFeedback(id, bridge, {idleFrame = 0, idleAnimation = true, stripColumn, preview, holdLabel} = {}) {
  const labels = {'media-seek':'视频进度','media-volume':'视频音量','media-danmaku':'弹幕','media-speed':'播放速度'};
  const icons = {'media-seek':'play','media-volume':'volume','media-danmaku':'danmaku','media-speed':'play'};
  const functions = {'media-volume':'音量调节','media-danmaku':'弹幕调节','media-speed':'播放速度'};
  const hint = functions[id] || '打开 B 站视频页面';
  const base = {title:labels[id],icon:`imgs/dials/${icons[id]}.png`,value:'等待视频',hint,indicator:0};
  if (!bridge.connected) return visibleFeedback({...base,value:{value:bridge.error?'连接异常':'未连接扩展',font:{size:19}},hint:functions[id]||bridge.error||'在设置页生成配对码'});
  const s=bridge.player;
  if (!s?.available) return {
    title:{enabled:false,value:''},icon:{enabled:false},value:{enabled:false,value:''},
    hint:{enabled:false,value:''},indicator:{enabled:false,value:0},
    idleLogo:{enabled:true,value:stripColumn === undefined
      ? idleLogo(idleFrame, idleAnimation)
      : stripTilePath(stripColumn, idleAnimation ? idleFrame : null)}
  };
  base.hint = functions[id] || bridge.error || s.title;
  if (s.kind === 'live' && id === 'media-seek') {
    return visibleFeedback({...base,title:'直播播放',icon:`imgs/dials/${s.paused?'pause':'play'}.png`,
      value:{value:s.paused?'已暂停':'直播中',color:'#ffffff'},hint:s.title,indicator:{enabled:false,value:0}});
  }
  if (s.kind === 'live' && id === 'media-speed') {
    const mode=s.viewMode || 'normal';
    return visibleFeedback({...base,title:'直播观看模式',icon:`imgs/dials/view-${mode}.png`,
      value:({normal:'普通窗口',web:'网页模式',fullscreen:'全屏模式'})[mode],hint:bridge.error||'观看模式',indicator:{enabled:false,value:0}});
  }
  if (id === 'media-seek') {
    const previewing = Number.isFinite(preview);
    const position = previewing ? preview : s.currentTime;
    return visibleFeedback({
      ...base, title:`视频进度 · ${s.paused ? '暂停' : '播放'}`, icon:`imgs/dials/${s.paused ? 'pause' : 'play'}.png`,
      hint: previewing ? `预览 · ${s.title}` : base.hint,
      value: {value:`${timeLabel(position)} / ${timeLabel(s.duration)}`, font:{size:16}, color:previewing ? '#ffadc6' : '#ffffff'},
      indicator: {value:s.duration > 0 ? position / s.duration * 100 : 0, bar_fill_c:previewing ? '#fb7299' : '#00aeec'}
    });
  }
  if(id==='media-volume') return visibleFeedback({...base,title:`${s.kind==='live'?'直播':'视频'}音量${s.muted?' · 静音':''}`,icon:`imgs/dials/${s.muted?'muted':'volume'}.png`,value:s.muted?'静音':`${Math.round(s.volume*100)}%`,indicator:s.muted?0:s.volume*100});
  if(id==='media-danmaku') {
    const enabled = s.danmakuSupported && s.danmakuEnabled;
    return visibleFeedback({...base,title:`弹幕 · ${enabled?'开启':'关闭'}`,icon:`imgs/dials/${enabled?'danmaku':'danmaku-off'}.png`,value:!s.danmakuSupported?'不可用':enabled?`${Math.round(s.opacity*100)}%`:{value:'弹幕已关闭',font:{size:18}},indicator:enabled?s.opacity*100:0});
  }
  const previewing=!holdLabel && Number.isFinite(preview), rate=previewing?preview:s.rate;
  return visibleFeedback({...base,title:holdLabel|| (previewing?'播放速度 · 预览':'播放速度'),icon:`imgs/dials/${rate>1?'fast-forward':rate<1?'slow':'play'}.png`,
    value:{value:`${rate}×`,color:previewing?'#ffadc6':'#ffffff'},indicator:{value:(rate-.5)/2.5*100,bar_fill_c:previewing?'#fb7299':'#00aeec'}});
}
