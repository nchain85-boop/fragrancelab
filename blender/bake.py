"""python bake.py NAME outdir : shape -> Cycles ambient occlusion on every point -> compact file + preview"""
import sys, json, numpy as np, bpy; sys.path.insert(0, '.'); import plants
name, out = sys.argv[1:3]; V, T, C, G = plants.MAKE[name]()
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 2
V = V-(V.max(0)+V.min(0))/2; V = V/np.linalg.norm(V, axis=1).max()
me = bpy.data.meshes.new(name); me.from_pydata((V*[1, -1, 1])[:, [0, 2, 1]].tolist(), [], T.tolist()); me.update(); ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); me.shade_smooth()
signed = np.einsum('ij,ij->', V[T[:, 0]], np.cross(V[T[:, 1]], V[T[:, 2]]))/6
ao = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = ao
mt = bpy.data.materials.new('m'); mt.use_nodes = True; ob.data.materials.append(mt); ob.select_set(True); bpy.context.view_layer.objects.active = ob
sc.world = bpy.data.worlds.new('w'); sc.cycles.samples = 48; sc.render.bake.target = 'VERTEX_COLORS'; bpy.ops.object.bake(type='AO'); a = np.empty(len(V)*4, 'f'); ao.data.foreach_get('color', a); A = np.clip(a.reshape(-1, 4)[:, 0], 0, 1)
N = np.zeros_like(V); f = np.cross(V[T[:, 1]]-V[T[:, 0]], V[T[:, 2]]-V[T[:, 0]]); [np.add.at(N, T[:, i], f) for i in range(3)]; N /= np.linalg.norm(N, axis=1)[:, None]+1e-12
# 16 bytes a point: position 16-bit x3, spare, normal 8-bit x3, gloss, colour 8-bit x3, occlusion
b = np.zeros(len(V), dtype=[('p', '<i2', 4), ('n', 'i1', 4), ('c', 'u1', 4)]); b['p'][:, :3] = np.round(V*32767); b['n'][:, :3] = np.round(N*127); b['n'][:, 3] = np.round(np.clip(G, 0, 1)*127); b['c'][:, :3] = np.round(np.clip(C, 0, 1)*255); b['c'][:, 3] = np.round(A*255)
open(f'{out}/{name}.v', 'wb').write(b.tobytes()); open(f'{out}/{name}.i', 'wb').write(T.astype('<u2').tobytes()); assert len(V) < 65536
print(name, len(V), len(T), 'volume %.3f' % signed, 'ao %.2f..%.2f mean %.2f' % (A.min(), A.max(), A.mean()))
# preview
cl = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT'); lin = np.where(C < .04045, C/12.92, ((np.clip(C, 0, 1)+.055)/1.055)**2.4); cl.data.foreach_set('color', np.c_[lin, np.ones(len(V))].astype('f').ravel())
nt = mt.node_tree; at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'col'; bs = nt.nodes['Principled BSDF']; nt.links.new(at.outputs[0], bs.inputs['Base Color']); bs.inputs['Roughness'].default_value = .42
sc.world.use_nodes = True; sc.world.node_tree.nodes['Background'].inputs[0].default_value = (1, 1, 1, 1); sc.world.node_tree.nodes['Background'].inputs[1].default_value = .7
l = bpy.data.lights.new('k', 'AREA'); l.energy = 260; l.size = 1.5; lo = bpy.data.objects.new('k', l); lo.location = (-2.5, -2.5, 3.5); lo.rotation_euler = (.75, 0, -.78); sc.collection.objects.link(lo)
cd = bpy.data.cameras.new('c'); cd.lens = 70; co = bpy.data.objects.new('c', cd); co.location = (0, -5, 0); co.rotation_euler = (np.pi/2, 0, 0); sc.collection.objects.link(co); sc.camera = co; sc.render.resolution_x = sc.render.resolution_y = 380; sc.cycles.samples = 20; sc.view_settings.view_transform = 'Standard'
for i, r in enumerate([(.35, 0, .4), (.1, .3, 1.9)]): ob.rotation_euler = r; sc.render.filepath = f'{out}/{name}-{i}.png'; bpy.ops.render.render(write_still=True)
