export const PLAYBACK_RATES = [.5,.75,1,1.25,1.5,1.75,2,2.5,3];

export function stepRate(rate,ticks) {
  if (!ticks) return rate;
  if (ticks > 0) {
    const i=PLAYBACK_RATES.findIndex(value=>value>rate+.001);
    return i<0?PLAYBACK_RATES.at(-1):PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length-1,i+ticks-1)];
  }
  const i=PLAYBACK_RATES.findLastIndex(value=>value<rate-.001);
  return i<0?PLAYBACK_RATES[0]:PLAYBACK_RATES[Math.max(0,i+ticks+1)];
}

// Older extensions only accept a signed number of steps. They still apply the
// entire burst in one player write, even if the starting rate is between presets.
export function ticksToRate(from,to) {
  if (Math.abs(from-to)<.001) return 0;
  const direction=Math.sign(to-from);
  const count=PLAYBACK_RATES.filter(rate=>(rate-from)*direction>.001 && (to-rate)*direction>=0).length;
  return direction*Math.max(1,count);
}
