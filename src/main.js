import * as S from './shaders.js';
import G from './glyphs.json';
import * as A from './audio.js';
import { NOTES, MAX, percents, mood, layers, leader, closest, formula, clampDial, wear, hoursAt, clock } from './blend.js';
import PL from './plants.json';
import * as TR from './tray.js';
import { ZH } from './zh.js';

const $ = s => document.querySelector(s), root = document.documentElement;
const cv = $('canvas'), Q = new URLSearchParams(location.search);
let calm = matchMedia('(prefers-reduced-motion: reduce)').matches || Q.has('calm');
matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change', e => { calm = e.matches; });
const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), ss = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
const damp = (a, b, k, dt) => lerp(b, a, Math.exp(-k * dt));
/** Mass on a spring: everything that moves on this page moves through one of these. */
class Spring { constructor(x = 0, k = 120, c = 14) { this.x = x; this.v = 0; this.k = k; this.c = c; this.to = x; }
  step(dt) { const n = Math.ceil(dt / .008); for (let i = 0; i < n; i++) { const h = dt / n; this.v += ((this.to - this.x) * this.k - this.v * this.c) * h; this.x += this.v * h; } return this.x; }
  get still() { return Math.abs(this.to - this.x) + Math.abs(this.v) < 1e-3; } }

// ---------------------------------------------------------------- language: English, or Simplified Chinese
let zh = false; try { zh = localStorage.getItem('sfl-lang') === 'zh'; } catch {} if (Q.has('lang')) zh = Q.get('lang') === 'zh';
const L = (s, ...a) => ((zh && ZH[s]) || s).replace(/\{(\d)\}/g, (_, i) => a[i]);
const fixed = []; { // words that sit still in the page, remembered in English
  const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const s = n.data.trim(); if (s in ZH) fixed.push([v => { n.data = v; }, s, n.data]); }
  document.querySelectorAll('[aria-label],[placeholder]').forEach(e => ['aria-label', 'placeholder'].forEach(k => { const s = e.getAttribute(k); if (s in ZH) fixed.push([v => e.setAttribute(k, v), s, s]); })); }
const zhFonts = () => zh ? Promise.all([document.fonts.load('40px LabSerifZH', '沉香'), document.fonts.load('500 20px HankenZH', '沉香')]) : Promise.resolve();
function speak() { root.lang = zh ? 'zh-CN' : 'en'; fixed.forEach(([put, key, en]) => put(zh ? ZH[key] : en)); const b = $('#lang'); b.textContent = zh ? 'EN' : '中文'; b.lang = zh ? 'en' : 'zh-CN'; b.setAttribute('aria-label', zh ? 'EN, switch to English' : '中文，切换到中文'); }

// ---------------------------------------------------------------- state
const st = { dials: [8, 3, 2], lead: 0, bottled: false, t: 0, fogged: false };
try { if (!localStorage.getItem('sfl')) root.classList.add('fresh'); const s = JSON.parse(localStorage.getItem('sfl')); if (Array.isArray(s?.dials) && s.dials.length === 3) st.dials = s.dials.map(v => clampDial(+v || 0)); } catch {}
if (Q.get('d')) st.dials = Q.get('d').split('-').map(v => clampDial(+v || 0)).slice(0, 3);
st.lead = leader(st.dials);
let tray = []; try { tray = TR.clean(JSON.parse(localStorage.getItem('sfl-tray'))); } catch {}
const saveTray = () => { try { localStorage.setItem('sfl-tray', JSON.stringify(tray)); } catch {} };
const save = () => { try { localStorage.setItem('sfl', JSON.stringify({ dials: st.dials })); } catch {} };

const mixS = mood(st.dials).map(v => { const s = new Spring(v, 26, 9); return s; });
const L0 = layers(st.dials), lay = { oud: new Spring(L0.oud, 30, 7), fig: new Spring(L0.fig, 30, 7), fill: new Spring(L0.fill, 22, 5.5) };
const ang = st.dials.map(v => new Spring(v, 520, 21));
const press = new Spring(0, 700, 26), cap = new Spring(0, 60, 13), lab = new Spring(0, 9, 6);
const yaw = { x: -.42, v: 0, hold: false }, pitch = new Spring(0, 60, 7), roll = new Spring(0, 60, 6), slx = new Spring(0, 95, 3.2), slz = new Spring(0, 95, 3.2);
// where the visitor is on the page: 0 the dials, then the bottle coming apart, then the eight hours
const story = { y: 0, ent: 0, cap: 0, up: 0, lift: 0, peel: 0, plant: 0, back: 0, dec: 0, step: -1, h: 0, s: new Spring(0, 38, 9), flick: 1, tr: 0, hrs: 0 };
// the bottle over the tray: height above the velvet, and how fast it is falling
const fall = { y: .32, v: 0, down: false, hit: false, fresh: false };
let stir = .25, rip = 0, wordOn = 1, wordShown = st.lead, charge = 0, holding = false, tilt = [0, 0];
const fog = { front: 9, amt: 0, dry: 0, level: 0, t: 99, cells: new Set(), from: [.5, .5] };

// ---------------------------------------------------------------- WebGL
const gl = Q.has('flat') ? null : cv.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
const okFloat = gl && (gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));
gl?.getExtension('OES_texture_float_linear');
if (!gl || !okFloat) root.classList.add('flat');

let P = {}, W = 0, H = 0, asp = 1, view = {}, T = {}, qual = +(Q.get('q') || 1), ready = false;
const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
function program(vs, fs) {
  const p = gl.createProgram(), a = sh(gl.VERTEX_SHADER, vs), b = sh(gl.FRAGMENT_SHADER, fs); gl.attachShader(p, a); gl.attachShader(p, b); gl.linkProgram(p); return { p, a, b, u: {} };
}
function check(o, name) {
  if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) throw new Error(name + ': ' + (gl.getShaderInfoLog(o.a) || '') + (gl.getShaderInfoLog(o.b) || '') + gl.getProgramInfoLog(o.p));
  const n = gl.getProgramParameter(o.p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const f = gl.getActiveUniform(o.p, i), k = f.name.replace('[0]', ''); o.u[k] = { l: gl.getUniformLocation(o.p, f.name), t: f.type }; }
}
let cur, unit;
function use(o, vals = {}) { cur = o; unit = 0; gl.useProgram(o.p); set(vals); }
function set(vals) {
  for (const k in vals) { const u = cur.u[k]; if (!u) continue; const v = vals[k];
    switch (u.t) {
      case gl.FLOAT: v.length ? gl.uniform1fv(u.l, v) : gl.uniform1f(u.l, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.l, v); break; case gl.FLOAT_VEC3: gl.uniform3fv(u.l, v); break; case gl.FLOAT_VEC4: gl.uniform4fv(u.l, v); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.l, false, v); break; case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.l, false, v); break;
      case gl.SAMPLER_2D: gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v.tex || v); gl.uniform1i(u.l, unit++); break; } }
}
function target(w, h, { half = false, mip = false, ms = false, depth = false } = {}) {
  w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  const lv = mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1; gl.texStorage2D(gl.TEXTURE_2D, lv, half ? gl.RGBA16F : gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); const o = { tex, fb, w, h, mip, rb: [] };
  if (depth) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, r); o.rb.push(r); }
  if (ms) { o.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, o.ms); for (const [f, a] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, r); o.rb.push(r); } }
  return o;
}
const free = o => { if (o) { gl.deleteTexture(o.tex); gl.deleteFramebuffer(o.fb); o.ms && gl.deleteFramebuffer(o.ms); o.rb.forEach(r => gl.deleteRenderbuffer(r)); } };
const pair = (w, h, o) => ({ a: target(w, h, o), b: target(w, h, o), flip() { [this.a, this.b] = [this.b, this.a]; }, get tex() { return this.a.tex; } });
const to = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : cv.width, t ? t.h : cv.height); };
let vaoR, nR, vaoQ, vaoG, nG, vaoD, nD;
const quad = () => { gl.bindVertexArray(vaoQ); gl.drawArrays(gl.TRIANGLES, 0, 3); };

function buildDial() { // turned on a lathe: outline, then spun
  const pr = []; const ln = (x0, y0, x1, y1, m, n = 1) => { const nx = y1 - y0, ny = x0 - x1, l = Math.hypot(nx, ny); for (let i = 0; i < n; i++) pr.push([lerp(x0, x1, i / n), lerp(y0, y1, i / n), lerp(x0, x1, (i + 1) / n), lerp(y0, y1, (i + 1) / n), nx / l, ny / l, nx / l, ny / l, m]); };
  const arc = (cx, cy, r, a0, a1, m, n = 6) => { for (let i = 0; i < n; i++) { const a = lerp(a0, a1, i / n), b = lerp(a0, a1, (i + 1) / n); pr.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, cx + Math.cos(b) * r, cy + Math.sin(b) * r, Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), m]); } };
  const q = Math.PI / 2;
  ln(1.06, 0, 1.06, .05, 1); arc(1.03, .05, .03, 0, q, 1); ln(1.03, .08, .985, .08, 1); // brass foot
  ln(.985, .08, .985, .11, 3); arc(.975, .11, .025, 0, q, 3, 3);
  ln(1, .135, 1, .60, 0, 2); arc(.975, .60, .025, 0, q, 3, 4);                          // black knurled grip
  ln(.955, .625, .955, .645, 1); arc(.915, .645, .04, 0, q, 1, 8); ln(.915, .685, .87, .685, 1); arc(.87, .67, .015, q, q * 2, 1, 4); // brass shoulder
  ln(.855, .67, .855, .655, 3); ln(.855, .655, 0, .640, 3, 3);                           // dished face
  const N = 160, v = [], ix = []; let k = 0;
  for (const [x0, y0, x1, y1, a, b, c, d, m] of pr) { for (let i = 0; i <= N; i++) { const t = i / N * Math.PI * 2, C = Math.cos(t), Z = Math.sin(t); v.push(x0 * C, y0, x0 * Z, a * C, b, a * Z, m, 0, x1 * C, y1, x1 * Z, c * C, d, c * Z, m, 0); if (i < N) { const o = k + i * 2; ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); } } k += (N + 1) * 2; }
  vaoD = gl.createVertexArray(); gl.bindVertexArray(vaoD); buf(new Float32Array(v), new Uint32Array(ix)); [[0, 3, 0], [1, 3, 12], [2, 2, 24]].forEach(([l, n, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 32, o); }); nD = ix.length;
}
function buildRim() { // the tray's edge: one outline, walked round a rounded rectangle
  const path = [], hx = 1.13, hz = .74, r = .17; for (const [sx, sz, a0] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) for (let i = 0; i <= 14; i++) { const a = (a0 + i / 14) * Math.PI / 2; path.push([sx * (hx - r) + Math.cos(a) * r, sz * (hz - r) + Math.sin(a) * r, Math.cos(a), Math.sin(a)]); }
  const pr = [], seg = (o0, y0, o1, y1, no, ny, no1, ny1, m) => pr.push([o0, y0, no, ny, m], [o1, y1, no1, ny1, m]), arc = (co, cy, R_, a0, a1, m) => { for (let i = 0; i < 6; i++) { const a = lerp(a0, a1, i / 6), b = lerp(a0, a1, (i + 1) / 6); seg(co + Math.cos(a) * R_, cy + Math.sin(a) * R_, co + Math.cos(b) * R_, cy + Math.sin(b) * R_, Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b), m); } }, H = Math.PI / 2;
  seg(.062, 0, .062, .088, 1, 0, 1, 0, 4); arc(.050, .092, .012, 0, H, 1); seg(.050, .104, .012, .104, 0, 1, 0, 1, 1); arc(.012, .092, .012, H, H * 2, 1); seg(0, .092, 0, -.005, -1, 0, -1, 0, 1);
  const v = [], ix = [], n = path.length; for (let k = 0; k < pr.length; k += 2) { const o = v.length / 8; for (let j = 0; j <= n; j++) { const [x, z, a, b] = path[j % n]; for (const [off, y, no, ny, mt] of [pr[k], pr[k + 1]]) v.push(x + a * off, y, z + b * off, a * no, ny, b * no, mt, 0); if (j < n) { const i = o + j * 2; ix.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); } } }
  vaoR = gl.createVertexArray(); gl.bindVertexArray(vaoR); buf(new Float32Array(v), new Uint32Array(ix)); [[0, 3, 0], [1, 3, 12], [2, 2, 24]].forEach(([l, c, o]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, c, gl.FLOAT, false, 32, o); }); nR = ix.length;
}
const buf = (v, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, gl.STATIC_DRAW); };

let coarse = matchMedia('(pointer: coarse)').matches || Q.has('lite');
let T0buf = null;
function initGL() {
  T0buf = T.plantBuf || null; P = {}; T = {}; P.caustic = program(S.causticVS, S.causticFS); P.shadow = program(S.quadVS, S.shadowFS); P.back = program(S.quadVS, S.backFS); P.dial = program(S.dialVS, S.dialFS); P.bottle = program(S.quadVS, S.bottleFS); P.post = program(S.quadVS, S.postFS); P.steady = program(S.quadVS, S.steadyFS); P.plant = program(S.plantVS, S.plantFS); P.card = program(S.cardVS, S.cardFS);
  for (const k in S.fluid) P[k] = program(S.quadVS, S.fluid[k]);
  for (const k in P) check(P[k], k);
  vaoQ = gl.createVertexArray(); buildDial(); buildRim();
  const n = coarse ? 200 : 260, v = new Float32Array((n + 1) ** 2 * 2), ix = new Uint32Array(n * n * 6); let k = 0;
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { v[k++] = x / n; v[k++] = y / n; } k = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = y * (n + 1) + x; ix.set([o, o + 1, o + n + 1, o + 1, o + n + 2, o + n + 1], k); k += 6; }
  vaoG = gl.createVertexArray(); gl.bindVertexArray(vaoG); buf(v, ix); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); nG = ix.length;
  T.cau = target(coarse ? 512 : 768, coarse ? 512 : 768, { half: true }); T.sha = target(288, 288); T.type = target(1024, 1024, { mip: true }); T.label = target(704, 220, { mip: true });
}

// ---------------------------------------------------------------- lettering, blended between weights
function drawWord(i, weight) {
  const word = L(NOTES[i].word), c = drawWord.c ||= document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: false }), S_ = 1024; c.width = c.height = S_;
  const k = clamp((weight - 100) / 200, 0, 3.9999), a = Math.floor(k), f = k - a; let w = 0; const adv = [...word].map(ch => { const g = G.g[ch]; const v = lerp(g.a[a], g.a[a + 1], f); w += v; return v; });
  // the texture spans the word's box; the shader stretches it back to the right shape
  const asc = 1640, desc = 520, sx = S_ / w, sy = S_ / (asc + desc); x.fillStyle = '#fff'; let ox = 0;
  [...word].forEach((ch, n) => { const g = G.g[ch], A_ = g.p[a], B = g.p[a + 1]; let j = 0; const X = () => (ox + lerp(A_[j], B[j], f)) * sx, Y = () => (asc - lerp(A_[j], B[j], f)) * sy; const nx = () => { const v = [X(), 0]; j++; v[1] = Y(); j++; return v; };
    x.beginPath(); for (const o of g.c) { if (o === 'M') x.moveTo(...nx()); else if (o === 'L') x.lineTo(...nx()); else if (o === 'Q') x.quadraticCurveTo(...nx(), ...nx()); else x.closePath(); } x.fill(); ox += adv[n]; });
  gl.bindTexture(gl.TEXTURE_2D, T.type.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
  view.word = { w: w / G.upm, h: (asc + desc) / G.upm, d: desc / G.upm, cap: .70 };
}
let typeKey = '';
function placeWord() { // box in 0..1 screen space, from the bottom left
  const m = view.word, wide = asp > 1, fig = wordShown === 1, size = Math.min((wide ? .62 : fig ? .90 : 1.02) * asp / m.w, wide ? (fig ? .80 : .92) : fig ? .52 : .60); // in screen heights
  const w = m.w * size / asp, h = m.h * size, cy = view.bottle[1] + (wide ? .02 : .015) + (fig ? .035 : 0); return [.5 - w / 2, cy - (m.d + .36) * size, w, h];
}
const HIDDEN = [['cold gin', 'white pith', 'wet slate', 'cracked cardamom', 'salt'], ['snapped stem', 'green milk', 'damp moss', 'warm shade', 'rain'], ['charred cedar', 'saddle leather', 'burnt sugar', 'black tea', 'ash']];
function drawNotes() {
  const c = document.createElement('canvas'), k = Math.min(1, 900 / Math.max(innerWidth, VH())) * Math.min(2, devicePixelRatio); c.width = innerWidth * k; c.height = VH() * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.textBaseline = 'middle';
  const wide = asp > 1, sz = (wide ? VH() * .125 : innerWidth * .165) * k, pos = wide ? [[.05, .24, 0], [.95, .20, 1], [.07, .56, 0], [.95, .50, 1], [.80, .80, 1]] : [[.05, .185, 0], [.95, .285, 1], [.05, .455, 0], [.95, .555, 1], [.06, .635, 0]];
  HIDDEN[st.lead].map(s => L(s)).forEach((s, i) => { const [a, b, r] = pos[i]; x.font = `${sz * (zh ? .74 : i === 3 ? .82 : 1)}px LabSerif, LabSerifZH, Georgia, serif`; x.textAlign = r ? 'right' : 'left'; x.fillText(s, a * c.width, b * c.height); });
  free(T.notes); T.notes = target(c.width, c.height, { mip: true }); gl.bindTexture(gl.TEXTURE_2D, T.notes.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
}
const VH = () => cv.clientHeight || innerHeight;
function drawLabel() {
  const c = document.createElement('canvas'); c.width = 704; c.height = 220; const x = c.getContext('2d'); x.fillStyle = '#fbfaf7'; x.fillRect(0, 0, 704, 220); x.fillStyle = '#111827'; x.strokeStyle = 'rgba(17,24,39,.55)'; x.lineWidth = 1.5; x.strokeRect(13, 13, 678, 194);
  x.textBaseline = 'alphabetic'; x.font = `${zh ? 88 : 118}px LabSerif, LabSerifZH, serif`; x.fillText(L('Blend {0}', st.dials.join('·')), 36, zh ? 116 : 126); x.font = '600 34px Hanken, HankenZH, sans-serif';
  x.fillText(formula(st.dials).map(f => `${L(f.word)} ${f.pct}%`).join('   '), 38, 178);
  gl.bindTexture(gl.TEXTURE_2D, T.label.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
}

// ---------------------------------------------------------------- camera and layout
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function camera() {
  const { con: { hgt: h0, ty: t0, pit: p0, D }, wide } = view, tr = story.tr, pit = lerp(p0, .46, tr), e = story.ent, l = Math.max(story.lift, story.up * .45), bk = story.hrs, k = Math.max(l, story.plant * .8);
  // apart: step back and keep the parts in the upper part of the screen. Hours: come in close again.
  const small = wide ? 0 : ss(780, 600, VH()); const h1 = wide ? lerp(4.5, 5.5, l) : Math.max(lerp(5.1, 7.1, l), lerp(2.5, 3.05, k) / asp), t1 = lerp(.28, .84, l) - (wide ? .02 : .14) * h1, h2 = wide ? 4.9 : Math.max(5.9, 2.5 / asp) * (1 + .22 * small), t2 = .15 - (wide ? .13 : .175 + .07 * small) * h2;
  const h3 = wide ? 4.3 : Math.max(5.9, 2.66 / asp) * (1 + .16 * small), t3 = -.42 - (wide ? .02 : .17 + .05 * small) * h3;
  const hgt = lerp(lerp(lerp(h0, h1, e), h2, bk), h3, tr), ty = lerp(lerp(lerp(t0, t1, e), t2, bk), t3, tr), sx = wide ? lerp(lerp(e * .30, 0, bk), .30, tr) : 0, fy = hgt / 2 / D, s = Math.sin(pit), c = Math.cos(pit);
  const eye = [0, ty + D * s, D * c], X = [1, 0, 0], Z = [0, s, c], Y = cross(Z, X); const f = [fy * asp, fy], n = 1, fr = 30;
  const mv = [0, -(Y[1] * eye[1] + Y[2] * eye[2]), -(Z[1] * eye[1] + Z[2] * eye[2])];
  const a = -(fr + n) / (fr - n), b = -2 * fr * n / (fr - n);
  view.VP = [1 / f[0], 0, 0, 0, 0, Y[1] / f[1], a * Z[1], -Z[1], 0, Y[2] / f[1], a * Z[2], -Z[2], 0, mv[1] / f[1], a * mv[2] + b, -mv[2]];
  for (let i = 0; i < 4; i++) view.VP[i * 4] += sx * view.VP[i * 4 + 3];
  view.shift = [sx, 0]; view.eye = eye; view.cam = [...X, ...Y, ...Z]; view.fov = f; const away = e > .97 ? 60 : e * 2.6;
  view.dials = [[-view.dx, -1.18, view.dz + away], [0, -1.18, view.dz + away], [view.dx, -1.18, view.dz + away]]; view.cy = lerp(-.28 * story.lift, -1.18 + .765 + fall.y, story.tr); view.bottle = proj([0, view.cy, 0]);
}
function layout() {
  const cw = innerWidth, ch = VH(); asp = cw / ch; const wide = asp > 1, D = 9, pit = wide ? .30 : .33;
  let hgt = Math.max(4.3, 2.72 / asp), ty = wide ? -.42 : -.158 * hgt; const low_ = wide && ch < 480, dz = wide ? 1.35 : 1.85, top_ = low_ ? 46 : wide ? 62 : 70; let dr_, dx_;
  // short screens: slide the camera, then step back, until the words under the dials have room
  const act = $('#act').getBoundingClientRect(), room = low_ ? 60 : wide ? 84 : 10 + 80 + ch - act.top, S_ = Math.sin(pit), C_ = Math.cos(pit), at = (y, z) => { const v = (y - ty) * C_ - z * S_, d = D - ((y - ty) * S_ + z * C_); return ch * (.5 - v * D / d / hgt); };
  const dials = () => { const ppu = ch * D / (D - ((-1.05 - ty) * S_ + dz * C_)) / hgt; dr_ = wide ? (low_ ? clamp(34 / ppu, .26, .42) : .26) : clamp(.112 * cw / ppu, .235, .37); dx_ = wide ? (low_ ? dr_ * 3.1 : .92) : .315 * cw / ppu; };
  for (let i = 0; i < 240; i++) { dials(); const over = at(-1.18, dz + dr_) - (ch - room), top = top_ - at(1.32, 0); if (over <= 0 && top <= 0) break; if (over > 0) ty -= Math.min(.05, over / ch * hgt + .003); if (at(1.32, 0) < top_) hgt *= 1.008; }
  dials();
  view.con = { hgt, ty, pit, D }; view.dr = dr_; view.dx = dx_; view.dz = dz; view.wide = wide; camera();
  if (gl && ready !== null) resize();
  // put the page's own controls where the 3D ones are
  const px = p => { const q = proj(p); return [q[0] * cw, (1 - q[1]) * ch]; };
  view.key = innerWidth + 'x' + VH(); const hold_ = { ...story }; Object.assign(story, { ent: 0, lift: 0, up: 0, plant: 0, back: 0, hrs: 0, tr: 0 }); camera();
  document.querySelectorAll('.dial').forEach((el, i) => { const p = view.dials[i], a_ = px([p[0], -1.05, p[2]]), e = px([p[0] + view.dr, -1.05, p[2]]), r = e[0] - a_[0], low = px([p[0], -1.18, p[2] + view.dr])[1]; el.style.transform = `translate(${a_[0]}px,${a_[1]}px)`; el.style.setProperty('--r', Math.max(30, r * 1.2) + 'px'); el.style.setProperty('--low', low - a_[1] + 14 + 'px'); el.style.setProperty('--w', Math.min(180, (px([view.dials[1][0], 0, dz])[0] - px([view.dials[0][0], 0, dz])[0]) - 8) + 'px'); view.dpx = r; });
  const n_ = px([0, 1.05, 0]); $('#nozzle').style.transform = `translate(${n_[0]}px,${n_[1]}px)`; view.nozzle = proj([0, 1.05, .1]); typeKey = ''; Object.assign(story, hold_); camera();
}
const proj = p => { const m = view.VP, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * .5 + .5, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * .5 + .5]; };
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, coarse ? 2.6 : 1.75) * qual; const w = Math.round(innerWidth * dpr), h = Math.round(VH() * dpr); if (w === W && h === H && T.back) return; W = cv.width = w; H = cv.height = h;
  free(T.back); free(T.raw); if (T.scene) { free(T.scene.a); free(T.scene.b); } T.back = target(w, h, { ms: true, mip: true }); T.raw = target(w, h); T.scene = pair(w, h, { mip: true }); T.fresh = 1;
  if (!T.dye || Math.abs(T.asp - asp) > .02) { ['vel', 'pr', 'dye', 'heat', 'fog'].forEach(k => { if (T[k]) { free(T[k].a); free(T[k].b); } }); free(T.dv); const f = (n, o) => pair(Math.sqrt(n * asp), Math.sqrt(n / asp), o), h_ = { half: true };
    T.vel = f(150 ** 2, h_); T.pr = f(150 ** 2, h_); T.dv = target(T.vel.a.w, T.vel.a.h, h_); T.dye = f((coarse ? 420 : 560) ** 2, h_); T.heat = f(150 ** 2, h_); T.fog = f((coarse ? 480 : 640) ** 2, h_); T.asp = asp; seed(); }
  drawNotes();
}
const pass = (name, dst, vals) => { to(dst.b || dst); const t = dst.b || dst; use(P[name], { uPx: [1 / t.w, 1 / t.h], uAsp: [asp, 1], ...vals }); quad(); dst.flip?.(); };
function splat(x0, y0, x1, y1, vx, vy, vr, dye, dr) { if (vx || vy) pass('splat', T.vel, { uS: T.vel, uSeg: [x0, y0, x1, y1], uAdd: [vx, vy, 0, 0], uRad: vr }); if (dye) pass('splat', T.dye, { uS: T.dye, uSeg: [x0, y0, x1, y1], uAdd: [...dye, 0], uRad: dr }); }
const pigment = k => { const m = mixS.map(s => s.x), c = [.02 * m[0] + .95 * m[1] + .42 * m[2] + .02, .19 * m[0] + .24 * m[1] + 1.15 * m[2] + .03, 1.9 * m[0] + 1.35 * m[1] + 2.3 * m[2] + .08]; return c.map(v => v * k); };
function seed() { // one slow pour already under way when the page opens
  let x = -.05, y = .80; for (let i = 0; i < 46; i++) { const a = i / 46, nx = -.05 + a * 1.1, ny = .72 + .12 * Math.sin(a * 5.2) - a * .30; splat(x, y, nx, ny, .9 * Math.cos(a * 9), .8 * Math.sin(a * 7 + 1), .05, pigment(.13 + .16 * Math.sin(a * 11) ** 2), .018 + .03 * a * (1 - a) * 3); x = nx; y = ny; }
  for (let i = 0; i < 26; i++) flow(1 / 40);
}
function pour(dt) { // two slow, unseen hands keep the oil moving
  for (let i = 0; i < 2; i++) { const t = st.t * .16 + i * 3.4, p = u => [.5 + .47 * Math.sin(u * 1.3 + i * 2), .56 + .36 * Math.sin(u * 1.9 + i)], a = p(t), b = p(t + dt * .16), k = 1 / Math.max(dt, 1e-4); splat(...a, ...b, (b[0] - a[0]) * asp * k * .10, (b[1] - a[1]) * k * .10, .06, pigment((.35 + .65 * Math.sin(st.t * .5 + i * 2) ** 2) * dt * (1 + mixS[2].x)), .022 + .018 * mixS[2].x); }
}
function flow(dt) { if (st.t > 0) pour(dt * (1 - .8 * story.back));
  const thick = mixS[2].x;
  pass('curl', T.vel, { uV: T.vel, uE: lerp(.9, .15, thick) * 8, uDt: dt }); pass('div', T.dv, { uV: T.vel });
  for (let i = 0; i < (coarse ? 12 : 18); i++) pass('press', T.pr, { uP: T.pr, uD: T.dv }); pass('grad', T.vel, { uP: T.pr, uV: T.vel });
  pass('advect', T.vel, { uV: T.vel, uS: T.vel, uDt: dt, uK: Math.exp(-dt * lerp(.55, 2.6, thick)) }); pass('advect', T.dye, { uV: T.vel, uS: T.dye, uDt: dt, uK: Math.exp(-dt * lerp(.30, .13, thick)) });
}

// ---------------------------------------------------------------- one frame
// scrolling, turned into the pose of the bottle
const secs = [$('#inside'), $('#hours'), $('#tray')], pageAt = f => { const v = innerHeight, a = secs[0].offsetTop, b = secs[1].offsetTop; const t = secs[2].offsetTop; return { tr: ss(t - v * .9, t - v * .06, f), ent: ss(0, .85, f / v), cap: ss(.30, .85, f / v), p: clamp((f - a) / Math.max(1, b - a - v), 0, 1), back: ss(b - v * .85, b - v * .05, f) }; };
function follow(dt) {
  const was = story.y; story.y = calm || dt > .2 ? scrollY : damp(story.y, scrollY, 8, dt); if (Math.abs(story.y - scrollY) < .3) story.y = scrollY; if (Math.abs(was - story.y) > .2) busy = performance.now();
  const g = pageAt(story.y), u = 1 - ss(.0, .78, g.back), up0 = story.up, l0 = story.lift; Object.assign(story, { ent: g.ent, cap: g.cap, tr: g.tr, hrs: g.back, back: g.back * (1 - g.tr), up: ss(.04, .22, g.p) * u, lift: ss(.27, .45, g.p) * u, peel: ss(.50, .66, g.p) * u, plant: ss(.70, .84, g.p) * u });
  if (up0 > .03 && story.up <= .03 || !st.bottled && story.cap >= .97 && story.capWas < .97) { A.clack(); navigator.vibrate?.(10); } if (up0 < .03 && story.up >= .03) A.lift(); if (l0 < .03 && story.lift >= .03 || l0 > .5 && story.lift <= .5) A.slide(); story.capWas = story.cap;
  const n = story.y < innerHeight * .8 ? -1 : g.tr > .45 ? 5 : g.back > .35 ? 4 : g.p < .25 ? 0 : g.p < .48 ? 1 : g.p < .68 ? 2 : 3; if (n !== story.step) { story.step = n; document.querySelectorAll('.part').forEach((e, i) => e.classList.toggle('on', i === n)); $('#clock').classList.toggle('on', n === 4); $('#cart').classList.toggle('on', n === 5); document.querySelectorAll('nav a').forEach((e, i) => (i === (n < 0 ? 0 : n < 4 ? 1 : n - 2) ? e.setAttribute('aria-current', 'true') : e.removeAttribute('aria-current'))); if (n >= 0 && !st.bottled && gl && T.label) drawLabel(); if (n >= 0) loadPlants(); }
  const away = scrollY > innerHeight * .35; if (away !== st.away) { st.away = away; root.classList.toggle('away', away); if (away) { release(); if (fog.level > 0) fog.clear = true; } }
  if (story.tr > .01) { const here = tray.some(i => i.id === TR.idOf(st.dials)); if (here && !fall.down) { fall.down = true; fall.hit = false; if (!fall.fresh) { fall.y = 0; fall.hit = true; } } if (!here) fall.down = false; fall.fresh = false;
    if (!fall.down) { fall.v += ((.32 - fall.y) * 40 - fall.v * 9) * dt; fall.y += fall.v * dt; } else if (story.tr > .6 && fall.y > 0) { fall.v -= 5.2 * dt; fall.y += fall.v * dt; if (fall.y <= 0) { if (!fall.hit) { fall.hit = true; A.tink(); navigator.vibrate?.(16); slz.v += 1.5; slx.v += .8; stir = Math.min(1, stir + .3); } fall.v = fall.v < -.7 ? -fall.v * .14 : 0; fall.y = fall.v > 0 ? 1e-4 : 0; } } }
  story.s.step(dt); story.h = hoursAt(clamp(story.s.x, 0, 100));
}
// ---- raw materials
const KIND = { peel: 0, cardamom: 0, leaf: 1, moss: 0, cedar: 0, amber: 2 }, TIER = { peel: 0, cardamom: 0, leaf: 1, moss: 1, cedar: 2, amber: 2 };
// name, angle round the bottle, height, reach across, size, spin
const ORBIT = [['peel', .35, 1.25, 1.02, .36, .31], ['leaf', 1.80, .15, 1.0, .40, -.22], ['cedar', 2.5, 1.95, 1.0, .33, .26], ['cardamom', 3.7, .55, 1.08, .25, -.35], ['amber', 4.75, 1.5, .95, .24, .28], ['moss', 5.6, -.55, 1.02, .30, .2], ['leaf', 3.3, 2.35, .95, .30, .27], ['peel', 5.15, .35, 1.1, .27, -.3], ['cedar', -.3, -.45, 1.05, .27, -.24], ['amber', 2.3, .9, 1.12, .17, .33], ['cardamom', 6.0, 2.1, 1.02, .19, .3], ['moss', 2.85, -.15, 1.1, .20, -.2]];
let plants = null;
function loadPlants() { if (plants || !gl) return; plants = []; fetch('assets/plants.bin.gz').then(r => { if (!r.ok) throw r.status; return r.arrayBuffer(); }).then(async b => { const h = new Uint8Array(b, 0, 2); if (h[0] === 31 && h[1] === 139) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(); T.plantBuf = b; await upPlants(true); busy = performance.now(); }).catch(e => { plants = null; console.warn('raw materials did not load', e); }); }
async function upPlants(gently) { // gently: one model a frame, each drawn once out of sight, so nothing stutters when they first appear
  const mine = T, wait = () => gently && new Promise(r => requestAnimationFrame(r)); T.vao = {}; const t = coarse ? 320 : 448; T.atlas = target(t * 4, t * 3, { mip: true, depth: true });
  for (const k in PL) { if (gently) { await wait(); if (T !== mine) return; } const o = PL[k], v = T.vao[k] = gl.createVertexArray(); gl.bindVertexArray(v); buf(new Uint8Array(T.plantBuf, o.v, o.nv * 16), new Uint16Array(T.plantBuf, o.i, o.ni)); [[0, 4, gl.SHORT, 0], [1, 4, gl.BYTE, 8], [2, 4, gl.UNSIGNED_BYTE, 12]].forEach(([l, n, t, f]) => { gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, t, true, 16, f); }); gl.bindVertexArray(null);
    if (gently && T.com) { const p = { name: k, i: 0, on: 0, at: [0, 0, 0], size: .01, blur: 0, rot: [1, 0, 0, 0, 1, 0, 0, 0, 1] }; drawAtlas([p], T.com); cards([p], T.raw); } }
  plants = ORBIT;
}
const mul3 = (a, b) => { const r = []; for (let c = 0; c < 3; c++) for (let w = 0; w < 3; w++) r.push(a[w] * b[c * 3] + a[3 + w] * b[c * 3 + 1] + a[6 + w] * b[c * 3 + 2]); return r; };
const rx = a => [1, 0, 0, 0, Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a)], ry = a => [Math.cos(a), 0, -Math.sin(a), 0, 1, 0, Math.sin(a), 0, Math.cos(a)], rz3 = a => [Math.cos(a), Math.sin(a), 0, -Math.sin(a), Math.cos(a), 0, 0, 0, 1];
function placePlants() { // who is on show, and where
  if (!plants?.length || story.plant < .004) return []; const w = percents(st.dials), t = calm ? 0 : st.t, wide = view.wide, hx = view.fov[0] * view.con.D;
  return plants.map(([name, a, y, r, size, sp], i) => { const p = w[TIER[name]]; if (!p) return null; const on = ss(i * .035, .55 + i * .035, story.plant) * (.62 + .38 * Math.min(1, p / 45)), th = a + Math.sin(t * .13 + i * 2.1) * .2 + story.plant * .5, z = Math.sin(th) * 1.5, X = Math.cos(th) * Math.min(1.55, hx * .75) * r + (Math.cos(th) > 0 ? .10 : -.10);
    return on < .01 ? null : { name, i, on, z, at: [X, y + Math.sin(t * .5 + i * 2) * .05, z], size: size * (wide ? 1.32 : 1.18) * (.55 + .45 * on), rot: mul3(mul3(rz3(.4 * Math.sin(i * 3)), rx(.5 * Math.cos(i * 5))), ry(i * 1.7 + t * sp + story.plant * 1.4 * Math.sign(sp))), blur: Math.min(.05, Math.max(0, Math.abs(z - .15) - .35) * .034) }; }).filter(Boolean).sort((a, b) => a.z - b.z);
}
function drawAtlas(list, com) { const o = T.atlas, w = o.w / 4, h = o.h / 3; gl.bindFramebuffer(gl.FRAMEBUFFER, o.fb); gl.viewport(0, 0, o.w, o.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  for (const p of list) { gl.viewport(p.i % 4 * w, Math.floor(p.i / 4) * h, w, h); use(P.plant, { ...com, uRot: p.rot, uKind: KIND[p.name] }); gl.bindVertexArray(T.vao[p.name]); gl.drawElements(gl.TRIANGLES, PL[p.name].ni, gl.UNSIGNED_SHORT, 0); } gl.disable(gl.DEPTH_TEST); gl.bindTexture(gl.TEXTURE_2D, o.tex); gl.generateMipmap(gl.TEXTURE_2D); }
function cards(list, dst) { if (!list.length) return; gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb); gl.viewport(0, 0, W, H); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.bindVertexArray(vaoQ); for (const p of list) { use(P.card, { uVP: view.VP, uCam: view.cam, uAt: p.at, uSize: p.size, uTile: [p.i % 4 / 4, Math.floor(p.i / 4) / 3, 1 / 4, 1 / 3], uAtlas: T.atlas, uBlur: p.blur / 4, uFade: ss(0, .35, p.on) }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } gl.disable(gl.BLEND); }

let frame = 0, drips = [], wipes = [], last = 0, busy = 0;
const wall = [0, 0, 0], ink = [.0056, .0091, .0203], key = [1, 1, 1], glow = [0, 0, 0], sun = [...S.LIGHT]; let R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function update(dt) {
  st.t += dt; follow(dt); let D_ = st.dials; if (story.back > .02 && D_.some(Boolean)) { const w = wear(st.dials, story.h), sum = st.dials[0] + st.dials[1] + st.dials[2]; D_ = st.dials.map((v, i) => lerp(v, w[i] * sum, story.back)); }
  const all = D_[0] + D_[1] + D_[2], m = mood(all ? D_.map(v => v / all * (st.dials[0] + st.dials[1] + st.dials[2])) : D_), l = layers(D_); story.lead = story.back > .5 ? leader(D_, story.lead ?? st.lead) : st.lead; m.forEach((v, i) => { mixS[i].to = v; mixS[i].step(dt); }); for (const k in lay) { lay[k].to = l[k]; lay[k].step(dt); }
  ang.forEach(s => s.step(dt)); press.step(dt); cap.to = st.bottled ? 1 : 0; const cp = cap.x; cap.step(dt); if (cp < .985 && cap.x >= .985 && st.bottled && !st.clacked) { st.clacked = true; A.clack(); navigator.vibrate?.(14); slz.v += 1.2; } lab.to = st.bottled && cap.x > .9 ? 1 : 0; lab.step(dt);
  // bottle: drifts, or follows the hand and carries on when let go
  if (!yaw.hold) { const face = st.bottled || story.peel > .05 || story.tr > .3; const drift = calm ? 0 : (face ? ((story.tr > .3 ? -.30 : 0) - yaw.x) * .9 : Math.sin(st.t * .23) * .16); yaw.v = damp(yaw.v, drift, face ? 1.8 : .9, dt); if (calm && face) yaw.x = 0; }
  const pv = yaw.v; yaw.x += yaw.v * dt; pitch.to = 0; pitch.step(dt); roll.step(dt); roll.to = 0;
  if ((st.bottled || story.ent > .5) && !yaw.hold) yaw.x = Math.atan2(Math.sin(yaw.x), Math.cos(yaw.x));
  const visc = 2.4 + 9 * mixS[2].x; slx.c = slz.c = visc; slx.to = -tilt[0]; slz.to = -tilt[1]; if (!calm) { slx.v += (yaw.v - (st.pv || 0)) * .55 + roll.v * dt * 6; slz.v += pitch.v * dt * 6; } st.pv = pv; slx.step(dt); slz.step(dt); slx.x = clamp(slx.x, -.55, .55); slz.x = clamp(slz.x, -.5, .5);
  const sp = Math.hypot(slx.v, slz.v); rip = damp(rip, calm ? 0 : clamp(sp * .10, 0, .16), 3, dt); stir = damp(stir, clamp(sp * .10, 0, .5), calm ? 9 : .55, dt);
  // word: out, swap, in
  if (wordShown !== story.lead) { wordOn = damp(wordOn, 0, 11, dt); if (wordOn < .04) { wordShown = story.lead; } } else wordOn = damp(wordOn, st.dials.some(Boolean) ? 1 : 0, 4.5, dt);
  if (holding) charge = Math.min(1, charge + dt / .9);
  const o = ss(0, .92, mixS[2].x); wall[0] = lerp(.955, .245, o); wall[1] = lerp(.957, .262, o); wall[2] = lerp(.960, .292, o);
  const k1 = ss(0, 1.5, story.h), k2 = ss(1.9, 8, story.h), three = (a, b, c) => a.map((v, i) => lerp(lerp(v, b[i], k1), c[i], k2)), day = three([.955, .957, .960], [.80, .60, .37], [.034, .021, .014]);
  day.forEach((v, i) => { wall[i] = lerp(wall[i], v, story.back); }); story.flick = calm ? 1 : 1 + k2 * .09 * (Math.sin(st.t * 7.3) * .5 + Math.sin(st.t * 12.7 + 1) * .3 + Math.sin(st.t * 3.1));
  key.splice(0, 3, ...three([1.25, 1.24, 1.2], [1.5, .98, .52], [1.05, .47, .15]).map(v => lerp(1, v * story.flick, story.back))); glow.splice(0, 3, ...three([0, 0, 0], [.14, .085, .03], [.40, .150, .036]).map(v => v * story.flick * story.back));
  const el_ = lerp(lerp(1.24, .78, k1), .62, k2), az = lerp(lerp(-.45, .15, k1), .88, k2), sun_ = [Math.sin(az) * Math.cos(el_), -Math.sin(el_), Math.cos(az) * Math.cos(el_)]; sun.splice(0, 3, ...S.LIGHT.map((v, i) => lerp(v, sun_[i], story.back)));
  ink.splice(0, 3, ...[.0056, .0091, .0203].map((v, i) => lerp(v, [.30, .135, .045][i], story.back * ss(.42, .16, wall[0]))));
  const night = wall[0] * .21 + wall[1] * .72 + wall[2] * .07 < .175; if (night !== st.night) { st.night = night; root.classList.toggle('night', night); }
  const mx = mixS[2].x > .34; if (mx !== st.dusk) { st.dusk = mx; root.classList.toggle('dusk', mx); }
}
function draw(dt) {
  camera();
  const cy = Math.cos(yaw.x), sy = Math.sin(yaw.x), cr = Math.cos(roll.x), sr = Math.sin(roll.x), cp = Math.cos(pitch.x), sp = Math.sin(pitch.x);
  const mul = (a, b) => { const r = []; for (let c = 0; c < 3; c++) for (let w = 0; w < 3; w++) r.push(a[w] * b[c * 3] + a[3 + w] * b[c * 3 + 1] + a[6 + w] * b[c * 3 + 2]); return r; };
  R = mul(mul([cr, sr, 0, -sr, cr, 0, 0, 0, 1], [1, 0, 0, 0, cp, sp, 0, -sp, cp]), [cy, 0, -sy, 0, 1, 0, sy, 0, cy]);
  const C = [0, view.cy + (calm ? 0 : Math.sin(st.t * .8) * .022 * (1 - story.tr * (fall.down ? 1 : .4))), 0], nl = [-slx.x, 1, -slz.x], q = Math.hypot(...nl), nw = nl.map(v => v / q), NL = [0, 1, 2].map(i => R[i * 3] * nw[0] + R[i * 3 + 1] * nw[1] + R[i * 3 + 2] * nw[2]);
  const mix = mixS.map(s => clamp(s.x, 0, 1.05)), CR = [S.CAU.x0, S.CAU.x1, S.CAU.z0, S.CAU.z1];
  const com = { uWall: wall, uMix: mix, uT: st.t % 1000, uC: C, uR: R, uNL: NL, uH: -.5 + Math.max(0, lay.fill.x) * .80, uFrac: [clamp(lay.oud.x, 0, 1) - (lay.oud.to ? 0 : .1), clamp(lay.fig.x, 0, 1) + (st.dials[0] ? 0 : .3), stir], uRip: rip, uL: sun, uKey: key, uGlow: glow, uShift: view.shift, uLift: story.lift * 1.12, uDyeK: 1 - .6 * story.ent, uTray: [(1 - story.tr) * 3.4, ss(0, .04, story.tr)], uDialOn: 1 - ss(.1, .5, story.ent), uCR: CR, uDial: view.dials.flat(), uDR: view.dr, uInk: ink, uCam: view.cam, uEye: view.eye, uFov: view.fov, uVP: view.VP }; T.com = com;
  // moving glass, moving light
  if (frame % (coarse ? 2 : 1) === 0 || dt === 0) { to(T.sha); use(P.shadow, com); quad(); to(T.cau); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.colorMask(true, true, true, false); use(P.caustic, com); gl.bindVertexArray(vaoG); gl.drawElements(gl.TRIANGLES, nG, gl.UNSIGNED_INT, 0); gl.disable(gl.BLEND); gl.colorMask(true, true, true, true); }
  if (!calm && dt > 0) flow(Math.min(dt, .033));
  pass('heat', T.heat, { uS: T.heat, uK: Math.exp(-dt * .55) });
  // lettering
  const wt = clamp(340 - 270 * mix[0] + 640 * mix[2] + 60 * mix[1], 100, 900), wk = wordShown + ':' + Math.round(wt / 6); if (wk !== typeKey) { typeKey = wk; drawWord(wordShown, wt); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.back.ms); gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthMask(false);
  use(P.back, { ...com, uRes: [W, H], uGlassUV: view.bottle, uCau: T.cau, uSha: T.sha, uType: T.type, uDye: T.dye, uHeat: T.heat, uClear: calm ? 1 : 0, uAng: ang.map(a => a.x), uTypeOn: wordOn * (1 - ss(.05, .55, story.ent) * (1 - (story.tr > 0 ? ss(.45, 1, story.back) : ss(.45, 1, story.hrs)) * lerp(1, .75, ss(1.9, 8, story.h)))) * (1 - .88 * ss(.1, .8, fog.level) * ss(.2, 1.2, fog.t)), uTR: placeWord() }); quad(); gl.depthMask(true);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.bindVertexArray(vaoD);
  if (story.ent < .97) view.dials.forEach((p, i) => { use(P.dial, { ...com, uPos: p, uRot: (ang[i].x - 5) * .47124, uCau: T.cau, uAcc: [1, 1, 1], uHot: grab === i ? 1 : 0 }); gl.drawElements(gl.TRIANGLES, nD, gl.UNSIGNED_INT, 0); });
  if (story.tr > .001) { gl.bindVertexArray(vaoR); use(P.dial, { ...com, uPos: [0, -1.18, (1 - story.tr) * 3.4], uRot: 0, uDR: 1, uCau: T.cau, uAcc: [1, 1, 1], uHot: 0 }); gl.drawElements(gl.TRIANGLES, nR, gl.UNSIGNED_INT, 0); }
  gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.back.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.back.fb); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  const show = placePlants(); if (show.length) { drawAtlas(show, com); cards(show.filter(p => p.z < 0), T.back); }
  gl.bindTexture(gl.TEXTURE_2D, T.back.tex); gl.generateMipmap(gl.TEXTURE_2D);
  const jt = calm && dt > 0 ? [0, 0] : [((frame * .7549) % 1 - .5) / W, ((frame * .5698) % 1 - .5) / H]; to(T.raw); use(P.bottle, { ...com, uJit: jt, uBack: T.back, uLabel: T.label, uPress: press.x, uCap: Math.max(cap.x, story.cap), uLab: Math.max(lab.x, ss(.2, 1, story.cap)), uUp: story.up * .44, uPeel: story.peel }); quad(); cards(show.filter(p => p.z >= 0), T.raw);
  pass('steady', T.scene, { uNow: T.raw, uWas: T.scene, uK: T.fresh ? 1 : clamp(.16 + Math.abs(yaw.v) * .35 + Math.abs(story.y - scrollY) * .004, 0, .6) }); T.fresh = 0;
  // condensation
  const foggy = fog.level > .002; if (foggy) {
    const w = wipes.shift(); pass('fog', T.fog, { uS: T.fog, uFrom: [...fog.from, fog.front, fog.amt], uSeg: w?.slice(0, 4) || [0, 0, 0, 0], uRad: w ? w[4] : 0, uDry: fog.dry * dt });
    while (wipes.length) { const v = wipes.shift(); pass('fog', T.fog, { uS: T.fog, uFrom: [0, 0, 0, 0], uSeg: v.slice(0, 4), uRad: v[4], uDry: 0 }); }
    gl.bindTexture(gl.TEXTURE_2D, T.scene.tex); gl.generateMipmap(gl.TEXTURE_2D);
  }
  to(null); const pg = pigment(1); use(P.post, { uScene: T.scene, uFog: T.fog, uNotes: T.notes, uRes: [W, H], uT: st.t, uNoteOn: clamp(fog.level * 1.6, 0, 1), uTint: pg.map(v => Math.exp(-v * .55)), uInk: ink, uWall: wall, uAny: foggy ? 1 : 0 }); quad(); frame++;
}
function mist(dt) {
  if (fog.t > 60) return; fog.t += dt; const grow = clamp(fog.t / (calm ? .6 : 1.6), 0, 1);
  if (calm) { fog.front = 9; fog.amt = grow < 1 ? grow : 0; } else { fog.front = (1 - Math.pow(1 - grow, 2.4)) * 2.3 * Math.max(1, asp); fog.amt = grow < 1 ? fog.power : 0; }
  const wiped = fog.cells.size / 140; fog.dry = fog.t < 1.7 ? 0 : fog.clear || wiped > .55 ? .55 : fog.t > 9 ? .045 : .012;
  fog.level = fog.t < 1.7 ? 1 : Math.max(0, fog.level - fog.dry * dt); if (fog.level <= 0) { fog.t = 99; fog.level = 0; for (const t of [T.fog.a, T.fog.b]) { to(t); gl.clear(gl.COLOR_BUFFER_BIT); } }
  const on = fog.level > .22 && fog.t > .5; if (on !== st.fogged) { st.fogged = on; root.classList.toggle('fogged', on); }
  drips = drips.filter(d => { if (Math.random() < .03) d.v = Math.random() * .22 * d.s; const y = d.y - d.v * dt, x = d.x + Math.sin(d.y * 60 + d.p) * .0007; wipes.push([d.x, d.y, x, y, .0065 * d.s]); d.x = x; d.y = y; d.l -= dt; return d.l > 0 && y > 0; });
}

// ---------------------------------------------------------------- hands
const uvOf = e => [e.clientX / innerWidth, 1 - e.clientY / VH()]; let ptr = null, grab = -1;
function touch(e) {
  busy = performance.now(); if (!gl || !T.vel) return; const [x, y] = uvOf(e), t = e.timeStamp || performance.now(); if (!ptr || e.pointerType !== 'mouse' && e.type === 'pointerdown') { ptr = { x, y, t }; }
  const dx = (x - ptr.x) * asp, dy = y - ptr.y, d = Math.max(.004, (t - ptr.t) / 1000), v = Math.min(6, Math.hypot(dx, dy) / d); if (Math.hypot(dx, dy) < .0008 && e.type === 'pointermove') return;
  if (st.fogged) { wipes.push([ptr.x, ptr.y, x, y, coarse ? .050 : .055]); for (let i = 0; i <= 6; i++) fog.cells.add(Math.floor(lerp(ptr.x, x, i / 6) * 10) + 10 * Math.floor(lerp(ptr.y, y, i / 6) * 14)); if (v > .3 && Math.random() < .3) A.squeak(v); if (!calm && Math.random() < .10 && drips.length < 9) drips.push({ x, y: y - .045, v: .1, s: .7 + Math.random() * .7, p: Math.random() * 9, l: 1.5 + Math.random() * 3 }); }
  else {
    pass('splat', T.heat, { uS: T.heat, uSeg: [ptr.x, ptr.y, x, y], uAdd: [.20, 0, 0, 0], uRad: .085 });
    if (!calm && !yaw.hold) { const slow = 1 - ss(.35, 1.9, v), k = v < .02 ? 0 : 1, f = lerp(1, .5, slow) * 1.3; const thick = [.10, .42, 1.15].map((c, i) => lerp(c, pigment(1)[i], .55) * .085 * slow), thin = [.055, .022, .010].map(c => c * (1 - slow)); splat(ptr.x, ptr.y, x, y, dx / d * f * .35, dy / d * f * .35, lerp(.022, .05, slow), k ? thick.map((c, i) => c + thin[i]) : null, lerp(.007, .030, slow)); }
  }
  ptr = { x, y, t };
}
const overBottle = e => { const [x, y] = uvOf(e), b = view.bottle, a = proj([.62, 0, 0])[0] - b[0], t = proj([0, .9, 0])[1], u = proj([0, -.85, 0])[1]; return Math.abs(x - b[0]) < a * 1.15 && y < t && y > u; };
cv.addEventListener('pointerdown', e => { if (e.button) return; if (e.pointerType !== 'mouse') ptr = null; try { cv.setPointerCapture(e.pointerId); } catch {} if (!st.fogged && overBottle(e)) { yaw.hold = true; yaw.px = e.clientX; yaw.py = e.clientY; yaw.t = e.timeStamp; cv.classList.add('spin'); } touch(e); }, { passive: true });
cv.addEventListener('pointermove', e => {
  if (yaw.hold) { const d = Math.max(.004, (e.timeStamp - yaw.t) / 1000), dx = e.clientX - yaw.px, dy = e.clientY - yaw.py; yaw.t = e.timeStamp; const k = 2.6 / Math.min(innerWidth, 620); yaw.x += dx * k; yaw.v = lerp(yaw.v, clamp(dx * k / d, -9, 9), .4); slx.v -= dx * k * 1.5; roll.v -= clamp(dx * k * 1.1, -.3, .3); pitch.v += clamp(dy * k * 2.2, -.5, .5); yaw.px = e.clientX; yaw.py = e.clientY; }
  touch(e); }, { passive: true });
const letGo = e => { if (yaw.hold) { yaw.hold = false; cv.classList.remove('spin'); } if (e.pointerType !== 'mouse') ptr = null; }; cv.addEventListener('pointerup', letGo); cv.addEventListener('pointercancel', letGo);
addEventListener('deviceorientation', e => { if (calm || e.gamma == null) return; const b = [clamp(e.gamma, -40, 40) / 57, clamp((e.beta ?? 45) - 45, -30, 30) / 57]; tilt[0] = lerp(tilt[0], b[0] * .8, .2); tilt[1] = lerp(tilt[1], b[1] * .5, .2); if (Math.abs(b[0] - (st.g0 ?? 0)) > .03) { st.g0 = b[0]; busy = performance.now(); } });

// dials
function setDial(i, v, quiet) {
  v = clampDial(v); const was = st.dials[i]; if (v === was) return; st.dials[i] = v; if (st.bottled) uncork(); st.lead = leader(st.dials, st.lead); stir = Math.min(1, stir + .22); if (!calm) { slx.v += (i - 1) * .12 + (v > was ? .10 : -.10); } ang[i].to = v;
  root.classList.remove('fresh'); if (!quiet) { A.tick(i, v > was); navigator.vibrate?.(7); } words(); save(); busy = performance.now(); if (T.notes && !st.fogged) st.renote = true;
}
document.querySelectorAll('.dial').forEach((el, i) => {
  const s = el.querySelector('[role=slider]'); let y0, base, acc = 0, moved;
  s.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); s.setPointerCapture(e.pointerId); grab = i; acc = 0; moved = 0; base = st.dials[i]; y0 = [e.clientX, e.clientY]; s.classList.add('on'); });
  s.addEventListener('pointermove', e => { if (grab !== i) return; const d = (e.clientX - y0[0]) - (e.clientY - y0[1]); y0 = [e.clientX, e.clientY]; moved += Math.abs(d); acc += d / 19; const want = clamp(base + acc, -.4, MAX + .4);
    // the spring holds the notch until the hand is more than halfway to the next one
    const cur_ = st.dials[i]; let n = cur_; while (want > n + .62 && n < MAX) n++; while (want < n - .62 && n > 0) n--; if (n !== cur_) setDial(i, n); ang[i].to = st.dials[i] + clamp(want - st.dials[i], -.7, .7) * .42; busy = performance.now(); });
  const up = () => { if (grab !== i) return; grab = -1; s.classList.remove('on'); if (moved < 5) setDial(i, st.dials[i] >= MAX ? 0 : st.dials[i] + 1); ang[i].to = st.dials[i]; }; s.addEventListener('pointerup', up); s.addEventListener('pointercancel', up);
  s.addEventListener('keydown', e => { const k = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 3, PageDown: -3 }[e.key]; if (k) { e.preventDefault(); setDial(i, st.dials[i] + k); } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); setDial(i, e.key === 'Home' ? 0 : MAX); } });
  s.addEventListener('wheel', e => { e.preventDefault(); el.w = (el.w || 0) - e.deltaY; if (Math.abs(el.w) > 40) { setDial(i, st.dials[i] + Math.sign(el.w)); el.w = 0; } }, { passive: false });
});

// atomiser
const noz = $('#nozzle button'), sprays = [noz, $('#spray')];
const down = () => { if (holding) return; if (st.bottled) { uncork(); return; } holding = true; charge = .2; press.to = 1; A.press(); sprays.forEach(b => b.classList.add('on')); busy = performance.now(); };
const release = () => { if (!holding) return; holding = false; press.to = 0; sprays.forEach(b => b.classList.remove('on')); spray(charge); charge = 0; };
for (const b of sprays) {
b.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); b.setPointerCapture(e.pointerId); down(); }); b.addEventListener('pointerup', release); b.addEventListener('pointercancel', release); b.addEventListener('contextmenu', e => e.preventDefault());
b.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(); } }); b.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release(); } }); b.addEventListener('blur', release);
}
function spray(p) {
  A.hiss(p); navigator.vibrate?.(18); st.sprayed = true; root.classList.add('sprayed'); say(L('The glass has misted over. Notes underneath: {0}.', HIDDEN[st.lead].map(s => L(s)).join(L(', ')))); if (!gl || !T.fog) { flatNotes(); return; }
  if (st.renote) { drawNotes(); st.renote = false; } Object.assign(fog, { t: 0, front: 0, power: .62 + .5 * p, level: 1, cells: new Set(), clear: false, from: [...view.nozzle] }); drips = []; slz.v += .7 * p;
  if (!calm) for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; splat(fog.from[0], fog.from[1], fog.from[0] + Math.cos(a) * .05 / asp, fog.from[1] + Math.sin(a) * .05, Math.cos(a) * 1.6 * p, Math.sin(a) * 1.6 * p, .05, pigment(.02 * p), .03); }
}
$('#clear').addEventListener('click', () => { fog.clear = true; });
function flatNotes() { const e = $('#flatnotes'); e.textContent = HIDDEN[st.lead].map(s => L(s)).join(L(', ')); }

// bottling
const go = $('#go'), near = $('#near');
function uncork() { st.bottled = false; st.clacked = false; words(); }
go.addEventListener('click', () => { if (st.bottled) { place(); goTo('tray'); return; } if (!st.dials.some(Boolean)) return; if (gl && T.label) drawLabel(); st.bottled = true; st.clacked = false; fog.clear = true; const f = formula(st.dials).map(n => `${L(n.name)} ${n.pct}%`).join(L(', ')); say(L('Bottled. {0}.', f)); words(); });
near.addEventListener('click', () => { if (st.bottled) { uncork(); return; } const s = closest(st.dials); if (st.bottled) uncork(); s.dials.forEach((v, i) => setTimeout(() => { let k = 0; const f = () => { const d = v - st.dials[i]; if (d && k++ < 12) { setDial(i, st.dials[i] + Math.sign(d)); setTimeout(f, 55); } }; f(); }, i * 130)); st.sig = s; words(); setTimeout(() => { st.sig = s; words(); }, 1300); });
if (matchMedia('(hover: hover)').matches) for (const b of [go]) { const x = new Spring(0, 170, 13), y = new Spring(0, 170, 13); let run = false; const f = () => { x.step(1 / 60); y.step(1 / 60); b.style.translate = `${x.x}px ${y.x}px`; if (x.still && y.still) run = false; else requestAnimationFrame(f); }; // leans towards the cursor
  addEventListener('pointermove', e => { if (calm) return; const r = b.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2 + x.x, dy = e.clientY - r.top - r.height / 2 + y.x, n = Math.hypot(dx, dy) < 150; x.to = n ? dx * .16 : 0; y.to = n ? dy * .22 : 0; if (!run && !(x.still && y.still)) { run = true; requestAnimationFrame(f); } }, { passive: true }); }

const RAW = [['bergamot peel', 'cracked cardamom'], ['fig leaf', 'damp moss'], ['charred cedar', 'raw amber']];
const raw = p => { const l = RAW.filter((_, i) => p[i]).flat().map(s => L(s)); if (!l.length) return L('Pour a blend first and its raw materials appear here.'); const s = zh ? l.join('、') : l.slice(0, -1).join(', ') + ' and ' + l.at(-1); return L('{0}. Turn a dial to nothing and its two leave.', s[0].toUpperCase() + s.slice(1)); };
const hr = $('#hr'), PH = ['First blast', 'The heart', 'Skin scent'], PT = ['High noon. Everything at once, and very bright.', 'Golden hour. The top has gone and the middle opens up.', 'Candlelight. Only the wearer can still smell it.'];
function left() { const s = +hr.value, h = hoursAt(s), w = wear(st.dials, h), top = Math.max(...wear(st.dials, 0), .001), i = s < 22 ? 0 : s < 72 ? 1 : 2, t = clock(h); $('#time').textContent = t; $('#phase').textContent = L(PH[i]); $('#ptext').textContent = L(PT[i]); hr.setAttribute('aria-valuetext', t + L(', ') + L(PH[i])); hr.style.setProperty('--v', s / 100); document.querySelectorAll('#left i').forEach((e, k) => { e.style.transform = `scaleX(${w[k] / top})`; }); document.querySelectorAll('#left b').forEach((e, k) => { const v = wear(st.dials, 0)[k]; e.textContent = v ? Math.round(w[k] / v * 100) + '%' : L('none'); }); document.querySelectorAll('#stops button').forEach((e, k) => e.setAttribute('aria-pressed', String(Math.abs(+e.dataset.s - s) < 2))); story.s.to = s; busy = performance.now(); return t; }
let lastT = ''; hr.addEventListener('input', () => { const t = left(); if (t !== lastT && +t.slice(-2) % 15 === 0) { A.tick(2, true); navigator.vibrate?.(4); } lastT = t; });
document.querySelectorAll('#stops button').forEach(b => b.addEventListener('click', () => { hr.value = b.dataset.s; left(); A.tick(1, true); }));
const goTo = t => { const y = t === 'top' ? 0 : t === 'inside' ? secs[0].offsetTop + 2 : t === 'hours' ? secs[1].offsetTop : secs[2].offsetTop; scrollTo({ top: y, behavior: calm ? 'auto' : 'smooth' }); };
document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); goTo(b.dataset.go); }));

// ---------------------------------------------------------------- the tray and the pretend checkout
const mk = (tag, text, props = {}) => { const e = document.createElement(tag); if (text != null) e.textContent = text; for (const k in props) k in e ? e[k] = props[k] : e.setAttribute(k, props[k]); return e; }, gbp = n => '£' + n;
function place() { if (!st.dials.some(Boolean)) return; tray = TR.add(tray, st.dials); fall.down = false; fall.fresh = true; fall.y = Math.max(fall.y, .32); fall.v = 0; saveTray(); cart(); const d = TR.describe(st.dials, L); say(L('{0} is on the tray. {1}.', d.name, d.parts)); busy = performance.now(); if (!gl) A.tink(); }
function cart() {
  const n = TR.count(tray), here = tray.some(i => i.id === TR.idOf(st.dials)), any = st.dials.some(Boolean), box = $('#items'), was = document.activeElement?.dataset?.k;
  box.replaceChildren(...tray.map(i => { const d = TR.describe(i.dials, L), li = mk('li'), t = mk('div'), c = mk('div', null, { className: 'qty' }); t.append(mk('strong', d.name), mk('span', L('{0}, 50 ml', d.kind)), mk('span', d.parts));
    const b = (s, l, q) => { const e = mk('button', s, { 'aria-label': l }); e.dataset.k = i.id + s; e.disabled = q > TR.MOST; e.addEventListener('click', () => { tray = TR.setQty(tray, i.id, q); saveTray(); A.tick(1, q > i.qty); cart(); }); return e; };
    c.append(b('\u2212', L('One fewer {0}', d.name), i.qty - 1), mk('span', i.qty), b('+', L('One more {0}', d.name), i.qty + 1), mk('b', gbp(d.price * i.qty))); li.append(t, c); return li; }));
  if (was) box.querySelector(`[data-k="${CSS.escape(was)}"]`)?.focus(); $('#place').hidden = here || !any; $('#place').textContent = any ? L('Set {0} on the tray', TR.describe(st.dials, L).name) : L('Set it on the tray'); $('#place').className = n ? 'link' : 'solid'; $('#pay').hidden = !n; $('#pay').textContent = L('Try the checkout, {0}', gbp(TR.subtotal(tray))); $('#empty').textContent = n ? '' : L(any ? 'Nothing on the velvet yet.' : 'Pour a blend first, then set it down here.');
  document.querySelectorAll('.count').forEach(e => { e.textContent = n ? ` ${n}` : ''; });
}
$('#place').addEventListener('click', place);
const dlg = $('#checkout'), how = () => dlg.querySelector('input[name=how]:checked').value;
const sums = () => { $('#sum').textContent = gbp(TR.total(tray, how())); };
$('#pay').addEventListener('click', () => { $('#lines').replaceChildren(...tray.map(i => { const d = TR.describe(i.dials, L), li = mk('li'); li.append(mk('span', `${i.qty} \u00d7 ${d.name}`), mk('b', gbp(d.price * i.qty))); return li; })); $('#done').hidden = true; $('#order').hidden = false; sums(); release(); dlg.showModal(); });
dlg.addEventListener('change', sums); dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); }); dlg.querySelectorAll('.shut').forEach(b => b.addEventListener('click', () => dlg.close()));
$('#order').addEventListener('submit', e => { e.preventDefault(); const t = TR.total(tray, how()), n = TR.count(tray), g = $('#gift').value.trim(); $('#thanks').textContent = L(n === 1 ? '{0} bottle, {1}, {2}.' : '{0} bottles, {1}, {2}.', n, gbp(t), L(TR.DELIVERY[how()].name).toLowerCase()) + (g ? L(' The card would read: \u201c{0}\u201d', g) : ''); $('#order').hidden = true; $('#done').hidden = false; $('#done h2').focus(); A.clack(); tray = []; saveTray(); $('#order').reset(); cart(); });

let sayT; const say = s => { clearTimeout(sayT); sayT = setTimeout(() => { $('#live').textContent = s; }, 250); };
function words() {
  root.classList.toggle('bottled', st.bottled);
  const p = percents(st.dials), any = st.dials.some(Boolean); document.querySelectorAll('.dial').forEach((el, i) => { el.querySelector('output').textContent = p[i] + '%'; const s = el.querySelector('[role=slider]'); s.setAttribute('aria-valuenow', st.dials[i]); s.style.setProperty('--a', (st.dials[i] - 5) * 27 + 'deg'); s.setAttribute('aria-valuetext', L('{0} of {1}, {2} percent of the blend', st.dials[i], MAX, p[i])); });
  $('#spray').textContent = L(st.bottled ? 'Open it again' : 'Hold to spray'); go.textContent = L(st.bottled ? 'Add it to the tray' : 'Bottle this blend'); go.disabled = !any; near.disabled = !any; const s = st.sig && st.sig.dials.every((v, i) => v === st.dials[i]) ? st.sig : null; if (!s && st.sig && !words.w) st.sig = null;
  cart();
  document.querySelectorAll('[data-dials]').forEach(e => { e.textContent = st.dials.join('·'); }); $('#raw').textContent = raw(p); left();
  $('#sig').textContent = !any ? L('Turn a dial to start pouring.') : s ? L('{0}. {1}', L(s.name), L(s.line)) : st.bottled ? L('Your blend is capped and labelled.') : ''; near.textContent = L(st.bottled ? 'Open it again' : 'Closest signature'); near.hidden = !!s && !st.bottled; $('h1 span').textContent = any ? L(', {0} leading', L(NOTES[st.lead].name)) : '';
  const f = $('#flask'); const m = p; f.style.background = `linear-gradient(0deg,#5a2c10 0 ${m[2]}%,#6fae3c ${m[2]}% ${m[2] + m[1]}%,#f2e04a ${m[2] + m[1]}% 100%)`; $('#flatword').textContent = any ? L(NOTES[st.lead].word) : '';
}

const snd = $('#sound'); snd.addEventListener('click', async () => { const was = snd.getAttribute('aria-pressed') === 'true'; if (was) A.stop(); else { try { await A.start(); A.tick(1, true); } catch { return; } } snd.setAttribute('aria-pressed', String(!was)); sndText(); });
function sndText() { $('#sound span').textContent = L(snd.getAttribute('aria-pressed') === 'true' ? 'Sound on' : 'Sound off'); }
let turn = 0; $('#lang').addEventListener('click', async () => { zh = !zh; const me = ++turn; try { localStorage.setItem('sfl-lang', zh ? 'zh' : 'en'); } catch {} speak(); sndText(); words(); try { await zhFonts(); } catch {} if (me !== turn) return; if (ready && gl) { typeKey = ''; drawNotes(); drawLabel(); if (hold) draw(0); } layout(); busy = performance.now(); });

// ---------------------------------------------------------------- the clock
const perf = Q.has('perf') && document.body.appendChild(Object.assign(document.createElement('pre'), { id: 'perf' })); let acc = [], hold = Q.has('hold'), coolQ = 0, slow = 0;
function tickLoop(now) {
  requestAnimationFrame(tickLoop); if (hold || !ready || document.hidden) { last = now; return; }
  const idle = now - busy > 12000 && fog.level <= 0 && !st.bottled; if (now - last < (+Q.get('gap') || (idle && !story.plant ? 30 : 7))) return; // at rest it only needs half the frames
  const real = now - last; last = now; const dt = Math.min(real / 1000, .05); mist(dt); update(dt); draw(dt);
  if (!idle && real < 250) { acc.push(real); if (acc.length >= 50) { const a = acc.reduce((p, c) => p + c) / acc.length, w = Math.max(...acc); acc = []; if (perf) { const e = gl.getExtension('WEBGL_debug_renderer_info'); perf.textContent = `${(1000 / a).toFixed(0)} fps, slowest ${w.toFixed(0)} ms, quality ${qual.toFixed(2)}, ${W}x${H}\n${e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''}`; }
    if (Q.has('q')) return; if (a > 21 && qual > .45) { slow++; if (a > 30 || slow > 1) { qual = Math.max(.45, qual * (a > 34 ? .72 : .85)); coolQ = now + 120000; slow = 0; resize(); } } else { slow = 0; if (a < 17.2 && qual < 1 && now > coolQ) { qual = Math.min(1, qual * 1.12); coolQ = now + 40000; resize(); } } } }
}
document.addEventListener('visibilitychange', () => { A.pause(document.hidden); last = performance.now(); if (document.hidden) release(); acc = []; });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (view.key === innerWidth + 'x' + VH()) return; layout(); if (gl) draw(0); }, 120); });
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; }); cv.addEventListener('webglcontextrestored', () => { W = H = 0; boot(); });
addEventListener('pageshow', e => { if (e.persisted && gl?.isContextLost()) location.reload(); });
async function boot() {
  speak(); sndText(); words(); await Promise.race([Promise.allSettled([zhFonts(), document.fonts.load('40px LabSerif'), document.fonts.load('500 20px Hanken')]), new Promise(r => setTimeout(r, 2500))]);
  if (!gl || !okFloat) { layout(); root.classList.add('ready'); const f = () => { follow(.3); }; addEventListener('scroll', f, { passive: true }); f(); return; }
  try { initGL(); if (T0buf) { T.plantBuf = T0buf; upPlants(); } drawWord(st.lead, 200); layout(); drawLabel(); update(0); draw(0); ready = true; busy = last = performance.now(); root.classList.add('ready'); if (!navigator.connection?.saveData) setTimeout(loadPlants, 1800); }
  catch (e) { console.error(e); root.classList.add('flat', 'ready'); }
}
window.__lab = { st, fog, story, fall, tray: () => tray, loadPlants, plantsReady: () => !!plants?.length, view, to(y) { scrollTo({ top: y, behavior: 'instant' }); story.y = scrollY; }, at(p) { const a = secs[0].offsetTop, b = secs[1].offsetTop; this.to(a + p * (b - a - innerHeight)); }, run(n, dt = 1 / 30) { for (let i = 0; i < n; i++) { mist(dt); update(dt); draw(dt); } gl.finish(); }, step(s, n = Math.ceil(s * 30)) { for (let i = 0; i < n; i++) { mist(s / n); update(s / n); if (gl) { flow(s / n); pass('heat', T.heat, { uS: T.heat, uK: Math.exp(-s / n * .55) }); } if (fog.t < 60) { while (wipes.length) { const v = wipes.shift(); pass('fog', T.fog, { uS: T.fog, uFrom: [0, 0, 0, 0], uSeg: v.slice(0, 4), uRad: v[4], uDry: 0 }); } pass('fog', T.fog, { uS: T.fog, uFrom: [...fog.from, fog.front, fog.amt], uSeg: [0, 0, 0, 0], uRad: 0, uDry: fog.dry * s / n }); } } }, draw() { for (let i = 0; i < 7; i++) draw(0); gl.finish(); }, setDial, spray, yaw, slx, press, cap, wipe(a) { for (let i = 1; i < a.length; i++) { wipes.push([...a[i - 1], ...a[i], .05]); } } };
boot(); requestAnimationFrame(tickLoop);
