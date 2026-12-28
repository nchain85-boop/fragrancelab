"""Bake outline masters of the display letters so the page can blend weight smoothly."""
import json
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen
src='node_modules/@fontsource-variable/imbue/files/imbue-latin-standard-normal.woff2'
f=TTFont(src); print([(a.axisTag,a.minValue,a.defaultValue,a.maxValue) for a in f['fvar'].axes])
chars='ZestFigOud'; ws=[100,300,500,700,900]; out={'w':ws,'g':{}}
for w in ws:
    g=instantiateVariableFont(TTFont(src),{'wght':w,'opsz':100},overlap=False)
    gs=g.getGlyphSet(); cm=g.getBestCmap()
    out['upm']=g['head'].unitsPerEm
    for c in dict.fromkeys(chars):
        p=DecomposingRecordingPen(gs); gs[cm[ord(c)]].draw(p)
        cmds='';pts=[]
        for op,a in p.value:
            if op=='qCurveTo':
                a=list(a)
                for i in range(len(a)-1):
                    e=a[i+1] if i==len(a)-2 else ((a[i][0]+a[i+1][0])/2,(a[i][1]+a[i+1][1])/2)
                    cmds+='Q'; pts+=[*a[i],*e]
            elif op in('moveTo','lineTo'): cmds+=op[0].upper(); pts+=a[0]
            elif op=='closePath': cmds+='Z'
            else: raise SystemExit(op)
        e=out['g'].setdefault(c,{'c':cmds,'p':[],'a':[]})
        assert e['c']==cmds,(c,w)
        e['p'].append([round(x) for x in pts]); e['a'].append(gs[cm[ord(c)]].width)
json.dump(out,open('src/glyphs.json','w'),separators=(',',':'))
print(out['upm'],{c:e['a'] for c,e in out['g'].items()})
