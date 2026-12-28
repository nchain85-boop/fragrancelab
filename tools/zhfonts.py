"""Cut the two Chinese fonts down to the characters the page uses, and bake outlines for the big words.
Usage: python tools/zhfonts.py FOLDER   (holds NotoSerifSC.ttf and NotoSansSC.ttf, the variable fonts from github.com/google/fonts)"""
import json, re, subprocess, sys
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
from fontTools import subset
d = sys.argv[1]; used = ''.join(sorted({c for c in open('src/zh.js', encoding='utf8').read() + '中文' if ord(c) > 0x2000}))
def cut(name, chars, axes=None):
    f = TTFont(f'{d}/{name}.ttf'); o = subset.Options(); o.layout_features = ['kern', 'locl']; o.flavor = 'woff2'; o.name_IDs = [0, 1, 2, 13, 14]
    s = subset.Subsetter(o); s.populate(text=chars); s.subset(f); return instantiateVariableFont(f, axes) if axes else f
f = cut('NotoSansSC', used, {'wght': (500, 600)}); f.flavor = 'woff2'; f.save('assets/zh-sans.woff2')
f = cut('NotoSerifSC', used, {'wght': 300}); f.flavor = 'woff2'; f.save('assets/zh-serif.woff2')
G = json.load(open('src/glyphs.json')); big = '柑橘无花果沉香'; ws = [200, 350, 500, 700, 900]; k = 1.9; up = -40  # 1000 units to 2000, a little small, dropped so the tallest strokes stay inside the box
for c in big: G['g'].pop(c, None)
for w in ws:
    g = instantiateVariableFont(cut('NotoSerifSC', big), {'wght': w}); gs = g.getGlyphSet(); cm = g.getBestCmap(); assert g['head'].unitsPerEm == 1000
    for c in dict.fromkeys(big):
        p = DecomposingRecordingPen(gs); gs[cm[ord(c)]].draw(p); cmds = ''; pts = []
        for op, a in p.value:
            if op == 'qCurveTo':
                a = list(a)
                if a[-1] is None: raise SystemExit('closed curve without a start point')
                for i in range(len(a) - 1): e = a[i + 1] if i == len(a) - 2 else ((a[i][0] + a[i + 1][0]) / 2, (a[i][1] + a[i + 1][1]) / 2); cmds += 'Q'; pts += [*a[i], *e]
            elif op in ('moveTo', 'lineTo'): cmds += op[0].upper(); pts += a[0]
            elif op == 'closePath': cmds += 'Z'
            else: raise SystemExit(op)
        e = G['g'].setdefault(c, {'c': cmds, 'p': [], 'a': []}); assert e['c'] == cmds, (c, w)
        e['p'].append([round(v * k + (up if i % 2 else 0)) for i, v in enumerate(pts)]); e['a'].append(round(gs[cm[ord(c)]].width * k))
json.dump(G, open('src/glyphs.json', 'w'), separators=(',', ':'), ensure_ascii=False); print(len(used), 'characters')
