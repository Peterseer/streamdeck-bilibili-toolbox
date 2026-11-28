/* Local property inspector. No CDN dependencies and no browser cookies. */
let ws, piUUID, info, replyTimer, localSettings = {}, dirty = false, ready = false;
const $ = id => document.getElementById(id);
const names = {home:'打开 B 站',dynamic:'打开动态',live:'直播个人中心',profile:'个人主页 · 头像',followers:'当前粉丝数量',favorites:'我的收藏',history:'观看历史',creator:'创作中心',navigator:'B 站导航旋钮','media-seek':'视频 · 进度','media-volume':'视频 · 音量','media-danmaku':'视频 · 弹幕','media-speed':'视频 · 倍速'};
let mediaMode=false;
const defaultColors={gainColor:'#63d8a1',lossColor:'#ff6b7a'};
function syncFollowerOptions(){
  $('number-format').value=localSettings.compact?'compact':'exact';
  for(const [id,key] of [['gain-color','gainColor'],['loss-color','lossColor']])$(id).value=/^#[0-9a-f]{6}$/i.test(localSettings[key]||'')?localSettings[key]:defaultColors[key];
}
function syncMediaOptions(){ $('idle-animation').checked=localSettings.idleAnimation!==false; }
function status(text, error = false) { const target=$(mediaMode?'media-status':'status');target.textContent = text; target.className = error ? 'status error' : 'status'; }
function send(event, payload) {
  if (ws?.readyState !== WebSocket.OPEN) { status('未连接到 Stream Deck，请重新选中此动作。',true); return false; }
  // UI -> Stream Deck commands use the registered property inspector UUID.
  // The host translates that UUID to the action context before forwarding to
  // the plugin. Using actionInfo.context here is rejected by the real host.
  ws.send(JSON.stringify({ event, context: piUUID, action: info.action, payload })); return true;
}
function command(payload) {
  if (!send('sendToPlugin', payload)) return false;
  clearTimeout(replyTimer);
  replyTimer = setTimeout(() => {
    status('插件未响应。请重新选中此动作后重试；如果仍无响应，请重启 Stream Deck。',true);
    controls(true);
  },8000);
  return true;
}
function controls(enabled) {
  $('bind').disabled = !enabled; $('refresh').disabled = !enabled || !ready;
}
controls(false);
window.connectElgatoStreamDeckSocket = function(port, uuid, registerEvent, applicationInfo, actionInfo) {
  piUUID = uuid; info = JSON.parse(actionInfo); localSettings = info.payload.settings || {};
  const id = info.action.split('.').pop();
  mediaMode=id.startsWith('media-');$('media-settings').hidden=!mediaMode;$('account-settings').hidden=mediaMode;
  $('action-name').textContent = names[id] || '账号与显示设置';
  $('follower-options').hidden = id !== 'followers';
  syncFollowerOptions();
  syncMediaOptions();
  const explanations = {
    followers:'短按按键、按下旋钮或轻触屏幕：刷新。长按：打开粉丝页。旋钮左转显示完整数字，右转显示万 / 亿。请求至少间隔 10 秒，失败后会延迟重试。',
    profile:'绑定 UID 后，此按键默认显示账号头像；按下打开对应个人主页。头像通常每 6 小时检查一次，立即刷新也会检查。未绑定时打开 space.bilibili.com。',
    live:'打开你提供的直播个人中心。网页使用默认浏览器中已登录的账号；UID 绑定不会切换浏览器账号。',
    favorites:'绑定 UID 后打开该账号的收藏页。未绑定时按键提示绑定。',
    navigator:'旋转选择首页、动态、直播、主页、收藏、历史或创作中心；按下旋钮或轻触屏幕打开。选择会自动保存。',
    'media-seek':'点播时粉色进度条预览目标时间。普通旋转每格 5 秒，停转约 0.35 秒后跳转。按住旋转每格 30 秒，松开时跳转。观看直播时显示直播状态。按下或轻触可播放或暂停。',
    'media-volume':'每格调节播放器音量 5%；按住再转动，每格 1%。按下或轻触：静音 / 恢复。只影响目标视频的音量。',
    'media-danmaku':'每格调节弹幕不透明度 5%；按住再转动，每格 1%，范围 10%–100%。按下或轻触：弹幕开关。',
    'media-speed':'点播时按住旋钮，像长按键盘 → 一样临时快进，松开恢复原倍率。短按恢复 1 倍，轻触切换 1 或 2 倍。转动预览倍率，停转约 0.35 秒后生效。按住转动则松开后生效。直播时转动切换网页模式、全屏模式和普通窗口，按下还原，轻触切到下一模式。'
  };
  if (explanations[id]) $('instructions').textContent = explanations[id];
  ws = new WebSocket(`ws://127.0.0.1:${port}`);
  ws.onopen = () => { ws.send(JSON.stringify({ event:registerEvent, uuid:piUUID })); command({type:'getStatus'}); controls(true); };
  ws.onclose = () => { clearTimeout(replyTimer); controls(false); status('与 Stream Deck 的连接已断开，请重新选中动作。',true); };
  ws.onerror = () => status('无法连接 Stream Deck。',true);
  ws.onmessage = event => {
    let msg; try { msg = JSON.parse(event.data); } catch { return; }
    if (msg.event === 'didReceiveSettings') { localSettings = msg.payload.settings || {}; syncFollowerOptions(); syncMediaOptions(); }
    if (msg.event !== 'sendToPropertyInspector') return;
    const s = msg.payload;
    if (s.type === 'status' || s.type === 'error') clearTimeout(replyTimer);
    if (s.type === 'error') { status(s.message,true); controls(true); return; }
    if (s.type !== 'status') return;
    if(mediaMode){
      const b=s.bridge||{};status(b.connected?'浏览器扩展已连接':b.error||'等待浏览器扩展连接',!!b.error);
      $('media-target').textContent=b.player?.available?`正在控制：${b.player.title}`:b.player?.error||(b.connected?'等待视频或直播间。打开播放页面后即可控制。':'首次使用请生成配对码，在浏览器扩展中填写。');
      $('pair-box').hidden=!b.pairing;$('pair-code').textContent=b.pairing?.code||'';return;
    }
    ready = Boolean(s.settings.uid); controls(true); $('unbind').disabled = !ready;
    if (!dirty) { $('uid').value = s.settings.uid; $('interval').value = String(s.settings.interval); }
    $('account-name').textContent = s.name || (ready ? 'UID 已保存' : '尚未绑定账号');
    $('account-detail').textContent = ready ? `UID ${s.settings.uid}${s.followers !== null ? ` · ${Number(s.followers).toLocaleString('zh-CN')} 粉丝` : ''}` : '绑定后自动显示头像与粉丝数';
    $('account-dot').classList.toggle('bound',ready && !!s.name);
    $('avatar').src = s.avatar || '../imgs/dials/profile.png';
    const errors = [s.statsError,s.profileError].filter(Boolean);
    status(!ready ? '填写 UID 并保存，即可启用头像和粉丝数量。' : s.loading ? '正在读取 B 站公开资料…' : errors.length ? [...new Set(errors)].join('；') : '已绑定。所有 B 站动作共用此账号。', errors.length > 0 && !s.loading);
    $('updated').textContent = s.statsAt ? `粉丝数更新于 ${new Date(s.statsAt).toLocaleString('zh-CN')}${s.statsError ? '（当前显示上次数值）' : ''}` : '';
    if (errors.length && s.retryAt) $('updated').textContent += ` · 最早 ${new Date(s.retryAt).toLocaleTimeString('zh-CN')} 可重试`;
  };
};
$('uid').addEventListener('input',() => { dirty = true; $('uid').removeAttribute('aria-invalid'); });
$('interval').addEventListener('change',() => { dirty = true; });
$('account-form').addEventListener('submit',event => {
  event.preventDefault(); const uid = $('uid').value.trim();
  if (!/^[1-9]\d{0,19}$/.test(uid)) { $('uid').setAttribute('aria-invalid','true'); status('请输入有效的数字 UID。',true); return; }
  if (command({type:'bind',uid,interval:Number($('interval').value)})) { dirty = false; status('正在保存账号…'); }
});
$('refresh').addEventListener('click',() => { command({type:'refresh'}); });
$('unbind').addEventListener('click',() => { dirty = false; command({type:'unbind'}); });
$('number-format').addEventListener('change',() => { localSettings = {...localSettings, compact:$('number-format').value === 'compact'}; send('setSettings',localSettings); });
for(const [id,key] of [['gain-color','gainColor'],['loss-color','lossColor']])$(id).addEventListener('change',()=>{
  if(!/^#[0-9a-f]{6}$/i.test($(id).value))return;
  localSettings={...localSettings,[key]:$(id).value};send('setSettings',localSettings);
});
$('reset-colors').addEventListener('click',()=>{localSettings={...localSettings,...defaultColors};syncFollowerOptions();send('setSettings',localSettings);});
$('pair-browser').addEventListener('click',()=>{command({type:'pairBrowser'});});
$('idle-animation').addEventListener('change',()=>{localSettings={...localSettings,idleAnimation:$('idle-animation').checked};send('setSettings',localSettings);});
