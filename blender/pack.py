"""Join the baked shapes into ../assets/plants.bin.gz (points, then triangles) with a small index."""
import gzip, json, os
idx = {}; blob = b''
for n in ['peel', 'cardamom', 'leaf', 'moss', 'cedar', 'amber']:
    v = open(f'/tmp/pl/{n}.v', 'rb').read(); i = open(f'/tmp/pl/{n}.i', 'rb').read(); i += b'\0'*(-len(i) % 4)
    idx[n] = dict(v=len(blob), nv=len(v)//16, i=len(blob)+len(v), ni=os.path.getsize(f'/tmp/pl/{n}.i')//2); blob += v+i
os.makedirs('../assets', exist_ok=True); open('../assets/plants.bin.gz', 'wb').write(gzip.compress(blob, 9, mtime=0)); json.dump(idx, open('../src/plants.json', 'w')); print(len(blob), os.path.getsize('../assets/plants.bin.gz'))
