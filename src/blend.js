// The perfumer's arithmetic. No drawing here, so it can be tested on its own.
export const MAX = 10;
export const NOTES = [
  { key: 'zest', word: 'Zest', tier: 'Top', name: 'Calabrian bergamot' },
  { key: 'fig', word: 'Fig', tier: 'Heart', name: 'Crushed fig leaf' },
  { key: 'oud', word: 'Oud', tier: 'Base', name: 'Smoked oud' },
];
export const SIGNATURES = [
  { name: 'First Frost', dials: [9, 2, 1], line: 'Peel, cold air, wet stone.' },
  { name: 'Under the Fig', dials: [3, 9, 2], line: 'Snapped stems and warm shade.' },
  { name: 'Ember Room', dials: [1, 2, 9], line: 'Black leather beside a woodstove.' },
  { name: 'Long Exposure', dials: [6, 3, 7], line: 'Bright at the door, smoke by midnight.' },
  { name: 'Even Hand', dials: [5, 5, 5], line: 'Nothing raises its voice.' },
];
export const clampDial = v => Math.max(0, Math.min(MAX, Math.round(v)));
/** Whole percentages that always add up to 100 (or three zeros for an empty bottle). */
export function percents(d) {
  const sum = d[0] + d[1] + d[2];
  if (!sum) return [0, 0, 0];
  const raw = d.map(v => v / sum * 100), out = raw.map(Math.floor);
  let left = 100 - out[0] - out[1] - out[2];
  raw.map((v, i) => [v - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, left).forEach(([, i]) => out[i]++);
  return out;
}
/** How strongly each character shows, 0..1: its share, weighted by how far it is turned up. */
export function mood(d) {
  const sum = d[0] + d[1] + d[2];
  if (!sum) return [0, 0, 0];
  return d.map(v => Math.min(1, Math.pow(v / sum, 1.35) * 1.15 * Math.min(1, .35 + v / 8)));
}
/** Heaviest at the bottom: where oud ends, where fig ends, and how full the chamber is. */
export function layers(d) {
  const sum = d[0] + d[1] + d[2];
  if (!sum) return { oud: 0, fig: 0, fill: 0 };
  return { oud: d[2] / sum, fig: (d[2] + d[1]) / sum, fill: Math.min(1, .30 + .70 * Math.pow(sum / 18, .8)) };
}
/** The leading note. Ties keep whatever was leading, so the word doesn't flicker. */
export function leader(d, was = 0) {
  let best = d[was] > 0 ? was : 0;
  d.forEach((v, i) => { if (v > d[best]) best = i; });
  return best;
}
export function closest(d) {
  const p = percents(d); let best = null, bd = 1e9;
  for (const s of SIGNATURES) { const q = percents(s.dials); const e = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (e < bd) { bd = e; best = s; } }
  return best;
}
export const formula = d => { const p = percents(d); return NOTES.map((n, i) => ({ ...n, pct: p[i] })).filter(n => n.pct); };

// How long each tier lasts on skin: hours until it has fallen to about a third.
export const LASTS = [.7, 5, 12];
/** What is left of each tier after h hours, as a share of the whole blend at the start. */
export function wear(d, h) { const sum = d[0] + d[1] + d[2]; return sum ? d.map((v, i) => v / sum * Math.exp(-h / LASTS[i])) : [0, 0, 0]; }
/** The slider gives the first ninety minutes as much room as they deserve. */
export const hoursAt = s => s <= 40 ? 1.5 * s / 40 : 1.5 + 6.5 * (s - 40) / 60;
export const clock = h => { const m = Math.round(h * 60 / 5) * 5; return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`; };
