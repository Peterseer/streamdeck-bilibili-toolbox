import test from 'node:test';
import assert from 'node:assert/strict';
import { BilibiliClient, AccountStore } from '../src/bilibili.mjs';
import { normalizeUid, normalizeSettings, formatCount, urlFor } from '../src/config.mjs';
import { followerFooter } from '../src/render.mjs';

test('UID accepts long numeric strings without losing precision and rejects URLs/code',() => {
  assert.equal(normalizeUid(' 1234567890123456789 '),'1234567890123456789');
  for(const value of ['0','-1','1.2','12e3','https://space.bilibili.com/2','<script>',Number.MAX_SAFE_INTEGER+1]) assert.equal(normalizeUid(value),'');
  assert.equal(normalizeSettings({uid:'2',interval:1}).interval,300);
});
test('requested destinations are preserved and profile uses UID',() => {
  assert.equal(urlFor('home'),'https://www.bilibili.com/');
  assert.equal(urlFor('dynamic'),'https://t.bilibili.com/');
  assert.equal(urlFor('live'),'https://link.bilibili.com/#/my-room/start-live');
  assert.equal(urlFor('profile','2'),'https://space.bilibili.com/2');
  assert.equal(urlFor('profile',''),'https://space.bilibili.com/');
});
test('zero followers is valid; missing data is never shown as zero',() => {
  assert.equal(formatCount(0),'0'); assert.equal(formatCount(null),'—');
  assert.equal(formatCount(123456),'123,456'); assert.equal(formatCount(123456,true),'12.35万');
  assert.equal(formatCount(100000,true),'10万'); assert.equal(formatCount(100000000,true),'1亿');
});
test('API detects HTTP errors, business errors, malformed JSON and missing counts',async () => {
  for(const response of [new Response('{}',{status:412}),new Response('{"code":-404}'),new Response('html'),new Response('{"code":0,"data":{}}')]) {
    await assert.rejects(new BilibiliClient(async()=>response).followers('2'));
  }
  assert.equal(await new BilibiliClient(async()=>Response.json({code:0,data:{follower:0}})).followers('2'),0);
});
test('avatar allows only official image hosts and requires images',async () => {
  const client = new BilibiliClient(async()=>new Response('<html>',{headers:{'content-type':'text/html'}}));
  for(const value of ['https://evil.example/a.png','http://127.0.0.1/a','https://i0.hdslb.com.evil.test/x','https://i0.hdslb.com:8888/x']) assert.throws(()=>client.avatarUrl(value));
  assert.equal(client.avatarUrl('http://i0.hdslb.com/bfs/face/x.jpg'),'https://i0.hdslb.com/bfs/face/x.jpg@144w_144h_1c.png');
  await assert.rejects(client.avatar('https://i0.hdslb.com/a.png'));
});
test('refresh is shared, throttled, and preserves good counts on error',async () => {
  let now = 100000, calls=0, fail=false;
  const store = new AccountStore({followers:async()=>{calls++;if(fail)throw Error('limited');return 123;},profile:async()=>({name:'test',face:'url'}),avatar:async()=> 'avatar'},()=>now);
  store.bind('2');
  await Promise.all([store.refresh(),store.refresh(),store.refresh()]);
  assert.equal(calls,1); assert.equal(store.state.followers,123);
  await store.refresh({force:true}); assert.equal(calls,1);
  now+=10001; fail=true; await store.refresh({force:true});
  assert.equal(store.state.followers,123); assert.equal(store.state.statsError,'limited');
  now+=10001; await store.refresh({force:true}); assert.equal(calls,2);
  now+=30000; fail=false; await store.refresh({force:true}); assert.equal(store.state.statsError,'');
});
test('late response after UID switch cannot overwrite new account',async () => {
  let resolveOld;
  const store = new AccountStore({followers:uid=>uid==='2'?new Promise(r=>{resolveOld=r}):Promise.resolve(456),profile:async uid=>({name:uid,face:uid}),avatar:async url=>url},()=>100000);
  store.bind('2'); const old=store.refresh();
  store.bind('3'); await store.refresh();
  resolveOld(123); await old;
  assert.equal(store.state.uid,'3'); assert.equal(store.state.followers,456); assert.equal(store.state.name,'3');
  store.bind(''); assert.equal(store.state.followers,null); assert.equal(store.state.avatar,'');
});
test('avatar failure does not hide a successful follower count',async () => {
  const store = new AccountStore({followers:async()=>999,profile:async()=>{throw Error('avatar unavailable')}},()=>100000);
  store.bind('2');await store.refresh();assert.equal(store.state.followers,999);assert.equal(store.state.statsError,'');assert.equal(store.state.profileError,'avatar unavailable');
});

test('scheduled follower deltas use the previous successful count and reset on account changes',async () => {
  let now=100000,count=100,fail=false;
  const store=new AccountStore({followers:async()=>{if(fail)throw Error('limited');return count},profile:async()=>({name:'test',face:'url'}),avatar:async()=>'avatar'},()=>now);
  const poll=async()=>{now+=60001;await store.refresh({interval:60})};
  store.bind('2');await poll();
  assert.equal(store.state.followerDelta,null);assert.equal(followerFooter(store.state).text,'');
  count=103;await poll();assert.equal(store.state.followerDelta,3);
  assert.equal(followerFooter(store.state).text,'+3');assert.equal(followerFooter(store.state).color,'#63d8a1');
  assert.equal(followerFooter(store.state,{gainColor:'#00ffaa'}).color,'#00ffaa');
  count=109;await store.refresh({interval:60});assert.equal(store.state.followers,103,'not yet due');
  count=103;await poll();assert.equal(followerFooter(store.state).text,'');
  count=99;await poll();assert.equal(store.state.followerDelta,-4);assert.equal(followerFooter(store.state).text,'-4');
  assert.equal(followerFooter(store.state).color,'#ff6b7a');assert.equal(followerFooter(store.state,{lossColor:'#e00000'}).color,'#e00000');
  fail=true;await poll();assert.equal(store.state.followers,99);assert.equal(store.state.followerDelta,-4);
  assert.equal(followerFooter(store.state).text,'待更新 · 上次数值');
  fail=false;count=100;await poll();assert.equal(store.state.followerDelta,1,'failed request must not replace the baseline');
  count=0;await poll();assert.equal(store.state.followerDelta,-100);assert.equal(followerFooter(store.state).text,'-100');
  store.bind('3');assert.equal(store.state.followerDelta,null);await poll();assert.equal(followerFooter(store.state).text,'');
  store.bind('');assert.equal(store.state.followers,null);assert.equal(store.state.followerDelta,null);
});
