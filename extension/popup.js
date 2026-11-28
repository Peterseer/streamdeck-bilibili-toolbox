const $=id=>document.getElementById(id);let signature='';
function time(n){n=Math.floor(n||0);return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;}
function render(v){
  if(!v){$('error').textContent='扩展后台未响应，请重新打开扩展。';return;}
  if(v.error){$('error').textContent=v.error;return;}
  $('status').textContent=v.status;$('dot').classList.toggle('online',v.connected);$('pairing').hidden=v.connected;
  const next=JSON.stringify([v.tabs,v.lockedId]);
  if(next!==signature){
    signature=next;$('target').replaceChildren(new Option('自动选择','auto'));
    for(const tab of v.tabs)$('target').add(new Option(tab.title,String(tab.id)));
    if(v.lockedId!==null&&!v.tabs.some(t=>t.id===v.lockedId))$('target').add(new Option('锁定的标签页已关闭',String(v.lockedId)));
    $('target').value=v.lockedId===null?'auto':String(v.lockedId);
  }
  const s=v.player;$('title').textContent=s?.title||'尚未发现视频或直播间';
  const live=s?.kind==='live';
  const mode={normal:'普通窗口',web:'网页模式',fullscreen:'全屏模式'}[s?.viewMode];
  $('detail').textContent=s?.available?(live?`${s.paused?'直播已暂停':'直播中'} · ${mode} · ${Math.round(s.volume*100)}%${s.muted?' 静音':''}`:`${time(s.currentTime)} / ${time(s.duration)} · ${Math.round(s.volume*100)}%${s.muted?' 静音':''} · ${s.rate}×`):s?.error||'先在 B 站网页中开始播放一次';
  $('play').disabled=!s?.available;
  for(const id of ['back','forward']) { $(id).disabled=!s?.available||live; $(id).hidden=live; }
}
async function request(message){try{const result=await chrome.runtime.sendMessage(message);render(result);return result}catch(error){$('error').textContent=error.message}}
$('pair-form').addEventListener('submit',e=>{e.preventDefault();$('error').textContent='';void request({type:'pair',code:$('code').value.trim()})});
$('target').addEventListener('change',()=>{void request({type:'selectTab',id:$('target').value==='auto'?null:Number($('target').value)})});
$('refresh').addEventListener('click',()=>{void request({type:'refreshTabs'})});
$('connect').addEventListener('click',()=>{void request({type:'connect'})});
for(const [id,command] of [['back',{op:'seek',delta:-5}],['play',{op:'togglePause'}],['forward',{op:'seek',delta:5}]])$(id).addEventListener('click',()=>{ $('error').textContent='';void request({type:'test',command}) });
void request({type:'refreshTabs'});setInterval(()=>{void request({type:'getView'})},1000);
