import { randomUUID } from 'node:crypto';

export const SPEED_HOLD_MS = 300;
const RENEW_MS = 1600;

// Distinguish a click, a held turn, and a stationary long press on one dial.
// Releases always address the video on which the hold began.
export class SpeedHold {
  constructor({getPlayer,send,redraw,clearPreview}) {
    this.getPlayer=getPlayer;
    this.send=send;
    this.redraw=redraw;
    this.clearPreview=clearPreview;
  }

  down() {
    if(this.press)return;
    const player=this.getPlayer();
    const press=this.press={player};
    if (!player?.available || player.kind==='live') return;
    press.timer=setTimeout(()=>{
      const current=this.getPlayer();
      this.sync(current);
      if (press!==this.press || press.invalid || press.turned) return;
      this.clearPreview();
      press.player=current;
      press.long=true;
      if (current.holdSupported) {
        press.id=randomUUID();
        Promise.resolve(this.transmit(press,'start')).then(result=>{
          if(result?.ok===false && this.press===press && press.id){
            press.invalid=true;
            this.stop(press);
            this.redraw();
          }
        });
        press.renew=setInterval(()=>this.transmit(press,'renew'),RENEW_MS);
      }
      this.redraw();
    },SPEED_HOLD_MS);
  }

  transmit(press,phase) {
    return this.send({op:'speedHold',phase,holdId:press.id,tabId:press.player.tabId,mediaKey:press.player.mediaKey});
  }

  stop(press) {
    clearTimeout(press.timer);
    clearInterval(press.renew);
    if (press.id) {
      this.transmit(press,'end');
      press.id=undefined;
    }
  }

  sync(player) {
    const press=this.press;
    if (!press || press.invalid) return;
    const original=press.player;
    if (original?.available && player?.available && original.tabId===player.tabId &&
        original.kind===player.kind && original.mediaKey===player.mediaKey) return;
    press.invalid=true;
    this.stop(press);
  }

  turn() {
    const press=this.press;
    if (!press) return;
    this.sync(this.getPlayer());
    press.turned=true;
    this.stop(press);
    // A late turn can arrive while Bilibili is still restoring its saved rate.
    return press.long && !press.invalid ? press.player.rate : undefined;
  }

  get label() {
    const press=this.press;
    if (!press?.long || press.turned || press.invalid) return;
    return press.player.holdSupported?'长按快进':'请重载扩展';
  }

  up() {
    const press=this.press;
    if (!press) return false;
    this.sync(this.getPlayer());
    this.press=undefined;
    this.stop(press);
    if (press.long) this.redraw();
    return !!(press.long || press.invalid);
  }
}
