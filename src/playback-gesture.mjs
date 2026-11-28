import { stepRate, ticksToRate } from '../extension/rates.js';
export const SETTLE_MS = 350;

const seek = {
  current: p => Math.min(Math.max(0,p.duration-.1),p.currentTime),
  adjust(draft,seconds,p) {
    // The legacy extension accepts relative seeks of up to 20 minutes.
    const end=Math.max(0,p.duration-.1);
    const lower=p.mediaKey?0:Math.max(0,draft.start-1200);
    const upper=p.mediaKey?end:Math.min(end,draft.start+1200);
    return Math.max(lower,Math.min(upper,draft.position+seconds));
  },
  command: (position,p) => ({op:'seek',position,delta:position-p.currentTime})
};
const speed = {
  current: p => p.rate,
  adjust: (draft,ticks) => stepRate(draft.position,ticks),
  command: (rate,p) => ({op:'rateStep',rate,delta:ticksToRate(p.rate,rate)})
};

function sameVideo(source, player) {
  if (!player?.available || player.kind === 'live' || source.tabId !== player.tabId) return false;
  if (source.mediaKey || player.mediaKey) return source.mediaKey === player.mediaKey;
  return source.title === player.title && Math.abs(source.duration - player.duration) < 1;
}

// Each visible progress or speed dial previews independently. Only commit()
// talks to the player, and playback reports cannot move a pending preview.
export class PlaybackGesture {
  constructor({ getPlayer, send, redraw, control = 'media-seek' }) {
    this.control = control === 'media-speed' ? speed : seek;
    this.getPlayer = getPlayer;
    this.send = send;
    this.redraw = redraw;
  }

  get preview() {
    return this.draft?.position ?? this.inFlight?.position;
  }

  cancel() {
    clearTimeout(this.timer);
    this.draft = undefined;
    this.inFlight = undefined;
  }

  sync(player) {
    const gesture = this.draft ?? this.inFlight;
    if (gesture && (!sameVideo(gesture.source, player) || (this.control === seek && player.duration <= 0))) this.cancel();
  }

  hold() {
    clearTimeout(this.timer);
    if (this.draft) this.draft.ready = false;
  }

  rotate(change, pressed, initialValue) {
    const player = this.getPlayer();
    this.sync(player);
    if (!player?.available || player.kind === 'live' || (this.control === seek && player.duration <= 0) || !Number.isFinite(change) || !change) return;

    this.hold();
    if (!this.draft) {
      const start = initialValue ?? this.inFlight?.position ?? this.control.current(player);
      this.draft = { source: player, start, position: start, ready: false, afterBoost: initialValue !== undefined };
    }
    const draft = this.draft;
    draft.position = this.control.adjust(draft,change,player);
    if (!pressed) this.timer = setTimeout(() => this.commit(), SETTLE_MS);
    this.redraw();
  }

  async commit() {
    clearTimeout(this.timer);
    const player = this.getPlayer();
    this.sync(player);
    const draft = this.draft;
    if (!draft) return;
    // A late held turn may choose the exact temporary speed while release is in flight.
    if (Math.abs(draft.position - draft.start) < 0.001 || (!draft.afterBoost && Math.abs(draft.position-this.control.current(player)) < 0.001)) {
      this.draft = undefined;
      this.redraw();
      return;
    }
    if (this.inFlight) {
      // Keep the latest value while a previous change is being acknowledged.
      draft.ready = true;
      return;
    }
    this.draft = undefined;
    this.inFlight = draft;
    try {
      await this.send({
        ...this.control.command(draft.position,player),
        tabId: player.tabId, mediaKey: player.mediaKey
      });
    } finally {
      // A page/target change may already have discarded this gesture.
      if (this.inFlight === draft) {
        this.inFlight = undefined;
        this.redraw();
        if (this.draft?.ready) await this.commit();
      }
    }
  }
}
