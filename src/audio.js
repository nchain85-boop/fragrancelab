// Every sound is made here, from noise and tones. Nothing is loaded, and nothing plays until asked.
let ctx, out, room, noiseBuf;
const now = () => ctx.currentTime;
export const on = () => !!ctx && ctx.state === 'running' && out.gain.value > 0;
export async function start() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    out = ctx.createGain(); out.gain.value = 0;
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -10; lim.ratio.value = 8;
    out.connect(lim).connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    // room tone: thin glass partials that give way to a low, uneven stove hum
    const mk = (f, type = 'sine') => { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f; g.gain.value = 0; o.connect(g).connect(out); o.start(); return { o, g }; };
    room = { air: [mk(587.3), mk(882.1), mk(1319.8)], hum: [mk(55), mk(82.6, 'triangle'), mk(110.4)] };
    const n = ctx.createBufferSource(); n.buffer = noiseBuf; n.loop = true; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 160; const g = ctx.createGain(); g.gain.value = 0;
    const lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = .23; lg.gain.value = 40; lfo.connect(lg).connect(lp.frequency); lfo.start();
    n.connect(lp).connect(g).connect(out); n.start(); room.fire = g;
  }
  await ctx.resume(); out.gain.setTargetAtTime(.55, now(), .15);
}
export function stop() { if (ctx) { out.gain.cancelScheduledValues(now()); out.gain.setTargetAtTime(0, now(), .05); setTimeout(() => ctx.suspend(), 300); } }
export const pause = p => { if (ctx) p ? ctx.suspend() : ctx.resume(); };
const live = () => ctx && ctx.state === 'running';
export function tone(m) {
  if (!live()) return; const t = now(), s = (g, v) => g.setTargetAtTime(v, t, 1.2);
  room.air.forEach((x, i) => s(x.g.gain, (.0035 + .010 * m[0]) * (1 - .8 * m[2]) / (1 + i * .8)));
  room.hum.forEach((x, i) => s(x.g.gain, (.006 + .05 * m[2]) / (1 + i * .5))); s(room.fire.gain, .02 + .16 * m[2]);
}
function burst(t, len, type, f, q, peak, attack = .0008) {
  const n = ctx.createBufferSource(); n.buffer = noiseBuf; const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = ctx.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + len);
  n.connect(b).connect(g).connect(out); n.start(t, Math.random() * 1.5, len + .05); return { b, g };
}
function ping(t, f, len, peak, type = 'sine') { const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + .0012); g.gain.exponentialRampToValueAtTime(.0001, t + len); o.connect(g).connect(out); o.start(t); o.stop(t + len + .02); return o; }
const vary = k => 1 + (Math.random() - .5) * k;
export function tick(tier, up) { if (!live()) return; const t = now(), f = [2900, 2250, 1650][tier] * vary(.06) * (up ? 1.04 : 1);
  burst(t, .012, 'bandpass', f * 1.6, 2, .8); ping(t, f, .022, .13); ping(t + .001, 240 * vary(.08), .03, .22); }
export function press() { if (live()) { burst(now(), .02, 'bandpass', 900, 1.5, .2); ping(now(), 150, .05, .12); } }
export function hiss(p) { if (!live()) return; const t = now(), len = .35 + p * .75; const a = burst(t, len, 'bandpass', 6200, .8, .34 + p * .2, .012); a.b.frequency.setTargetAtTime(3300, t + .05, len * .5); burst(t, .05, 'highpass', 7000, .7, .3); }
export function clack() { if (!live()) return; const t = now(); burst(t, .02, 'bandpass', 2600, 1.2, .9); ping(t, 185, .09, .5); ping(t, 1240, .06, .12); ping(t, 2710, .05, .06); burst(t + .034, .012, 'bandpass', 3400, 2, .3); }
export function squeak(v) { if (live()) burst(now(), .07, 'bandpass', 700 + v * 500, 3, Math.min(.09, v * .05), .02); }
export function lift() { if (!live()) return; const t = now(); burst(t, .03, 'bandpass', 1900, 1.4, .35); ping(t, 320, .06, .14); ping(t + .004, 2210, .16, .035); }
export function slide() { if (!live()) return; const t = now(), a = burst(t, .42, 'bandpass', 1500, 2.2, .10, .12); a.b.frequency.linearRampToValueAtTime(3600, t + .4); ping(t + .40, 3120 * vary(.03), .5, .03); }
// crystal set down on velvet: a soft body first, then thin, hollow partials that beat against each other
export function tink() { if (!live()) return; const t = now(); burst(t, .09, 'lowpass', 260, .7, .5, .004); ping(t, 118, .11, .30); [[2093, .5, .085], [2107, .62, .05], [3478, .36, .05], [5120, .22, .03], [7230, .12, .018]].forEach(([f, l, g]) => ping(t + .004, f * vary(.006), l, g)); burst(t + .003, .006, 'highpass', 6000, .7, .25); }
