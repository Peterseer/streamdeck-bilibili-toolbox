import test from 'node:test';
import assert from 'node:assert/strict';
import { SpeedHold, SPEED_HOLD_MS } from '../src/speed-hold.mjs';

function setup(t,initial={}) {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  let player={available:true,kind:'video',tabId:7,mediaKey:'A',rate:1.5,holdSupported:true,...initial};
  let clears=0;
  const commands=[];
  const hold=new SpeedHold({
    getPlayer:()=>player,
    send:command=>{commands.push(command);return {ok:true};},
    clearPreview:()=>{clears++;},
    redraw:()=>{}
  });
  return {hold,commands,clears:()=>clears,tick:ms=>t.mock.timers.tick(ms),
    change:next=>{player=next&&{...player,...next};hold.sync(player);}};
}

test('short press and early held turns never send a right-arrow stroke', t=>{
  const {hold,commands,tick,clears}=setup(t);
  hold.down();tick(SPEED_HOLD_MS-1);assert.equal(hold.up(),false);
  hold.down();tick(20);hold.turn();tick(8000);assert.equal(hold.label,undefined);
  hold.up();assert.deepEqual(commands,[]);assert.equal(clears(),0);
});

test('one long press starts and ends once; keepalives carry the original gesture and video',t=>{
  const {hold,commands,tick,clears}=setup(t);
  hold.down();tick(100);hold.down();tick(SPEED_HOLD_MS-100);
  assert.equal(hold.label,'长按快进');assert.equal(clears(),1);
  tick(1600);tick(1600);assert.equal(hold.up(),true);
  hold.up();tick(8000);
  assert.deepEqual(commands.map(c=>c.phase),['start','renew','renew','end']);
  for(const c of commands){
    assert.equal(c.op,'speedHold');assert.equal(c.holdId,commands[0].holdId);
    assert.equal(c.tabId,7);assert.equal(c.mediaKey,'A');
  }
});

test('turning after the boost returns to the rate from just before the boost', t=>{
  const {hold,commands,tick,change}=setup(t);
  hold.down();change({rate:1.75});tick(SPEED_HOLD_MS);
  change({rate:3});assert.equal(hold.turn(),1.75);assert.equal(hold.label,undefined);
  hold.turn();tick(8000);assert.equal(hold.up(),true);
  assert.deepEqual(commands.map(c=>c.phase),['start','end']);
});

test('a target change or disconnect stops the original hold and consumes the release',t=>{
  const {hold,commands,tick,change}=setup(t);
  hold.down();tick(SPEED_HOLD_MS);change({tabId:8,mediaKey:'B'});
  assert.equal(hold.turn(),undefined);assert.equal(hold.up(),true);
  assert.deepEqual(commands.map(c=>[c.phase,c.tabId,c.mediaKey]),[['start',7,'A'],['end',7,'A']]);
  hold.down();change(null);tick(8000);assert.equal(hold.up(),true);
  assert.equal(commands.length,2);
});

test('live pushes keep their view action; older video extensions can still use short presses',t=>{
  const {hold,commands,tick,change}=setup(t,{kind:'live',holdSupported:false});
  hold.down();tick(4000);assert.equal(hold.up(),false);
  change({kind:'video'});hold.down();tick(4000);
  assert.equal(hold.label,'请重载扩展');assert.equal(hold.up(),true);
  hold.down();assert.equal(hold.up(),false);assert.deepEqual(commands,[]);
});
