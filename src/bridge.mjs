import { WebSocketServer, WebSocket } from 'ws';
import { randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { BRIDGE_PORT, MEDIA_COMMANDS } from './media.mjs';
const same = (a,b) => {
  if(typeof a!=='string'||typeof b!=='string')return false;
  const left=Buffer.from(a),right=Buffer.from(b);
  return left.length===right.length&&timingSafeEqual(left,right);
};
const bounded = (n,min,max,fallback=0) => typeof n==='number' && Number.isFinite(n) ? Math.min(max,Math.max(min,n)) : fallback;
export function cleanPlayer(input) {
  if (!input || input.available!==true) return {available:false,error:typeof input?.error==='string'?input.error.slice(0,160):''};
  const live = input.kind === 'live';
  return {available:true,kind:live?'live':'video',holdSupported:!live&&input.holdSupported===true,viewMode:live&&['web','fullscreen'].includes(input.viewMode)?input.viewMode:'normal',
    title:String(input.title||'B 站视频').slice(0,160),paused:input.paused===true,currentTime:live?0:bounded(input.currentTime,0,1e8),duration:live?0:bounded(input.duration,0,1e8),volume:bounded(input.volume,0,1),muted:input.muted===true,rate:bounded(input.rate,.25,4,1),danmakuSupported:input.danmakuSupported===true,danmakuEnabled:input.danmakuEnabled===true,opacity:bounded(input.opacity,0,1,.8),tabId:Number.isInteger(input.tabId)?input.tabId:null,mediaKey:typeof input.mediaKey==='string' ? input.mediaKey.slice(0,640) : ''};
}
export class MediaBridge {
  constructor({port=BRIDGE_PORT,onChange=()=>{},now=Date.now}={}) {
    this.port=port;this.onChange=onChange;this.now=now;this.pending=new Map();this.token='';this.player=null;this.error='';this.pairing=null;this.failedPairings=0;this.lockUntil=0;
  }
  get snapshot() { return {port:this.port,connected:this.client?.readyState===WebSocket.OPEN,player:this.player,error:this.error,pairing:this.pairing&&this.pairing.expires>this.now()?this.pairing:null}; }
  changed(){this.onChange(this.snapshot);}
  configure(token){this.token=token;}
  async start(){
    if(this.server)return;
    this.server=new WebSocketServer({host:'127.0.0.1',port:this.port,maxPayload:16384,perMessageDeflate:false,verifyClient:({origin,req})=>/^chrome-extension:\/\/[a-p]{32}$/.test(origin||'')&&req.url==='/bilibili'});
    this.server.on('error',e=>{this.error=e.code==='EADDRINUSE'?`本机连接端口 ${this.port} 被占用`:'浏览器连接服务启动失败';this.changed();});
    this.server.on('connection',ws=>this.accept(ws));
    this.watchdog=setInterval(()=>{if(this.client&&this.now()-this.lastSeen>45000)this.client.terminate();if(this.pairing&&this.pairing.expires<=this.now()){this.pairing=null;this.changed();}},10000);
    this.watchdog.unref();
    await new Promise(resolve=>{this.server.once('listening',()=>{this.port=this.server.address().port;resolve()});this.server.once('error',resolve)});
  }
  beginPairing(){
    if(this.lockUntil>this.now())throw Error('配对尝试过多，请一分钟后重试');
    this.pairing={code:String(randomInt(100000,1000000)),expires:this.now()+300000};this.changed();return this.pairing;
  }
  accept(ws){
    const timer=setTimeout(()=>{if(!ws.authenticated)ws.close(4001,'Pairing required')},300000);timer.unref();
    ws.on('error',()=>{});
    this.send(ws,{type:'hello',version:1});
    ws.on('message',bytes=>{
      let m;try{m=JSON.parse(bytes)}catch{ws.close(1003,'Invalid JSON');return}
      if(!m||typeof m!=='object')return;
      if(!ws.authenticated){
        if(m.type==='auth'&&same(m.token,this.token)&&this.token.length===64){this.authenticate(ws);return}
        if(m.type==='pair'){
          if(this.lockUntil<=this.now()&&this.pairing?.expires>this.now()&&same(m.code,this.pairing.code)){
            this.pairing=null;this.failedPairings=0;this.send(ws,{type:'paired',token:this.token});this.authenticate(ws);return;
          }
          if(++this.failedPairings>=5){this.lockUntil=this.now()+60000;this.failedPairings=0;this.pairing=null;this.changed();}
          this.send(ws,{type:'pairError',message:'配对码无效或已过期，请在旋钮设置页重新生成'});return;
        }
        if(m.type==='auth')this.send(ws,{type:'authRequired'});
        return;
      }
      if(ws!==this.client)return;
      this.lastSeen=this.now();
      if(m.type==='ping'){this.send(ws,{type:'pong'});return;}
      if(m.type==='state'){this.player=cleanPlayer(m.player);this.changed();return;}
      if(m.type==='result'&&typeof m.id==='string'){
        const pending=this.pending.get(m.id);if(!pending)return;
        clearTimeout(pending.timer);this.pending.delete(m.id);
        if(m.player)this.player=cleanPlayer(m.player);
        this.error=m.ok===true?'':String(m.error||'视频操作失败').slice(0,160);this.changed();
        pending.resolve({ok:m.ok===true,error:this.error});
      }
    });
    ws.on('close',()=>{clearTimeout(timer);if(ws===this.client){this.client=null;this.player=null;this.finishPending('浏览器连接已断开');this.changed();}});
  }
  authenticate(ws){
    const previous=this.client;
    ws.authenticated=true;this.client=ws;this.lastSeen=this.now();this.error='';this.player=null;
    if(previous&&previous!==ws){this.finishPending('已切换浏览器连接');previous.close(4002,'Another browser connected');}
    this.send(ws,{type:'ready',version:1});this.changed();
  }
  send(ws,m){if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(m));}
  async command(command){
    if(!MEDIA_COMMANDS.has(command?.op))return {ok:false,error:'不支持的操作'};
    if(!this.snapshot.connected){this.error='请先连接浏览器扩展';this.changed();return {ok:false,error:this.error};}
    if(this.pending.size>=40 && !(command.op==='speedHold'&&command.phase==='end'))return {ok:false,error:'操作处理中'};
    const id=randomUUID();
    const result=new Promise(resolve=>{
      const timer=setTimeout(()=>{this.pending.delete(id);this.error='视频页面未响应，请刷新页面后重试';this.changed();resolve({ok:false,error:this.error});},6000);
      this.pending.set(id,{resolve,timer});
    });
    this.send(this.client,{type:'command',id,command});return result;
  }
  finishPending(error){for(const p of this.pending.values()){clearTimeout(p.timer);p.resolve({ok:false,error})}this.pending.clear();}
  async close(){clearInterval(this.watchdog);this.finishPending('连接服务已关闭');for(const c of this.server?.clients||[])c.terminate();if(this.server)await new Promise(resolve=>this.server.close(resolve));this.server=null;}
}
