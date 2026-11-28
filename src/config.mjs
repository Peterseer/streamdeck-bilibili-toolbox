export const UUID = 'com.peter.bilibili';
export const ACTIONS = [
  { id: 'home', label: '打开 B 站', title: '哔哩哔哩', icon: 'home', url: 'https://www.bilibili.com/' },
  { id: 'dynamic', label: '打开动态', title: '动态', icon: 'dynamic', url: 'https://t.bilibili.com/' },
  { id: 'live', label: '直播个人中心', title: '我的直播', icon: 'live', url: 'https://link.bilibili.com/#/my-room/start-live' },
  { id: 'profile', label: '个人主页 · 头像', title: '个人主页', icon: 'profile' },
  { id: 'followers', label: '当前粉丝数量', title: '粉丝数量', icon: 'profile' },
  { id: 'favorites', label: '我的收藏', title: '收藏', icon: 'favorites' },
  { id: 'history', label: '观看历史', title: '历史', icon: 'history', url: 'https://www.bilibili.com/account/history' },
  { id: 'creator', label: '创作中心', title: '创作中心', icon: 'creator', url: 'https://member.bilibili.com/platform/home' },
  { id: 'navigator', label: 'B 站导航旋钮', title: 'B 站导航', icon: 'logo' },
  { id: 'media-seek', label: '视频 · 进度', title: '视频进度', icon: 'play' },
  { id: 'media-volume', label: '视频 · 音量', title: '视频音量', icon: 'volume' },
  { id: 'media-danmaku', label: '视频 · 弹幕', title: '弹幕', icon: 'danmaku' },
  { id: 'media-speed', label: '视频 · 倍速', title: '播放速度', icon: 'play' }
];
export const NAVIGATION = ['home', 'dynamic', 'live', 'profile', 'favorites', 'history', 'creator'];
export const DEFAULT_FOLLOWER_COLORS = { gainColor:'#63d8a1', lossColor:'#ff6b7a' };
export function followerColors(options = {}) {
  const valid = color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color);
  return {
    gainColor:valid(options.gainColor)?options.gainColor:DEFAULT_FOLLOWER_COLORS.gainColor,
    lossColor:valid(options.lossColor)?options.lossColor:DEFAULT_FOLLOWER_COLORS.lossColor
  };
}
export function normalizeUid(value) {
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return '';
  const uid = String(value ?? '').trim();
  return /^[1-9]\d{0,19}$/.test(uid) ? uid : '';
}
export function normalizeSettings(input = {}) {
  const settings={ uid: normalizeUid(input.uid), interval: [60, 180, 300, 600].includes(Number(input.interval)) ? Number(input.interval) : 300 };
  if(/^[0-9a-f]{64}$/.test(input.mediaToken||''))settings.mediaToken=input.mediaToken;
  return settings;
}
export function urlFor(id, uid) {
  const clean = normalizeUid(uid);
  if (id === 'profile') return clean ? `https://space.bilibili.com/${clean}` : 'https://space.bilibili.com/';
  if (id === 'followers') return clean ? `https://space.bilibili.com/${clean}/fans/fans` : null;
  if (id === 'favorites') return clean ? `https://space.bilibili.com/${clean}/favlist` : null;
  return ACTIONS.find(a => a.id === id)?.url ?? null;
}
export function formatCount(count, compact = false) {
  if (!Number.isSafeInteger(count) || count < 0) return '—';
  if (!compact || count < 10000) return count.toLocaleString('en-US');
  const unit = count >= 100000000 ? 100000000 : 10000;
  return `${(count / unit).toFixed(2).replace(/\.?0+$/, '')}${unit === 10000 ? '万' : '亿'}`;
}
