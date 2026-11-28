import test from 'node:test';
import assert from 'node:assert/strict';
import { PlaybackGesture, SETTLE_MS as SEEK_SETTLE_MS } from '../src/playback-gesture.mjs';

function setup(t, overrides = {}, send, control = 'media-seek') {
  t.mock.timers.enable({apis:['setTimeout']});
  const player = {available:true, tabId:7, mediaKey:'video-A', title:'A', currentTime:90, duration:3600, ...overrides};
  const commands = [];
  const dial = new PlaybackGesture({
    control,
    getPlayer: () => player,
    send(command) { commands.push(command); return send?.(command); },
    redraw() {}
  });
  return {dial, player, commands, tick: ms => t.mock.timers.tick(ms)};
}

test('a burst resets the deadline on each tick and keeps the selected time as playback advances', async t => {
  const {dial, player, commands, tick} = setup(t);
  dial.rotate(10, false);
  tick(SEEK_SETTLE_MS - 1);
  player.currentTime = 94;
  dial.sync(player);
  dial.rotate(-5, false);
  tick(SEEK_SETTLE_MS - 1);
  assert.equal(dial.preview, 95);
  assert.deepEqual(commands, []);
  tick(1);
  assert.deepEqual(commands, [{op:'seek', position:95, delta:1, tabId:7, mediaKey:'video-A'}]);
  await Promise.resolve();
  tick(3000);
  assert.equal(commands.length, 1);
  assert.equal(dial.preview, undefined);
});

test('pressing during a fine adjustment switches to release-only scrubbing', async t => {
  const {dial, commands, tick} = setup(t);
  dial.rotate(5, false);
  dial.hold();
  tick(2000);
  dial.rotate(60, true);
  tick(2000);
  dial.rotate(-30, true);
  tick(2000);
  assert.equal(dial.preview, 125);
  assert.deepEqual(commands, []);
  await dial.commit();
  await dial.commit();
  tick(5000);
  assert.deepEqual(commands.map(c => c.position), [125]);
});

test('reversing to the start is a no-op, and reversing at a boundary responds immediately', async t => {
  const {dial, commands, tick} = setup(t);
  dial.rotate(45, false);
  dial.rotate(-45, false);
  tick(SEEK_SETTLE_MS);
  assert.deepEqual(commands, []);
  assert.equal(dial.preview, undefined);
  dial.rotate(-200, true);
  assert.equal(dial.preview, 0);
  dial.rotate(5, true);
  assert.equal(dial.preview, 5);
  dial.rotate(7200, true);
  assert.equal(dial.preview, 3599.9);
  await dial.commit();
  assert.deepEqual(commands.map(c => c.position), [3599.9]);
});

test('legacy extensions receive a single relative seek within their supported range', async t => {
  const {dial, commands} = setup(t, {mediaKey:'', currentTime:1800});
  dial.rotate(-1800, true);
  assert.equal(dial.preview, 600);
  await dial.commit();
  assert.deepEqual(commands.map(c => c.delta), [-1200]);
});

test('changing tab or video, losing the player, and hiding the dial cancel pending work', async t => {
  const {dial, player, commands, tick} = setup(t);
  for (const changed of [{tabId:8}, {mediaKey:'video-B'}, {available:false}, {duration:0}, null]) {
    dial.rotate(5, false);
    dial.sync(changed && {...player, ...changed});
    assert.equal(dial.preview, undefined);
    tick(SEEK_SETTLE_MS);
    await dial.commit();
  }
  dial.rotate(30, true);
  dial.cancel();
  await dial.commit();
  assert.deepEqual(commands, []);
});

test('new rotations while a seek is in flight wait for its result and keep the latest destination', async t => {
  const acks = [];
  const {dial, commands, tick} = setup(t, {}, () => new Promise(resolve => acks.push(resolve)));
  dial.rotate(5, false);
  tick(SEEK_SETTLE_MS);
  dial.rotate(10, false);
  tick(SEEK_SETTLE_MS);
  dial.rotate(5, false);
  assert.equal(dial.preview, 110);
  acks[0]();
  await Promise.resolve();
  assert.deepEqual(commands.map(c => c.position), [95]);
  tick(SEEK_SETTLE_MS);
  assert.deepEqual(commands.map(c => c.position), [95, 110]);
  dial.rotate(-5, false);
  tick(SEEK_SETTLE_MS);
  dial.cancel();
  acks[1]();
  await Promise.resolve();
  assert.equal(dial.preview, undefined);
  assert.equal(commands.length, 2);
});

test('rate preview handles off-preset starts, reversal at limits, held release, cancellation and a switch to live', async t => {
  const {dial,player,commands,tick}=setup(t,{rate:1.1},undefined,'media-speed');
  dial.rotate(1,false);assert.equal(dial.preview,1.25);
  tick(SEEK_SETTLE_MS-1);dial.rotate(2,false);
  assert.equal(dial.preview,1.75);assert.equal(commands.length,0);
  tick(SEEK_SETTLE_MS);
  assert.deepEqual(commands[0],{op:'rateStep',rate:1.75,delta:3,tabId:7,mediaKey:'video-A'});
  await Promise.resolve();player.rate=1.75;
  dial.rotate(20,true);assert.equal(dial.preview,3);
  dial.rotate(-2,true);tick(4000);assert.equal(dial.preview,2);assert.equal(commands.length,1);
  await dial.commit();assert.equal(commands[1].rate,2);
  player.rate=2;dial.rotate(1,false);dial.rotate(-1,false);tick(SEEK_SETTLE_MS);
  assert.equal(commands.length,2);
  dial.rotate(-2,false);player.kind='live';dial.sync(player);tick(SEEK_SETTLE_MS);
  assert.equal(dial.preview,undefined);assert.equal(commands.length,2);
});

test('a held turn may deliberately select the temporary speed as the new permanent rate',async t=>{
  const {dial,commands}=setup(t,{rate:3},undefined,'media-speed');
  dial.rotate(2,true,2);
  assert.equal(dial.preview,3);
  await dial.commit();
  assert.deepEqual(commands,[{op:'rateStep',rate:3,delta:0,tabId:7,mediaKey:'video-A'}]);
});
