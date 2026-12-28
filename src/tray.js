// The tray's rules: what is on it and what it would cost. Prices are invented.
import { formula, SIGNATURES, clampDial } from './blend.js';
export const PRICE = { blend: 118, signature: 96 }, DELIVERY = { standard: { name: 'Standard, 3 to 5 days', price: 0 }, next: { name: 'Next day', price: 9 } }, MOST = 9;
const plain = (s, ...a) => s.replace(/\{(\d)\}/g, (_, i) => a[i]);
export const idOf = d => d.join('-');
export const signatureOf = d => SIGNATURES.find(s => s.dials.every((v, i) => v === d[i])) || null;
export function describe(d, say = plain) { const s = signatureOf(d); return { id: idOf(d), dials: [...d], name: s ? say(s.name) : say('Blend {0}', d.join('·')), kind: say(s ? 'Signature edition' : 'Your own blend'), price: s ? PRICE.signature : PRICE.blend, parts: formula(d).map(f => `${say(f.name)} ${f.pct}%`).join(say(', ')) }; }
export function add(list, d) { if (!d.some(Boolean)) return list; const id = idOf(d), has = list.find(i => i.id === id); return has ? setQty(list, id, has.qty + 1) : [{ id, dials: [...d], qty: 1 }, ...list]; }
export const setQty = (list, id, q) => q < 1 ? list.filter(i => i.id !== id) : list.map(i => i.id === id ? { ...i, qty: Math.min(MOST, q) } : i);
export const count = list => list.reduce((n, i) => n + i.qty, 0);
export const subtotal = list => list.reduce((n, i) => n + i.qty * describe(i.dials).price, 0);
export const total = (list, how) => list.length ? subtotal(list) + DELIVERY[how].price : 0;
/** Saved trays come back as plain text from the browser, so keep only what makes sense. */
export function clean(x) { if (!Array.isArray(x)) return []; const out = []; for (const i of x) { if (!Array.isArray(i?.dials) || i.dials.length !== 3) continue; const d = i.dials.map(v => clampDial(+v || 0)); if (d.some(Boolean) && !out.some(o => o.id === idOf(d))) out.push({ id: idOf(d), dials: d, qty: Math.max(1, Math.min(MOST, Math.round(+i.qty) || 1)) }); } return out; }
