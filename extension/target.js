export function mediaKind(url) {
  try {
    const {origin, pathname} = new URL(url);
    if (origin === 'https://live.bilibili.com' && /^\/(?:blanc\/)?[1-9]\d*\/?$/.test(pathname)) return 'live';
    if (origin === 'https://www.bilibili.com' && /^\/(video\/|bangumi\/play\/|medialist\/play\/|list\/|cheese\/play\/)/.test(pathname)) return 'video';
  } catch {}
  return null;
}
export const isVideoUrl = url => mediaKind(url) === 'video';
export function chooseTarget(tabs,activeId,lockedId){
  if(lockedId!==null&&lockedId!==undefined)return tabs.find(t=>t.id===lockedId)||null;
  return tabs.find(t=>t.id===activeId)||tabs.filter(t=>t.player?.available&&!t.player.paused).sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0]||[...tabs].sort((a,b)=>(b.lastAccessed||0)-(a.lastAccessed||0))[0]||null;
}
