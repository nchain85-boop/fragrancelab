import * as S from './shaders.js';
import G from './glyphs.json';
import * as A from './audio.js';
import { NOTES, MAX, percents, mood, layers, leader, closest, formula, clampDial } from './blend.js';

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

// ---------------------------------------------------------------- state
const st = { dials: [8, 3, 2], lead: 0, bottled: false, t: 0, fogged: false };
try { const s = JSON.parse(localStorage.getItem('sfl')); if (Array.isArray(s?.dials) && s.dials.length === 3) st.dials = s.dials.map(v => clampDial(+v || 0)); } catch {}
if (Q.get('d')) st.dials = Q.get('d').split('-').map(v => clampDial(+v || 0)).slice(0, 3);
st.lead = leader(st.dials);
const save = () => { try { localStorage.setItem('sfl', JSON.stringify({ dials: st.dials })); } catch {} };

const mixS = mood(st.dials).map(v => { const s = new Spring(v, 26, 9); return s; });
const L0 = layers(st.dials), lay = { oud: new Spring(L0.oud, 30, 7), fig: new Spring(L0.fig, 30, 7), fill: new Spring(L0.fill, 22, 5.5) };
const ang = st.dials.map(v => new Spring(v, 520, 21));
const press = new Spring(0, 700, 26), cap = new Spring(0, 60, 13), lab = new Spring(0, 9, 6);
const yaw = { x: -.42, v: 0, hold: false }, pitch = new Spring(0, 60, 7), roll = new Spring(0, 60, 6), slx = new Spring(0, 95, 3.2), slz = new Spring(0, 95, 3.2);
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
function target(w, h, { half = false, mip = false, ms = false } = {}) {
  w = Math.max(2, Math.round(w)); h = Math.max(2, Math.round(h)); const tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex);
  const lv = mip ? Math.floor(Math.log2(Math.max(w, h))) + 1 : 1; gl.texStorage2D(gl.TEXTURE_2D, lv, half ? gl.RGBA16F : gl.RGBA8, w, h);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); const o = { tex, fb, w, h, mip, rb: [] };
  if (ms) { o.ms = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, o.ms); for (const [f, a] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]]) { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, f, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, a, gl.RENDERBUFFER, r); o.rb.push(r); } }
  return o;
}
const free = o => { if (o) { gl.deleteTexture(o.tex); gl.deleteFramebuffer(o.fb); o.ms && gl.deleteFramebuffer(o.ms); o.rb.forEach(r => gl.deleteRenderbuffer(r)); } };
const pair = (w, h, o) => ({ a: target(w, h, o), b: target(w, h, o), flip() { [this.a, this.b] = [this.b, this.a]; }, get tex() { return this.a.tex; } });
const to = t => { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : cv.width, t ? t.h : cv.height); };
let vaoQ, vaoG, nG, vaoD, nD;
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
const buf = (v, i) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, i, gl.STATIC_DRAW); };

let coarse = matchMedia('(pointer: coarse)').matches || Q.has('lite');
function initGL() {
  P = {}; T = {}; P.caustic = program(S.causticVS, S.causticFS); P.shadow = program(S.quadVS, S.shadowFS); P.back = program(S.quadVS, S.backFS); P.dial = program(S.dialVS, S.dialFS); P.bottle = program(S.quadVS, S.bottleFS); P.post = program(S.quadVS, S.postFS); P.steady = program(S.quadVS, S.steadyFS);
  for (const k in S.fluid) P[k] = program(S.quadVS, S.fluid[k]);
  for (const k in P) check(P[k], k);
  vaoQ = gl.createVertexArray(); buildDial();
  const n = coarse ? 200 : 260, v = new Float32Array((n + 1) ** 2 * 2), ix = new Uint32Array(n * n * 6); let k = 0;
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { v[k++] = x / n; v[k++] = y / n; } k = 0;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const o = y * (n + 1) + x; ix.set([o, o + 1, o + n + 1, o + 1, o + n + 2, o + n + 1], k); k += 6; }
  vaoG = gl.createVertexArray(); gl.bindVertexArray(vaoG); buf(v, ix); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); nG = ix.length;
  T.cau = target(coarse ? 512 : 768, coarse ? 512 : 768, { half: true }); T.sha = target(288, 288); T.type = target(1024, 1024, { mip: true }); T.label = target(704, 220, { mip: true });
}

// ---------------------------------------------------------------- lettering, blended between weights
function drawWord(i, weight) {
  const word = NOTES[i].word, c = drawWord.c ||= document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: false }), S_ = 1024; c.width = c.height = S_;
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
  const c = document.createElement('canvas'), k = Math.min(1, 900 / Math.max(innerWidth, innerHeight)) * Math.min(2, devicePixelRatio); c.width = innerWidth * k; c.height = innerHeight * k; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.textBaseline = 'middle';
  const wide = asp > 1, sz = (wide ? H_() * .125 : innerWidth * .165) * k, pos = wide ? [[.05, .24, 0], [.95, .20, 1], [.07, .56, 0], [.95, .50, 1], [.80, .80, 1]] : [[.05, .185, 0], [.95, .285, 1], [.05, .455, 0], [.95, .555, 1], [.06, .635, 0]];
  HIDDEN[st.lead].forEach((s, i) => { const [a, b, r] = pos[i]; x.font = `${sz * (i === 3 ? .82 : 1)}px LabSerif, Georgia, serif`; x.textAlign = r ? 'right' : 'left'; x.fillText(s, a * c.width, b * c.height); });
  free(T.notes); T.notes = target(c.width, c.height, { mip: true }); gl.bindTexture(gl.TEXTURE_2D, T.notes.tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D);
}
const H_ = () => innerHeight;
function drawLabel() {
  const c = document.createElement('canvas'); c.width = 704; c.height = 220; const x = c.getContext('2d'); x.fillStyle = '#fbfaf7'; x.fillRect(0, 0, 704, 220); x.fillStyle = '#111827'; x.strokeStyle = 'rgba(17,24,39,.55)'; x.lineWidth = 1.5; x.strokeRect(13, 13, 678, 194);
  x.textBaseline = 'alphabetic'; x.font = '118px LabSerif, serif'; x.fillText('Blend ' + st.dials.join('·'), 36, 126); x.font = '600 34px Hanken, sans-serif';
  x.fillText(formula(st.dials).map(f => `${f.word} ${f.pct}%`).join('   '), 38, 178);
  gl.bindTexture(gl.TEXTURE_2D, T.label.tex); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.generateMipmap(gl.TEXTURE_2D);
}

// ---------------------------------------------------------------- camera and layout
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function layout() {
  const cw = innerWidth, ch = innerHeight; asp = cw / ch; const wide = asp > 1, D = 9, pit = wide ? .30 : .33;
  let hgt = Math.max(4.3, 2.72 / asp), ty = wide ? -.42 : -.158 * hgt; const dz = wide ? 1.35 : 1.85, dr_ = wide ? .26 : .235;
  // short screens: slide the camera, then step back, until the words under the dials have room
  const act = $('#act').getBoundingClientRect(), room = wide ? 84 : 14 + 76 + ch - act.top, S_ = Math.sin(pit), C_ = Math.cos(pit), at = (y, z) => { const v = (y - ty) * C_ - z * S_, d = D - ((y - ty) * S_ + z * C_); return ch * (.5 - v * D / d / hgt); };
  for (let i = 0; i < 40; i++) { const over = at(-1.18, dz + dr_) - (ch - room), top = (wide ? 62 : 78) - at(1.32, 0); if (over <= 0 && top <= 0) break; if (over > 0) ty -= Math.min(.12, over / ch * hgt + .005); else hgt *= 1.03; if (at(1.32, 0) < (wide ? 62 : 78)) hgt *= 1.03; }
  const fy = hgt / 2 / D, s = Math.sin(pit), c = Math.cos(pit);
  const eye = [0, ty + D * s, D * c], X = [1, 0, 0], Z = [0, s, c], Y = cross(Z, X); const f = [fy * asp, fy], n = 1, fr = 30;
  const tr = [0, -(Y[1] * eye[1] + Y[2] * eye[2]), -(Z[1] * eye[1] + Z[2] * eye[2])];
  const a = -(fr + n) / (fr - n), b = -2 * fr * n / (fr - n);
  view.VP = [1 / f[0], 0, 0, 0, 0, Y[1] / f[1], a * Z[1], -Z[1], 0, Y[2] / f[1], a * Z[2], -Z[2], 0, tr[1] / f[1], a * tr[2] + b, -tr[2]];
  view.eye = eye; view.cam = [...X, ...Y, ...Z]; view.fov = f; view.dr = dr_; const dx = wide ? .92 : .77;
  view.dials = [[-dx, -1.18, dz], [0, -1.18, dz], [dx, -1.18, dz]];
  view.bottle = proj([0, 0, 0]);
  if (gl && ready !== null) resize();
  // put the page's own controls where the 3D ones are
  const px = p => { const q = proj(p); return [q[0] * cw, (1 - q[1]) * ch]; };
  document.querySelectorAll('.dial').forEach((el, i) => { const p = view.dials[i], a_ = px([p[0], -1.05, p[2]]), e = px([p[0] + view.dr, -1.05, p[2]]), r = e[0] - a_[0], low = px([p[0], -1.18, p[2] + view.dr])[1]; el.style.transform = `translate(${a_[0]}px,${a_[1]}px)`; el.style.setProperty('--r', Math.max(30, r * 1.2) + 'px'); el.style.setProperty('--low', low - a_[1] + 14 + 'px'); el.style.setProperty('--w', Math.min(180, (px([view.dials[1][0], 0, dz])[0] - px([view.dials[0][0], 0, dz])[0]) - 8) + 'px'); view.dpx = r; });
  const n_ = px([0, 1.05, 0]); $('#nozzle').style.transform = `translate(${n_[0]}px,${n_[1]}px)`; view.nozzle = proj([0, 1.05, .1]); typeKey = '';
}
const proj = p => { const m = view.VP, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [(m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * .5 + .5, (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * .5 + .5]; };
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, coarse ? 2 : 1.75) * qual; const w = Math.round(innerWidth * dpr), h = Math.round(innerHeight * dpr); if (w === W && h === H && T.back) return; W = cv.width = w; H = cv.height = h;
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
  for (let i = 0; i < 2; i++) { const t = st.t * .16 + i * 3.4, p = u => [.5 + .47 * Math.sin(u * 1.3 + i * 2), .56 + .36 * Math.sin(u * 1.9 + i)], a = p(t), b = p(t + dt * .16), k = 1 / dt; splat(...a, ...b, (b[0] - a[0]) * asp * k * .10, (b[1] - a[1]) * k * .10, .06, pigment((.35 + .65 * Math.sin(st.t * .5 + i * 2) ** 2) * dt * (1 + mixS[2].x)), .022 + .018 * mixS[2].x); }
}
function flow(dt) { if (st.t > 0) pour(dt);
  const thick = mixS[2].x;
  pass('curl', T.vel, { uV: T.vel, uE: lerp(.9, .15, thick) * 8, uDt: dt }); pass('div', T.dv, { uV: T.vel });
  for (let i = 0; i < (coarse ? 12 : 18); i++) pass('press', T.pr, { uP: T.pr, uD: T.dv }); pass('grad', T.vel, { uP: T.pr, uV: T.vel });
  pass('advect', T.vel, { uV: T.vel, uS: T.vel, uDt: dt, uK: Math.exp(-dt * lerp(.55, 2.6, thick)) }); pass('advect', T.dye, { uV: T.vel, uS: T.dye, uDt: dt, uK: Math.exp(-dt * lerp(.30, .13, thick)) });
}

// ---------------------------------------------------------------- one frame
let frame = 0, drips = [], wipes = [], last = 0, busy = 0;
const wall = [0, 0, 0], ink = [.0056, .0091, .0203]; let R = [1, 0, 0, 0, 1, 0, 0, 0, 1];
function update(dt) {
  st.t += dt; const m = mood(st.dials), l = layers(st.dials); m.forEach((v, i) => { mixS[i].to = v; mixS[i].step(dt); }); for (const k in lay) { lay[k].to = l[k]; lay[k].step(dt); }
  ang.forEach(s => s.step(dt)); press.step(dt); cap.to = st.bottled ? 1 : 0; const cp = cap.x; cap.step(dt); if (cp < .985 && cap.x >= .985 && st.bottled && !st.clacked) { st.clacked = true; A.clack(); navigator.vibrate?.(14); slz.v += 1.2; } lab.to = st.bottled && cap.x > .9 ? 1 : 0; lab.step(dt);
  // bottle: drifts, or follows the hand and carries on when let go
  if (!yaw.hold) { const drift = calm ? 0 : (st.bottled ? (0 - yaw.x) * .9 : Math.sin(st.t * .23) * .16); yaw.v = damp(yaw.v, drift, st.bottled ? 1.8 : .9, dt); if (calm && st.bottled) yaw.x = 0; }
  const pv = yaw.v; yaw.x += yaw.v * dt; pitch.to = 0; pitch.step(dt); roll.step(dt); roll.to = 0;
  if (st.bottled && !yaw.hold) yaw.x = Math.atan2(Math.sin(yaw.x), Math.cos(yaw.x));
  const visc = 2.4 + 9 * mixS[2].x; slx.c = slz.c = visc; slx.to = -tilt[0]; slz.to = -tilt[1]; if (!calm) { slx.v += (yaw.v - (st.pv || 0)) * .55 + roll.v * dt * 6; slz.v += pitch.v * dt * 6; } st.pv = pv; slx.step(dt); slz.step(dt); slx.x = clamp(slx.x, -.55, .55); slz.x = clamp(slz.x, -.5, .5);
  const sp = Math.hypot(slx.v, slz.v); rip = damp(rip, calm ? 0 : clamp(sp * .10, 0, .16), 3, dt); stir = damp(stir, clamp(sp * .10, 0, .5), calm ? 9 : .55, dt);
  // word: out, swap, in
  if (wordShown !== st.lead) { wordOn = damp(wordOn, 0, 11, dt); if (wordOn < .04) { wordShown = st.lead; } } else wordOn = damp(wordOn, st.dials.some(Boolean) ? 1 : 0, 4.5, dt);
  if (holding) charge = Math.min(1, charge + dt / .9);
  const o = ss(0, .92, mixS[2].x); wall[0] = lerp(.955, .245, o); wall[1] = lerp(.957, .262, o); wall[2] = lerp(.960, .292, o);
  const mx = mixS[2].x > .34; if (mx !== st.dusk) { st.dusk = mx; root.classList.toggle('dusk', mx); }
}
function draw(dt) {
  const cy = Math.cos(yaw.x), sy = Math.sin(yaw.x), cr = Math.cos(roll.x), sr = Math.sin(roll.x), cp = Math.cos(pitch.x), sp = Math.sin(pitch.x);
  const mul = (a, b) => { const r = []; for (let c = 0; c < 3; c++) for (let w = 0; w < 3; w++) r.push(a[w] * b[c * 3] + a[3 + w] * b[c * 3 + 1] + a[6 + w] * b[c * 3 + 2]); return r; };
  R = mul(mul([cr, sr, 0, -sr, cr, 0, 0, 0, 1], [1, 0, 0, 0, cp, sp, 0, -sp, cp]), [cy, 0, -sy, 0, 1, 0, sy, 0, cy]);
  const C = [0, calm ? 0 : Math.sin(st.t * .8) * .022, 0], nl = [-slx.x, 1, -slz.x], q = Math.hypot(...nl), nw = nl.map(v => v / q), NL = [0, 1, 2].map(i => R[i * 3] * nw[0] + R[i * 3 + 1] * nw[1] + R[i * 3 + 2] * nw[2]);
  const mix = mixS.map(s => clamp(s.x, 0, 1.05)), CR = [S.CAU.x0, S.CAU.x1, S.CAU.z0, S.CAU.z1];
  const com = { uWall: wall, uMix: mix, uT: st.t % 1000, uC: C, uR: R, uNL: NL, uH: -.5 + Math.max(0, lay.fill.x) * .80, uFrac: [clamp(lay.oud.x, 0, 1) - (lay.oud.to ? 0 : .1), clamp(lay.fig.x, 0, 1) + (st.dials[0] ? 0 : .3), stir], uRip: rip, uL: S.LIGHT, uCR: CR, uDial: view.dials.flat(), uDR: view.dr, uInk: ink, uCam: view.cam, uEye: view.eye, uFov: view.fov, uVP: view.VP };
  // moving glass, moving light
  if (frame % (coarse ? 2 : 1) === 0 || dt === 0) { to(T.sha); use(P.shadow, com); quad(); to(T.cau); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.colorMask(true, true, true, false); use(P.caustic, com); gl.bindVertexArray(vaoG); gl.drawElements(gl.TRIANGLES, nG, gl.UNSIGNED_INT, 0); gl.disable(gl.BLEND); gl.colorMask(true, true, true, true); }
  if (!calm && dt > 0) flow(Math.min(dt, .033));
  pass('heat', T.heat, { uS: T.heat, uK: Math.exp(-dt * .55) });
  // lettering
  const wt = clamp(340 - 270 * mix[0] + 640 * mix[2] + 60 * mix[1], 100, 900), key = wordShown + ':' + Math.round(wt / 6); if (key !== typeKey) { typeKey = key; drawWord(wordShown, wt); }
  gl.bindFramebuffer(gl.FRAMEBUFFER, T.back.ms); gl.viewport(0, 0, W, H); gl.clear(gl.DEPTH_BUFFER_BIT); gl.depthMask(false);
  use(P.back, { ...com, uRes: [W, H], uGlassUV: view.bottle, uCau: T.cau, uSha: T.sha, uType: T.type, uDye: T.dye, uHeat: T.heat, uClear: calm ? 1 : 0, uAng: ang.map(a => a.x), uTypeOn: wordOn * (1 - .88 * ss(.1, .8, fog.level) * ss(.2, 1.2, fog.t)), uTR: placeWord() }); quad(); gl.depthMask(true);
  gl.enable(gl.DEPTH_TEST); gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); gl.bindVertexArray(vaoD);
  view.dials.forEach((p, i) => { use(P.dial, { ...com, uPos: p, uRot: (ang[i].x - 5) * .47124, uCau: T.cau, uAcc: [1, 1, 1], uHot: grab === i ? 1 : 0 }); gl.drawElements(gl.TRIANGLES, nD, gl.UNSIGNED_INT, 0); }); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.back.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.back.fb); gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindTexture(gl.TEXTURE_2D, T.back.tex); gl.generateMipmap(gl.TEXTURE_2D);
  const jt = calm && dt > 0 ? [0, 0] : [((frame * .7549) % 1 - .5) / W, ((frame * .5698) % 1 - .5) / H]; to(T.raw); use(P.bottle, { ...com, uJit: jt, uBack: T.back, uLabel: T.label, uPress: press.x, uCap: cap.x, uLab: lab.x }); quad();
  pass('steady', T.scene, { uNow: T.raw, uWas: T.scene, uK: T.fresh ? 1 : clamp(.16 + Math.abs(yaw.v) * .35, 0, .6) }); T.fresh = 0;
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
const uvOf = e => [e.clientX / innerWidth, 1 - e.clientY / innerHeight]; let ptr = null, grab = -1;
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
  if (!quiet) { A.tick(i, v > was); navigator.vibrate?.(7); } A.tone(mood(st.dials)); words(); save(); busy = performance.now(); if (T.notes && !st.fogged) st.renote = true;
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
const noz = $('#nozzle button');
const down = () => { if (holding) return; if (st.bottled) { uncork(); return; } holding = true; charge = .2; press.to = 1; A.press(); noz.classList.add('on'); busy = performance.now(); };
const release = () => { if (!holding) return; holding = false; press.to = 0; noz.classList.remove('on'); spray(charge); charge = 0; };
noz.addEventListener('pointerdown', e => { if (e.button) return; e.preventDefault(); noz.setPointerCapture(e.pointerId); down(); }); noz.addEventListener('pointerup', release); noz.addEventListener('pointercancel', release); noz.addEventListener('contextmenu', e => e.preventDefault());
noz.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); down(); } }); noz.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); release(); } }); noz.addEventListener('blur', release);
function spray(p) {
  A.hiss(p); navigator.vibrate?.(18); st.sprayed = true; root.classList.add('sprayed'); say(`The glass has misted over. Notes underneath: ${HIDDEN[st.lead].join(', ')}.`); if (!gl || !T.fog) { flatNotes(); return; }
  if (st.renote) { drawNotes(); st.renote = false; } Object.assign(fog, { t: 0, front: 0, power: .62 + .5 * p, level: 1, cells: new Set(), clear: false, from: [...view.nozzle] }); drips = []; slz.v += .7 * p;
  if (!calm) for (let i = 0; i < 9; i++) { const a = i / 9 * 6.283; splat(fog.from[0], fog.from[1], fog.from[0] + Math.cos(a) * .05 / asp, fog.from[1] + Math.sin(a) * .05, Math.cos(a) * 1.6 * p, Math.sin(a) * 1.6 * p, .05, pigment(.02 * p), .03); }
}
$('#clear').addEventListener('click', () => { fog.clear = true; });
function flatNotes() { const e = $('#flatnotes'); e.textContent = HIDDEN[st.lead].join(', '); }

// bottling
const go = $('#go'), near = $('#near');
function uncork() { st.bottled = false; st.clacked = false; words(); }
go.addEventListener('click', () => { if (st.bottled) { uncork(); return; } if (!st.dials.some(Boolean)) return; if (gl && T.label) drawLabel(); st.bottled = true; st.clacked = false; fog.clear = true; const f = formula(st.dials).map(n => `${n.name} ${n.pct}%`).join(', '); say(`Bottled. ${f}.`); words(); });
near.addEventListener('click', () => { const s = closest(st.dials); if (st.bottled) uncork(); s.dials.forEach((v, i) => setTimeout(() => { let k = 0; const f = () => { const d = v - st.dials[i]; if (d && k++ < 12) { setDial(i, st.dials[i] + Math.sign(d)); setTimeout(f, 55); } }; f(); }, i * 130)); st.sig = s; words(); setTimeout(() => { st.sig = s; words(); }, 1300); });
if (matchMedia('(hover: hover)').matches) for (const b of [go]) { const x = new Spring(0, 170, 13), y = new Spring(0, 170, 13); let run = false; const f = () => { x.step(1 / 60); y.step(1 / 60); b.style.translate = `${x.x}px ${y.x}px`; if (x.still && y.still) run = false; else requestAnimationFrame(f); }; // leans towards the cursor
  addEventListener('pointermove', e => { if (calm) return; const r = b.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2 + x.x, dy = e.clientY - r.top - r.height / 2 + y.x, n = Math.hypot(dx, dy) < 150; x.to = n ? dx * .16 : 0; y.to = n ? dy * .22 : 0; if (!run && !(x.still && y.still)) { run = true; requestAnimationFrame(f); } }, { passive: true }); }

let sayT; const say = s => { clearTimeout(sayT); sayT = setTimeout(() => { $('#live').textContent = s; }, 250); };
function words() {
  root.classList.toggle('bottled', st.bottled);
  const p = percents(st.dials), any = st.dials.some(Boolean); document.querySelectorAll('.dial').forEach((el, i) => { el.querySelector('output').textContent = p[i] + '%'; const s = el.querySelector('[role=slider]'); s.setAttribute('aria-valuenow', st.dials[i]); s.style.setProperty('--a', (st.dials[i] - 5) * 27 + 'deg'); s.setAttribute('aria-valuetext', `${st.dials[i]} of ${MAX}, ${p[i]} percent of the blend`); });
  go.textContent = st.bottled ? 'Open it again' : 'Bottle this blend'; go.disabled = !any; near.disabled = !any; const s = st.sig && st.sig.dials.every((v, i) => v === st.dials[i]) ? st.sig : null; if (!s && st.sig && !words.w) st.sig = null;
  $('#sig').textContent = !any ? 'Turn a dial to start pouring.' : s ? `${s.name}. ${s.line}` : st.bottled ? 'Your blend is capped and labelled.' : ''; near.hidden = !!s; $('h1 span').textContent = any ? `, ${NOTES[st.lead].name} leading` : '';
  const f = $('#flask'); const m = p; f.style.background = `linear-gradient(0deg,#5a2c10 0 ${m[2]}%,#6fae3c ${m[2]}% ${m[2] + m[1]}%,#f2e04a ${m[2] + m[1]}% 100%)`; $('#flatword').textContent = any ? NOTES[st.lead].word : '';
}

const snd = $('#sound'); snd.addEventListener('click', async () => { const was = snd.getAttribute('aria-pressed') === 'true'; if (was) A.stop(); else { try { await A.start(); A.tone(mood(st.dials)); A.tick(1, true); } catch { return; } } snd.setAttribute('aria-pressed', String(!was)); snd.textContent = was ? 'Sound off' : 'Sound on'; });

// ---------------------------------------------------------------- the clock
const perf = Q.has('perf') && document.body.appendChild(Object.assign(document.createElement('pre'), { id: 'perf' })); let acc = [], hold = Q.has('hold'), coolQ = 0, slow = 0;
function tickLoop(now) {
  requestAnimationFrame(tickLoop); if (hold || !ready || document.hidden) { last = now; return; }
  const idle = now - busy > 12000 && fog.level <= 0 && !st.bottled; if (now - last < (+Q.get('gap') || (idle ? 30 : 7))) return; // at rest it only needs half the frames
  const real = now - last; last = now; const dt = Math.min(real / 1000, .05); mist(dt); update(dt); draw(dt);
  if (!idle && real < 250) { acc.push(real); if (acc.length >= 50) { const a = acc.reduce((p, c) => p + c) / acc.length, w = Math.max(...acc); acc = []; if (perf) { const e = gl.getExtension('WEBGL_debug_renderer_info'); perf.textContent = `${(1000 / a).toFixed(0)} fps, slowest ${w.toFixed(0)} ms, quality ${qual.toFixed(2)}, ${W}x${H}\n${e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : ''}`; }
    if (Q.has('q')) return; if (a > 21 && qual > .45) { slow++; if (a > 30 || slow > 1) { qual = Math.max(.45, qual * (a > 34 ? .72 : .85)); coolQ = now + 120000; slow = 0; resize(); } } else { slow = 0; if (a < 17.2 && qual < 1 && now > coolQ) { qual = Math.min(1, qual * 1.12); coolQ = now + 40000; resize(); } } } }
}
document.addEventListener('visibilitychange', () => { A.pause(document.hidden); last = performance.now(); if (document.hidden) release(); acc = []; });
let rz; addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { layout(); if (gl && hold) draw(0); }, 120); });
cv.addEventListener('webglcontextlost', e => { e.preventDefault(); ready = false; }); cv.addEventListener('webglcontextrestored', () => { W = H = 0; boot(); });
addEventListener('pageshow', e => { if (e.persisted && gl?.isContextLost()) location.reload(); });
async function boot() {
  words(); await Promise.race([Promise.allSettled([document.fonts.load('40px LabSerif'), document.fonts.load('500 20px Hanken')]), new Promise(r => setTimeout(r, 2500))]);
  if (!gl || !okFloat) { layout(); root.classList.add('ready'); return; }
  try { initGL(); drawWord(st.lead, 200); layout(); drawLabel(); update(0); draw(0); ready = true; busy = last = performance.now(); root.classList.add('ready'); }
  catch (e) { console.error(e); root.classList.add('flat', 'ready'); }
}
window.__lab = { st, fog, run(n, dt = 1 / 30) { for (let i = 0; i < n; i++) { mist(dt); update(dt); draw(dt); } gl.finish(); }, step(s, n = Math.ceil(s * 30)) { for (let i = 0; i < n; i++) { mist(s / n); update(s / n); if (gl) { flow(s / n); pass('heat', T.heat, { uS: T.heat, uK: Math.exp(-s / n * .55) }); } if (fog.t < 60) { while (wipes.length) { const v = wipes.shift(); pass('fog', T.fog, { uS: T.fog, uFrom: [0, 0, 0, 0], uSeg: v.slice(0, 4), uRad: v[4], uDry: 0 }); } pass('fog', T.fog, { uS: T.fog, uFrom: [...fog.from, fog.front, fog.amt], uSeg: [0, 0, 0, 0], uRad: 0, uDry: fog.dry * s / n }); } } }, draw() { for (let i = 0; i < 7; i++) draw(0); gl.finish(); }, setDial, spray, yaw, slx, press, cap, wipe(a) { for (let i = 1; i < a.length; i++) { wipes.push([...a[i - 1], ...a[i], .05]); } } };
boot(); requestAnimationFrame(tickLoop);
