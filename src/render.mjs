import { formatCount, followerColors } from './config.mjs';
export const escapeXml = text => String(text).replace(/[<>&"']/g, c => ({ '<':'&lt;', '>':'&gt;', '&':'&amp;', '"':'&quot;', "'":'&apos;' }[c]));
export const svgData = svg => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
export function followerFooter(state, options = {}) {
  const neutral = '#a6aeba';
  if (!state.uid) return {text:'在设置中填写', color:neutral};
  if (state.statsError) return {text:state.statsAt?'待更新 · 上次数值':'暂时不可用', color:'#ffce80'};
  if (state.followers === null) return {text:state.loading?'正在更新':'等待更新', color:neutral};
  const delta = state.followerDelta;
  if (!Number.isSafeInteger(delta) || delta === 0) return {text:'', color:neutral};
  const colors = followerColors(options);
  return {text:`${delta > 0 ? '+' : '-'}${formatCount(Math.abs(delta))}`, color:delta > 0 ? colors.gainColor : colors.lossColor, change:true};
}
export function followerSvg(state, compact = false, options = {}) {
  const value = state.uid ? formatCount(state.followers, compact) : '绑定 UID';
  const footer = followerFooter(state, options);
  const size = value.length > 10 ? 20 : value.length > 8 ? 25 : value.length > 6 ? 29 : 34;
  const footerSize = footer.change ? Math.min(19, 190 / footer.text.length) : 13;
  const footerSvg = footer.text ? `<text x="72" y="119" font-size="${footerSize}" font-weight="${footer.change?600:400}" fill="${footer.color}">${escapeXml(footer.text)}</text>` : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144"><rect width="144" height="144" rx="22" fill="#14171e"/><rect x="55" y="18" width="34" height="4" rx="2" fill="#fb7299"/><g fill="#f7f8fa" font-family="Microsoft YaHei UI,Microsoft YaHei,Arial,sans-serif" text-anchor="middle"><text x="72" y="48" font-size="17">粉丝数量</text><text x="72" y="88" font-size="${size}" font-weight="700">${escapeXml(value)}</text>${footerSvg}</g></svg>`;
}
