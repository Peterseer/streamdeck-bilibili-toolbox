import streamDeck, { SingletonAction } from '@elgato/streamdeck';
import { ACTIONS, NAVIGATION, UUID, normalizeSettings, normalizeUid, urlFor, formatCount } from './config.mjs';
import { AccountStore } from './bilibili.mjs';
import { followerSvg, svgData } from './render.mjs';
import { randomBytes } from 'node:crypto';
import { MediaBridge } from './bridge.mjs';
import { MEDIA_IDS, isMedia, dialCommand, pushCommand, mediaFeedback, mediaIsIdle, IDLE_FRAME_MS, BRIDGE_PORT } from './media.mjs';
import { STRIP_FRAME_MS } from './idle-strip.mjs';
import { PlaybackGesture } from './playback-gesture.mjs';
import { SpeedHold } from './speed-hold.mjs';

const account = new AccountStore();
let settings = normalizeSettings();
const instances = new Map();
const presses = new Map();
const choices = new Map();
const heldRotations = new Set();
const mediaDisplays = new Map();
let idleTimer, idleInterval = 0, idleStartedAt = 0;
let previewTimer, lastPreviewDisplay = -Infinity;
const bridge = new MediaBridge({port:process.env.BILI_DECK_TEST_PORT!==undefined?Number(process.env.BILI_DECK_TEST_PORT):BRIDGE_PORT,onChange:()=>{void renderMedia().then(notify).catch(e=>streamDeck.logger.error(e.message));}});
let settingsLoaded = false;
const safely = fn => (...args) => Promise.resolve().then(() => fn(...args)).catch(e => streamDeck.logger.error(e.message));
const kind = action => action.manifestId.slice(UUID.length + 1);
function selection(action) {
  return kind(action) === 'navigator' ? NAVIGATION[choices.get(action.id) ?? 0] : kind(action);
}
function notify() {
  return streamDeck.ui.sendToPropertyInspector({ type: 'status', settings:{uid:settings.uid,interval:settings.interval}, ...account.state, retryAt: account.nextAllowed, bridge:bridge.snapshot });
}
function findIdleStrips(dials) {
  const rows = new Map();
  for (const dial of dials) {
    const { row, column } = dial.action.coordinates ?? {};
    if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || column < 0) continue;
    const rowId = `${dial.action.device.id}:${row}`;
    if (!rows.has(rowId)) rows.set(rowId, new Map());
    const slots = rows.get(rowId);
    // During a layout change two live contexts may briefly claim the same slot.
    slots.set(column, slots.has(column) ? null : dial);
  }

  const merged = new Map();
  for (const slots of rows.values()) {
    for (const [firstColumn, first] of slots) {
      if (!first || kind(first.action) !== MEDIA_IDS[0]) continue;
      const strip = MEDIA_IDS.map((_, i) => slots.get(firstColumn + i));
      if (!strip.every((dial, i) => dial && kind(dial.action) === MEDIA_IDS[i])) continue;
      const animate = strip.every(dial => dial.settings.idleAnimation !== false);
      strip.forEach(({ action }, column) => merged.set(action.id, { column, animate }));
    }
  }
  return merged;
}

function setIdleInterval(interval) {
  if (idleInterval === interval) return;
  clearInterval(idleTimer);
  idleInterval = interval;
  idleStartedAt = performance.now();
  if (interval) idleTimer = setInterval(safely(renderMedia), interval).unref();
}

async function renderMedia() {
  const snapshot = bridge.snapshot;
  const dials = [...instances.values()].filter(({ action }) => action.isDial() && isMedia(kind(action)));
  const idle = mediaIsIdle(snapshot);
  const strips = idle ? findIdleStrips(dials) : new Map();
  let interval = 0;
  if (idle) {
    if ([...strips.values()].some(strip => strip.animate)) interval = STRIP_FRAME_MS;
    else if (dials.some(({ action, settings }) => !strips.has(action.id) && settings.idleAnimation !== false)) interval = IDLE_FRAME_MS;
  }
  setIdleInterval(interval);
  // Read the clock once so all physical columns use the very same animation frame.
  const elapsed = performance.now() - idleStartedAt;
  await Promise.allSettled(dials.map(({ action, settings, gesture, speedHold }) => {
    const strip = strips.get(action.id);
    gesture?.sync(snapshot.connected ? snapshot.player : null);
    speedHold?.sync(snapshot.connected ? snapshot.player : null);
    const feedback = mediaFeedback(kind(action), snapshot, {
      preview: gesture?.preview,
      holdLabel:speedHold?.label,
      stripColumn: strip?.column,
      idleAnimation: strip?.animate ?? (settings.idleAnimation !== false),
      idleFrame: Math.floor(elapsed / (strip ? STRIP_FRAME_MS : IDLE_FRAME_MS))
    });
    return setMediaFeedback(action, feedback);
  }));
}
function redrawPreview() {
  if (previewTimer) return;
  // Account for every detent, but send at most ten preview frames per second.
  const delay = Math.max(0, 100 - (performance.now() - lastPreviewDisplay));
  previewTimer = setTimeout(safely(async () => {
    previewTimer = undefined;
    lastPreviewDisplay = performance.now();
    await renderMedia();
  }), delay);
}
async function setMediaFeedback(action, feedback) {
  const previous=mediaDisplays.get(action.id)||{};
  const patch=Object.fromEntries(Object.entries(feedback).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(previous[key])));
  if (!Object.keys(patch).length) return;
  mediaDisplays.set(action.id,feedback);
  try { await action.setFeedback(patch); }
  catch(error) { if(mediaDisplays.get(action.id)===feedback)mediaDisplays.delete(action.id);throw error; }
}
async function render(action) {
  const id = selection(action), item = ACTIONS.find(a => a.id === id);
  if (!item) return;
  const localSettings = instances.get(action.id)?.settings || {};
  if(isMedia(id)&&action.isDial()){await renderMedia();return;}
  const compact = localSettings.compact === true;
  if (action.isKey()) {
    await action.setTitle('');
    if (id === 'followers') await action.setImage(svgData(followerSvg(account.state, compact, localSettings)));
    else if (id === 'profile' && account.state.avatar) await action.setImage(account.state.avatar);
    else await action.setImage(`imgs/keys/${id}.png`);
  } else if (action.isDial()) {
    const isNav = kind(action) === 'navigator';
    const value = id === 'followers' ? (settings.uid ? formatCount(account.state.followers, compact) : '请绑定 UID') : id === 'profile' ? (account.state.name || '个人主页') : item.title;
    const hint = id === 'followers' ? (account.state.statsError ? '待更新 · 按下重试' : '按下刷新 · 长按查看粉丝') : isNav ? '旋转切换 · 按下打开' : '按下或轻触打开';
    await action.setFeedback({ title: isNav ? `B 站导航  ${(choices.get(action.id) ?? 0) + 1}/7` : item.label, icon: id === 'profile' && account.state.avatar ? account.state.avatar : `imgs/dials/${item.icon}.png`, value, hint });
  }
}
async function renderAll() {
  const others = [...instances.values()].filter(({ action }) => !isMedia(kind(action)));
  await Promise.allSettled([renderMedia(), ...others.map(({ action }) => render(action))]);
}
async function refresh(force = false) {
  if (!settingsLoaded) return;
  const work = account.refresh({ force, interval: settings.interval });
  await renderAll(); await notify();
  await work;
  await renderAll(); await notify();
}
async function applySettings(input) {
  settings = normalizeSettings(input); settingsLoaded = true;
  if(!settings.mediaToken){settings.mediaToken=randomBytes(32).toString('hex');await streamDeck.settings.setGlobalSettings(settings);}
  bridge.configure(settings.mediaToken);
  await bridge.start();
  account.bind(settings.uid);
  await renderAll(); await notify();
  if (settings.uid) await refresh(false);
}
async function activate(action, long = false) {
  const id = selection(action);
  if(isMedia(id)){await bridge.command(pushCommand(id,false,bridge.player));return;}
  if (id === 'followers' && !long) {
    if (!settings.uid && action.isKey()) await action.showAlert();
    await refresh(true); return;
  }
  if (id === 'favorites' && !settings.uid) { if (action.isKey()) await action.showAlert(); return; }
  const url = urlFor(id, settings.uid);
  if (url) await streamDeck.system.openUrl(url);
}
class BiliAction extends SingletonAction {
  constructor(id) { super(); this.manifestId = `${UUID}.${id}`; }
  async onWillAppear(ev) {
    const { action } = ev;
    instances.get(action.id)?.gesture?.cancel();
    instances.get(action.id)?.speedHold?.up();
    presses.delete(action.id);
    heldRotations.delete(action.id);
    const instance = { action, settings: ev.payload.settings };
    if (['media-seek','media-speed'].includes(kind(action)) && action.isDial()) {
      const controls = {
        control:kind(action),
        getPlayer: () => bridge.snapshot.connected ? bridge.player : null,
        send: command => bridge.command(command).catch(error => streamDeck.logger.error(error.message)),
        redraw: redrawPreview
      };
      instance.gesture = new PlaybackGesture(controls);
      if (kind(action)==='media-speed') instance.speedHold=new SpeedHold({...controls,clearPreview:()=>instance.gesture.cancel()});
    }
    instances.set(action.id, instance);
    mediaDisplays.delete(ev.action.id);
    const index = Number(ev.payload.settings.navIndex);
    if (Number.isInteger(index) && index >= 0 && index < NAVIGATION.length) choices.set(ev.action.id, index);
    await render(ev.action);
    if (['followers', 'profile', 'navigator'].includes(kind(ev.action))) await refresh(false);
  }
  async onWillDisappear(ev) {
    instances.get(ev.action.id)?.gesture?.cancel();
    instances.get(ev.action.id)?.speedHold?.up();
    instances.delete(ev.action.id); presses.delete(ev.action.id); choices.delete(ev.action.id); heldRotations.delete(ev.action.id);
    mediaDisplays.delete(ev.action.id);
    if (isMedia(kind(ev.action))) await renderMedia();
  }
  async onDidReceiveSettings(ev) {
    const visible = instances.get(ev.action.id);
    if (!visible) return;
    visible.settings = ev.payload.settings;
    await render(visible.action);
  }
  onKeyDown(ev) { presses.set(ev.action.id, Date.now()); }
  async onKeyUp(ev) { const started = presses.get(ev.action.id); presses.delete(ev.action.id); await activate(ev.action, started !== undefined && Date.now() - started >= 650); }
  onDialDown(ev) {
    presses.set(ev.action.id, Date.now());
    instances.get(ev.action.id)?.gesture?.hold();
    instances.get(ev.action.id)?.speedHold?.down();
  }
  async onDialUp(ev) {
    const id = ev.action.id;
    const started = presses.get(id);
    presses.delete(id);
    const rotated = heldRotations.delete(id);
    const {gesture,speedHold}=instances.get(id)||{};
    if(speedHold && started===undefined && !rotated)return;
    const usedHold=speedHold?.up();
    if (kind(ev.action)==='media-speed' && !rotated) gesture?.cancel();
    else await gesture?.commit();
    if (!rotated && !usedHold) await activate(ev.action, started !== undefined && Date.now() - started >= 650);
  }
  async onTouchTap(ev) {
    const id=kind(ev.action);
    if (isMedia(id)) {
      if (id==='media-speed') {
        const instance=instances.get(ev.action.id);
        instance?.gesture?.cancel();
        if (instance?.speedHold?.press) {instance.speedHold.turn();heldRotations.add(ev.action.id);}
      }
      await bridge.command(pushCommand(id,true,bridge.player));return;
    }
    await activate(ev.action,ev.payload.hold===true);
  }
  async onDialRotate(ev) {
    const id = kind(ev.action);
    if (isMedia(id)) {
      const { ticks, pressed } = ev.payload;
      let initialValue;
      if (pressed && Number.isSafeInteger(ticks) && ticks) {
        heldRotations.add(ev.action.id);
        const hold=instances.get(ev.action.id)?.speedHold;
        initialValue=hold?.turn();
        if(hold?.press?.invalid)return;
      }
      const command = dialCommand(id, ticks, pressed, bridge.player);
      if (!command) return;
      if (command.op==='seek' || command.op==='rateStep') instances.get(ev.action.id)?.gesture?.rotate(command.delta,pressed,initialValue);
      else await bridge.command(command);
      return;
    }
    if (kind(ev.action) === 'navigator') {
      const index = ((choices.get(ev.action.id) ?? 0) + ev.payload.ticks % NAVIGATION.length + NAVIGATION.length) % NAVIGATION.length;
      choices.set(ev.action.id, index);
      const item = instances.get(ev.action.id); item.settings = { ...item.settings, navIndex: index };
      await ev.action.setSettings(item.settings);
    } else if (kind(ev.action) === 'followers') {
      const item = instances.get(ev.action.id);
      item.settings = { ...item.settings, compact: ev.payload.ticks > 0 };
      await ev.action.setSettings(item.settings);
    }
    await render(ev.action);
  }
  async onPropertyInspectorDidAppear() { await notify(); }
  async onSendToPlugin(ev) {
    if(ev.payload.type==='pairBrowser'){
      try{bridge.beginPairing();await notify()}catch(error){await streamDeck.ui.sendToPropertyInspector({type:'error',message:error.message})}return;
    }
    if (ev.payload.type === 'getStatus') await notify();
    if (ev.payload.type === 'refresh') await refresh(true);
    if (ev.payload.type === 'bind') {
      const uid = normalizeUid(ev.payload.uid);
      if (!uid) { await streamDeck.ui.sendToPropertyInspector({ type: 'error', message: '请输入有效的数字 UID' }); return; }
      const next = normalizeSettings({ ...settings, uid, interval: ev.payload.interval });
      await streamDeck.settings.setGlobalSettings(next); await applySettings(next);
    }
    if (ev.payload.type === 'unbind') {
      const next = { ...settings, uid: '' };
      await streamDeck.settings.setGlobalSettings(next); await applySettings(next);
    }
  }
}
// Contain rejected event handlers so a transient API/display failure cannot
// bring down all of the shortcuts.
for (const method of Object.getOwnPropertyNames(BiliAction.prototype)) {
  if (method.startsWith('on')) BiliAction.prototype[method] = safely(BiliAction.prototype[method]);
}
for (const a of ACTIONS) streamDeck.actions.registerAction(new BiliAction(a.id));
streamDeck.devices.onDeviceDidDisconnect(({device})=>{
  for(const {action,speedHold,gesture} of instances.values()){
    if(!speedHold || action.device.id!==device.id)continue;
    speedHold.up();
    gesture.cancel();
    presses.delete(action.id);
    heldRotations.delete(action.id);
  }
});
streamDeck.settings.onDidReceiveGlobalSettings(safely(ev => applySettings(ev.settings)));
await streamDeck.connect();
await applySettings(await streamDeck.settings.getGlobalSettings());
setInterval(safely(async () => {
  if ([...instances.values()].some(({action}) => ['followers','profile','navigator'].includes(kind(action)))) await refresh(false);
}), 15000).unref();
