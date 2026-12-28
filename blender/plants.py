"""Shapes for the raw materials, built as dense meshes with colour painted per point.
Each maker returns verts (n,3), tris (m,3), colour (n,3) in sRGB 0..1, gloss (n,)."""
import numpy as np
rng = np.random.default_rng(7)
_T = rng.random((64, 64, 64))
def vn(p):
    i = np.floor(p).astype(int); f = p - i; f = f*f*(3-2*f); o = 0
    for a in (0, 1):
        for b in (0, 1):
            for c in (0, 1):
                w = (f[..., 0] if a else 1-f[..., 0])*(f[..., 1] if b else 1-f[..., 1])*(f[..., 2] if c else 1-f[..., 2])
                o = o + w*_T[(i[..., 0]+a) % 64, (i[..., 1]+b) % 64, (i[..., 2]+c) % 64]
    return o
def fbm(p, n=4):
    s = 0; a = .5
    for _ in range(n): s = s+a*vn(p); p = p*2.03+7.1; a *= .5
    return s
_J = rng.random((64, 64, 64, 3))
def cell(p):
    """distance to nearest and second nearest scattered point, and a random value for the cell"""
    i = np.floor(p).astype(int); f = p-i; d1 = np.full(p.shape[:-1], 9.); d2 = d1.copy(); r = d1.copy()
    for a in (-1, 0, 1):
        for b in (-1, 0, 1):
            for c in (-1, 0, 1):
                k = (i+[a, b, c]) % 64; q = _J[k[..., 0], k[..., 1], k[..., 2]]; d = np.linalg.norm(q+[a, b, c]-f, axis=-1)
                m = d < d1; d2 = np.where(m, d1, np.minimum(d2, d)); r = np.where(m, q[..., 0], r); d1 = np.where(m, d, d1)
    return d1, d2, r
def mix(a, b, t): t = np.clip(t, 0, 1)[..., None]; return np.asarray(a)*(1-t)+np.asarray(b)*t
def ss(a, b, x): x = np.clip((x-a)/(b-a), 0, 1); return x*x*(3-2*x)
def hexc(h): return np.array([int(h[i:i+2], 16)/255 for i in (0, 2, 4)])
def grid(nu, nv, wrap):
    j = np.arange(nv if wrap else nv-1); i = np.arange(nu-1); I, J = np.meshgrid(i, j, indexing='ij'); a = I*nv+J; b = I*nv+(J+1) % nv; c = a+nv; d = b+nv
    return np.concatenate([np.stack([a, c, b], -1).reshape(-1, 3), np.stack([b, c, d], -1).reshape(-1, 3)])
def join(parts):
    V, T, C, G = [], [], [], []; o = 0
    for v, t, c, g in parts: V.append(v); T.append(t+o); C.append(c); G.append(g); o += len(v)
    return np.concatenate(V), np.concatenate(T), np.concatenate(C), np.concatenate(G)

def peel():
    n, m = 420, 56; s = np.linspace(0, 1, n)
    ang = s*2*np.pi*2.15; R = .43-.13*s+.03*np.sin(s*9); y = (.5-s)*1.25+.05*np.sin(s*7)
    c = np.stack([np.cos(ang)*R, y, np.sin(ang)*R], -1); t = np.gradient(c, axis=0); t /= np.linalg.norm(t, axis=1)[:, None]
    out = np.stack([np.cos(ang), np.zeros(n), np.sin(ang)], -1); lean = .35*np.sin(s*6+1)
    wd = np.cross(t, out); wd /= np.linalg.norm(wd, axis=1)[:, None]; out = np.cross(wd, t); wd, out = wd*np.cos(lean)[:, None]+out*np.sin(lean)[:, None], out*np.cos(lean)[:, None]-wd*np.sin(lean)[:, None]
    w = .165*(ss(0, .10, s)*ss(1.0, .80, s))**.6*(1+.14*np.sin(s*23)+.08*np.sin(s*51))+.022
    a = np.arange(m)/m*2*np.pi; cx = np.sign(np.cos(a))*np.abs(np.cos(a))**.35; cy = np.sign(np.sin(a))*np.abs(np.sin(a))**.55
    th = .030*(.4+.6*ss(0, .1, s)*ss(1, .85, s))
    P = c[:, None]+wd[:, None]*(cx*w[:, None])[..., None]+out[:, None]*((cy*th[:, None])-(cx**2*.10*w[:, None]))[..., None]
    skin = ss(-.05, .35, cy)[None]*np.ones((n, 1)); q = P*1.0
    d1, _, _ = cell(q*17); pore = ss(.40, .10, d1); P = P+out[:, None]*((-.0105*pore*skin+.006*(fbm(q*20)-.5)*(1-skin)))[..., None]
    tone = fbm(q*2.2); sk = mix(hexc('d8c021'), hexc('9fae22'), ss(.35, .62, tone)); sk = mix(sk, hexc('a08a10'), pore*.45)
    pi = mix(hexc('f6f0dc'), hexc('e6dcb4'), fbm(q*14)*1.2-.3)
    col = mix(pi, sk, ss(.35, .75, skin)); gl = .25+.55*skin
    return P.reshape(-1, 3), grid(n, m, True), col.reshape(-1, 3), gl.reshape(-1)

def leaf():
    n, m = 230, 84; th = np.linspace(-2.72, 2.72, n); r = np.linspace(0, 1, m)
    tips = np.array([-2.0, -1.02, 0, 1.02, 2.0]); ln = np.array([.56, .86, 1.0, .84, .58]); wd = np.array([.36, .30, .30, .30, .36])
    R = .30+np.max([l*np.exp(-np.abs((th-t)/w)**2.6)*.72 for t, l, w in zip(tips, ln, wd)], axis=0); R *= 1+.022*np.sin(th*46)+.015*np.sin(th*83)
    T, S = np.meshgrid(th, r, indexing='ij'); rr = S*R[:, None]; x = np.sin(T)*rr; y = np.cos(T)*rr
    vein = np.zeros_like(x); sec = np.zeros_like(x)
    for t, l in zip(tips, ln):
        dx, dy = np.sin(t), np.cos(t); al = x*dx+y*dy; pr = x*dy-y*dx; near = np.abs(T-t) < .52
        vein = np.maximum(vein, np.where(al > 0, np.exp(-(pr/(.016*(1.15-al)))**2), 0)); br = np.abs(((al-np.abs(pr)*.75)*11) % 1-.5)
        sec = np.maximum(sec, np.where(near & (al > 0), np.exp(-((.5-br)/.075)**2)*.8, 0))
    net = ss(.10, .0, cell(np.stack([x*24, y*24, x*0], -1))[1]-cell(np.stack([x*24, y*24, x*0], -1))[0])
    q = np.stack([x, y, x*0], -1); z = -.30*x**2+.16*np.sin(y*3.1+.7)-.10*np.abs(x)*np.cos(y*4)+.20*(fbm(q*2.6+3)-.5)+.05*(fbm(q*7)-.5)+.09*S**3*np.sin(T*7+1)
    z = z-.018*vein-.007*sec+.004*net*-1
    cu = 1.05*y; P = np.stack([x*(1-.12*S), np.sin(cu)/1.05, z+(1-np.cos(cu))/1.05*.75], -1)
    col = mix(hexc('3d6a24'), hexc('5c8a2c'), fbm(q*3+9)*1.5-.35); col = mix(col, hexc('a9c063'), np.clip(vein*.95+sec*.45+net*.10, 0, 1)); col = mix(col, hexc('8a8a35'), ss(.93, 1, S)*.6*fbm(q*9)); gl = .34+.12*fbm(q*20)
    a = np.linspace(0, 1, 20); b = np.arange(10)/10*2*np.pi; A, B = np.meshgrid(a, b, indexing='ij'); rad = .021-.004*A; st = np.stack([np.cos(B)*rad+.05*A**2, .02-A*.42, np.sin(B)*rad+z[n//2, 0]-.10*A**2-.01], -1)
    sc = mix(hexc('8fae52'), hexc('a49a55'), A)
    return join([(P.reshape(-1, 3), grid(n, m, False), col.reshape(-1, 3), gl.reshape(-1)), (st.reshape(-1, 3), grid(20, 10, True), sc.reshape(-1, 3), np.full(200, .4))])

def cedar():
    n, m = 230, 120; s = np.linspace(-1, 1, n); a = np.arange(m)/m*2*np.pi; S, A = np.meshgrid(s, a, indexing='ij'); k = .42
    cx = np.sign(np.cos(a))*np.abs(np.cos(a))**k*.215; cz = np.sign(np.sin(a))*np.abs(np.sin(a))**k*.105
    X = np.broadcast_to(cx, S.shape).copy(); Z = np.broadcast_to(cz, S.shape).copy()
    fib = fbm(np.stack([X*42, S*.7, Z*42], -1), 3); cap = np.clip((np.abs(S)-.86)/.14, 0, 1); shr = np.sqrt(np.clip(1-cap**1.6, 0, 1)); X *= shr; Z *= shr
    fe = fbm(np.stack([X*30+5, S*0+np.sign(S)*3, Z*30], -1), 3); Y = np.clip(S, -.86, .86)*.80+np.sign(S)*cap*(.02+.42*(fe-.32)); taper = 1-.28*ss(-.1, 1, S)+.05*np.sin(S*5)
    X = X*taper+.06*np.sin(S*1.6); Z = Z*taper*(1+.2*np.sin(S*3+1)); P = np.stack([X, Y, Z], -1); nrm = np.stack([np.cos(A), 0*A, np.sin(A)*1.6], -1); nrm /= np.linalg.norm(nrm, axis=-1)[..., None]
    ch = ss(-.05, .42, Y/.8+.7*(fbm(P*4)-.45)); d1, d2, r = cell(P*np.array([11, 7.5, 11])+2.3); crack = ss(.13, .0, d2-d1)
    P = P+nrm*((-.018*np.abs(fib-.5)*2*(1-ch)-.030*crack*ch+.012*(r-.5)*ch+.012*(fbm(P*9)-.5)))[..., None]
    ring = .5+.5*np.sin((X*1.0+Z*.6)*95+fbm(np.stack([X*6, S*1.2, Z*6], -1))*9); w = mix(hexc('b88355'), hexc('8c5233'), ring*.9+fib*.5-.2); w = mix(w, hexc('d9b48c'), ss(.52, .66, fib)*.75); w = mix(w, hexc('5a2f1c'), ss(.40, .28, fib)*.8)
    c = mix(hexc('231d1b'), hexc('5b5350'), ss(.45, .8, fbm(P*34))*.55); c = mix(c, hexc('0a0807'), crack); col = mix(w, hexc('3a1c10'), ss(.0, .5, ch)); col = mix(col, c, ss(.35, .75, ch)); gl = .18+.28*ch*(1-crack)*(r > .4)
    return P.reshape(-1, 3), grid(n, m, True), col.reshape(-1, 3), gl.reshape(-1)

def blob(n, m, f):
    u = np.linspace(.004, np.pi-.004, n); v = np.arange(m)/m*2*np.pi; U, V = np.meshgrid(u, v, indexing='ij'); d = np.stack([np.sin(U)*np.cos(V), np.cos(U), np.sin(U)*np.sin(V)], -1); return f(d, U, V), grid(n, m, True)[:, [0, 2, 1]]
def rot(a, b, c):
    f = lambda i, j, t: np.array([[np.cos(t) if x == y == i or x == y == j else (-np.sin(t) if (x, y) == (i, j) else np.sin(t) if (x, y) == (j, i) else float(x == y)) for y in range(3)] for x in range(3)]); return f(0, 1, a)@f(1, 2, b)@f(0, 2, c)
def cardamom():
    parts = []
    # husk: an open shell, split down one seam, walked outside then back along the inside
    n, m = 130, 104; u = np.linspace(.03, np.pi-.03, n); k = np.arange(m)/m; side = np.where(k < .5, k*2, 2-k*2); inn = ss(.485, .515, k)*ss(1.0, .985, k)
    U, SI = np.meshgrid(u, side, indexing='ij'); IN = np.broadcast_to(inn, U.shape); gap = 1.02*np.sin(U)**1.5*(.75+.25*np.cos(U*2+.5))+.02
    V = gap+(2*np.pi-2*gap)*SI; prof = np.sin(U)**.72; rr = .27*prof*(1+.10*np.cos(3*V+.4)); rib = np.cos(V*17+np.sin(U*3)*.4); rr = rr+.0075*rib*prof*(1-IN)-.022*IN*prof
    flare = .055*np.exp(-((SI*(1-SI))/.05))*np.sin(U)
    P = np.stack([np.cos(V)*(rr+flare), np.cos(U)*.60+.03*np.cos(U)**9, np.sin(V)*(rr+flare)], -1); q = P*1.; P += (fbm(q*9)-.5)[..., None]*.03*np.stack([np.cos(V), 0*V, np.sin(V)], -1)
    co = mix(hexc('a9a85a'), hexc('7f8f45'), fbm(q*5)*1.6-.4); co = mix(co, hexc('d3c98a'), ss(.2, 1, rib)*.55); co = mix(co, hexc('7a6233'), ss(.9, 1, np.abs(np.cos(U)))); co = mix(co, hexc('d9cba0'), IN); parts.append((P.reshape(-1, 3), grid(n, m, True)[:, [0, 2, 1]], co.reshape(-1, 3), np.where(IN > .5, .25, .38).reshape(-1)))
    def seed(o, s, R):
        def f(d, U, V):
            c = cell(d*3.1+o[0]*9)[0]; e = d*np.array([1, .78, .85]); return e*(1+.10*(c-.5))[..., None]
        p, t = blob(26, 30, f); c = cell(p*6.5+o[0]*7); cc = mix(hexc('4a3020'), hexc('1d120c'), ss(.0, .3, c[1]-c[0])*-1+1); cc = mix(cc, hexc('6d4b31'), fbm(p*8)*1.1-.35); parts.append((p.reshape(-1, 3)*s@R.T+o, t, cc.reshape(-1, 3), np.full(p.size//3, .45)))
    for i in range(11): y = .36-.073*i; seed(np.array([.075+.055*(-1)**i*(i % 3 != 0), y, .062*np.sin(i*2.4)]), .092+.012*np.sin(i*5), rot(i*1.3, i*.7, i*2.1))
    for o in ([.44, -.42, .16], [.36, .30, -.22], [.52, -.02, -.02]): seed(np.array(o), .085, rot(o[0]*9, o[1]*7, 1))
    return join(parts)

def moss():
    P, t = blob(40, 60, lambda d, U, V: d*np.array([.62, .34, .55])*(1+.55*(fbm(d*2.2+4)-.45))[..., None]); base = (P.reshape(-1, 3)*.93, t, np.broadcast_to(hexc('26300f'), (P.size//3, 3))*1., np.full(P.size//3, .1)); parts = [base]
    N = 3300; i = np.arange(N)+.5; ph = np.arccos(1-2*i/N); th = np.pi*(1+5**.5)*i; d = np.stack([np.sin(ph)*np.cos(th), np.cos(ph), np.sin(ph)*np.sin(th)], -1); o = d*np.array([.62, .34, .55])*(1+.55*(fbm(d*2.2+4)-.45))[:, None]*.92
    nn = d/np.array([.62, .34, .55]); nn /= np.linalg.norm(nn, axis=1)[:, None]; j = rng.normal(size=(N, 3))*.42+[0, .28, 0]; g = nn+j; g /= np.linalg.norm(g, axis=1)[:, None]; sd = np.cross(g, rng.normal(size=(N, 3))); sd /= np.linalg.norm(sd, axis=1)[:, None]; L = .050+.055*rng.random(N)*(.5+fbm(d*5)); W = .0085+.007*rng.random(N); bend = rng.normal(size=(N, 3))*.35
    V, C, T = [], [], []; pal = np.stack([hexc('5f7d1f'), hexc('86a02b'), hexc('3f5c1a'), hexc('a4b53d')]); cc = pal[rng.integers(0, 4, N)]*(.8+.3*rng.random((N, 1))); up = np.cross(g, sd)
    for z, wz, sh in ((0, .8, .45), (.4, 1.15, .75), (.75, .7, 1.), (1, .05, 1.18)):
        cen = o+g*(L*z)[:, None]+bend*(L*z*z*.5)[:, None]
        for sg in (-1, 0, 1): V.append(cen+sd*(W*wz*sg)[:, None]+up*(W*.5*(sg == 0)*wz)[:, None]); C.append(np.clip(cc*sh, 0, 1))
    for r in range(3):
        for c in range(2): a = (r*3+c)*N+np.arange(N); b = a+N; e = a+3*N; f = e+N; T += [np.stack([a, b, e], -1), np.stack([b, f, e], -1)]
    parts.append((np.concatenate(V), np.concatenate(T), np.concatenate(C), np.full(12*N, .42))); return join(parts)

def amber():
    def f(d, U, V):
        r = np.full(U.shape, .62)
        for k in range(22):
            a = rng.normal(size=3); a /= np.linalg.norm(a); c = d@a; h = .42+.13*rng.random(); r = np.minimum(r, np.where(c > .05, h/np.maximum(c, .05), 9)) if k else r
        r = r*(1+.030*(fbm(d*4)-.5)); s = cell(d*2.1)[0]; return d*np.array([1, .86, .82])*(r-.003*np.sin(s*22)*ss(.25, .6, s))[..., None]
    p, t = blob(120, 150, f); q = p*1.; cr = ss(.52, .74, fbm(q*4.4+11)); col = mix(hexc('d9821c'), hexc('a94a0c'), fbm(q*3)*1.7-.4); col = mix(col, hexc('6b5136'), cr*.75); return p.reshape(-1, 3), t, col.reshape(-1, 3), (.92-.75*cr).reshape(-1)
MAKE = dict(peel=peel, leaf=leaf, cedar=cedar, cardamom=cardamom, moss=moss, amber=amber)
