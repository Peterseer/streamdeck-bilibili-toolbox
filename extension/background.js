import { playerOperation } from './player.js';
import { mediaKind, chooseTarget } from './target.js';
import { liveOperation } from './live-player.js';
import { liveViews } from './live-view.js';
import { PLAYBACK_RATES } from './rates.js';
const ENDPOINT='ws://127.0.0.1:29177/bilibili';
const views=liveViews(inspect);
let speedOwner;
let socket,token='',lockedId=null,paused=false,connected=false,status='正在连接 Stream Deck…',tabs=[],activeId=null,pollTimer,reconnectTimer,retry=0,polling=false,lastList=0,pendingPair='',chain=Promise.resolve();
const timeout=(promise,ms=4000)=>new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('页面未响应，请刷新视频页面')),ms);promise.then(value=>{clearTimeout(timer);resolve(value)},error=>{clearTimeout(timer);reject(error)})});
function send(message){if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(message));}
async function inspect(tab,command={op:'state'}){
  try{
    const pageCommand=command.op==='rateStep'?{...command,rateSteps:PLAYBACK_RATES}:command;
    const result=await timeout(chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:tab.kind==='live'?liveOperation:playerOperation,args:[pageCommand]}));
    const value=result[0]?.result;
    if(!value||typeof value!=='object')throw Error('播放器未返回状态');
    if(value.player)tab.player={...value.player,tabId:tab.id};
    return value;
  }catch(error){tab.player={available:false,error:String(error.message||'无法访问视频页面'),tabId:tab.id};return {ok:false,error:tab.player.error,player:tab.player};}
}
async function refreshTabs(probe=false){
  const [found,active]=await Promise.all([chrome.tabs.query({url:['https://www.bilibili.com/*','https://live.bilibili.com/*']}),chrome.tabs.query({active:true,lastFocusedWindow:true})]);
  activeId=active[0]?.id??null;
  tabs=found.filter(t=>mediaKind(t.url)).map(t=>({id:t.id,kind:mediaKind(t.url),title:t.title||'B 站播放器',lastAccessed:t.lastAccessed||0,player:tabs.find(x=>x.id===t.id&&x.kind===mediaKind(t.url))?.player}));
  lastList=Date.now();
  if(probe)await Promise.all(tabs.map(t=>inspect(t)));
}
function target(){return chooseTarget(tabs,activeId,lockedId);}
function absent(){return {available:false,error:lockedId!==null?'锁定的标签页已关闭或没有播放器，请在扩展中重新选择':'打开 B 站视频或直播间'};}
async function releaseSpeed(owner){
  if(speedOwner===owner)speedOwner=undefined;
  return inspect({id:owner.tabId,kind:'video'},{...owner.command,phase:'end'});
}
async function controlSpeedHold(tab,command,ws){
  const owner=speedOwner;
  const matches=owner?.socket===ws&&owner.command.holdId===command.holdId&&owner.tabId===command.tabId;
  if(command.phase==='end'){
    if(!matches)return {ok:true};
    const result=await releaseSpeed(owner);
    return tab?.id===owner.tabId&&tab.kind==='video'&&result.ok?inspect(tab):{ok:true};
  }
  if(command.phase==='renew'&&!matches)return {ok:true};
  if(tab?.kind!=='video'||tab.id!==command.tabId){
    if(matches)await releaseSpeed(owner);
    return {ok:false,error:'控制视频已切换，长按快进已结束'};
  }
  if(command.phase==='renew')return inspect(tab,command);
  if(command.phase!=='start')return {ok:false,error:'无效的长按操作'};
  if(owner&&!matches)await releaseSpeed(owner);
  if(socket!==ws||!connected)return {ok:false,error:'旋钮已断开连接'};
  const next=speedOwner={tabId:tab.id,command,socket:ws};
  const result=await inspect(tab,command);
  if(!result.ok&&speedOwner===next)await releaseSpeed(next);
  return result;
}
async function poll(){
  if(!connected||polling)return;polling=true;
  try{
    if(Date.now()-lastList>5000)await refreshTabs();
    else {const active=await chrome.tabs.query({active:true,lastFocusedWindow:true});activeId=active[0]?.id??null;}
    const tab=target(),owner=speedOwner;const result=tab?await inspect(tab):null;
    if(tab)views.observe(tab,result?.player);
    if(owner&&owner===speedOwner&&(tab?.id!==owner.tabId||result?.player?.mediaKey!==owner.command.mediaKey))await releaseSpeed(owner);
    send({type:'state',player:result?.player?{...result.player,tabId:tab.id}:absent()});
  }catch{send({type:'state',player:{available:false,error:'暂时无法读取浏览器标签页'}})}finally{polling=false;}
}
async function execute(message,currentSocket){
  const allowed=['seek','volume','opacity','rateStep','togglePause','toggleMute','toggleDanmaku','resetRate','toggleFast','viewStep','resetView','speedHold'];
  if(typeof message.id!=='string'||!allowed.includes(message.command?.op))return;
  try{
    await refreshTabs();const tab=target();
    if(currentSocket!==socket||!connected)return;
    const command=message.command;
    let result;
    if(command.op==='speedHold')result=await controlSpeedHold(tab,command,currentSocket);
    else if(!tab)result={ok:false,error:absent().error,player:absent()};
    else if(Number.isInteger(command.tabId)&&command.tabId!==tab.id){
      const current=await inspect(tab);
      result={ok:false,error:'控制标签页已切换，操作已取消',player:current.player};
    }else result=['viewStep','resetView'].includes(command.op)?await views.change(tab,command):await inspect(tab,command);
    if(currentSocket===socket)send({type:'result',id:message.id,...result,...(result.player?{player:{...result.player,tabId:tab?.id??null}}:{})});
  }catch(error){if(currentSocket===socket)send({type:'result',id:message.id,ok:false,error:String(error.message)});}
}
async function connect(){
  if(paused||socket?.readyState===WebSocket.OPEN||socket?.readyState===WebSocket.CONNECTING)return;
  clearTimeout(reconnectTimer);status='正在连接 Stream Deck…';
  const ws=new WebSocket(ENDPOINT);socket=ws;
  ws.onopen=()=>{retry=0;if(pendingPair)send({type:'pair',code:pendingPair});else if(token)send({type:'auth',token});else status='请填写旋钮设置页中的 6 位配对码';};
  ws.onmessage=async event=>{
    if(socket!==ws)return;let m;try{m=JSON.parse(event.data)}catch{return}
    if(m.type==='paired'&&/^[0-9a-f]{64}$/.test(m.token||'')){token=m.token;pendingPair='';await chrome.storage.local.set({token});}
    if(m.type==='ready'){
      connected=true;status='已连接 Stream Deck';clearInterval(pollTimer);
      await refreshTabs(true);await poll();pollTimer=setInterval(()=>{void poll()},1000);
    }
    if(m.type==='authRequired'){connected=false;status='请在 Stream Deck 旋钮设置中生成配对码';}
    if(m.type==='pairError'){pendingPair='';status=m.message;}
    if(m.type==='command')chain=chain.then(()=>execute(m,ws)).catch(()=>{});
  };
  ws.onerror=()=>{status='未连接：请启动 Stream Deck 并安装新版 B 站工具箱';};
  ws.onclose=async event=>{
    if(socket!==ws)return;socket=null;connected=false;clearInterval(pollTimer);
    if(speedOwner?.socket===ws)void releaseSpeed(speedOwner);
    if(event.code===4002){paused=true;status='另一浏览器已接管；点击重新连接可切回';await chrome.storage.session.set({paused:true});return;}
    status=paused?'连接已暂停':'等待 Stream Deck，稍后自动重连';
    if(!paused)reconnectTimer=setTimeout(()=>{void connect()},Math.min(20000,1000*2**Math.min(retry++,5)));
  };
}
function view(){const t=target();return {connected,status,lockedId,tabs:tabs.map(t=>({id:t.id,title:t.player?.title||t.title})),player:t?.player||null,targetId:t?.id??null};}
const boot=(async()=>{
  const [local,session]=await Promise.all([chrome.storage.local.get('token'),chrome.storage.session.get(['lockedId','paused'])]);
  token=/^[0-9a-f]{64}$/.test(local.token||'')?local.token:'';lockedId=Number.isInteger(session.lockedId)?session.lockedId:null;paused=session.paused===true;
  await chrome.alarms.create('bili-deck-reconnect',{periodInMinutes:.5});
  await views.check();
  if(paused)status='连接已暂停';else await connect();
})();
chrome.alarms.onAlarm.addListener(alarm=>{if(alarm.name==='bili-deck-reconnect')void boot.then(connect)});
chrome.tabs.onActivated.addListener(()=>{lastList=0;void views.check();void boot.then(poll)});
chrome.tabs.onRemoved.addListener(id=>{tabs=tabs.filter(t=>t.id!==id);void views.check();void boot.then(poll)});
chrome.tabs.onUpdated.addListener((id,change)=>{if(change.url||change.status==='complete'){lastList=0;void views.check();if(tabs.some(t=>t.id===id))void boot.then(poll);}});
chrome.windows.onBoundsChanged.addListener(()=>{void views.check()});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||sender.url?.split(/[?#]/)[0]!==chrome.runtime.getURL('popup.html'))return false;
  void boot.then(async()=>{
    if(message.type==='getView')return view();
    if(message.type==='refreshTabs'){await refreshTabs(true);await poll();return view();}
    if(message.type==='pair'){
      if(!/^\d{6}$/.test(message.code||''))throw Error('请输入 6 位数字配对码');
      pendingPair=message.code;paused=false;await chrome.storage.session.set({paused:false});
      if(socket?.readyState===WebSocket.OPEN)send({type:'pair',code:pendingPair});else await connect();return view();
    }
    if(message.type==='connect'){paused=false;await chrome.storage.session.set({paused:false});if(socket?.readyState===WebSocket.OPEN){if(token)send({type:'auth',token});}else await connect();return view();}
    if(message.type==='selectTab'){
      if(message.id!==null&&!tabs.some(t=>t.id===message.id))throw Error('这个视频标签页已经关闭');
      lockedId=message.id;await chrome.storage.session.set({lockedId});await poll();return view();
    }
    if(message.type==='test'){
      if(!['togglePause','seek','toggleMute'].includes(message.command?.op))throw Error('无效的测试操作');
      await refreshTabs();const tab=target();if(!tab)throw Error(absent().error);
      const result=await inspect(tab,message.command);if(!result.ok)throw Error(result.error);await poll();return view();
    }
    throw Error('未知请求');
  }).then(reply,error=>reply({error:String(error.message||error)}));
  return true;
});
