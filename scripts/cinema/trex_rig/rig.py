# blender -b --factory-startup --python rig.py -- <in.glb> <out_raw.glb>
# Rigs the Meshy T. rex: metres (12.3 m long), ground at z 0, the hip joint over the origin; an armature at the
# model's own (mid-stride) pose with the bone names trex.js drives; heat weights; the lower jaw rigid on the jaw,
# the skull and the upper teeth rigid on the head.
import bpy, sys, mathutils, mathutils.kdtree, numpy as np
a = sys.argv[sys.argv.index('--') + 1:]
SRC, OUT = a[0], a[1]
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=SRC)
mesh = [o for o in bpy.data.objects if o.type == 'MESH'][0]
for o in list(bpy.data.objects):
    if o is not mesh and o.type != 'MESH': bpy.data.objects.remove(o, do_unlink=True)
mesh.parent = None

S = 6.47
OFF = mathutils.Vector((0, 0.11, 0.387))
def T(x, y, z): return (mathutils.Vector((x, y, z)) + OFF) * S

# bake the transform into the mesh
mw = mesh.matrix_world.copy()
me = mesh.data
me.transform(mathutils.Matrix.Translation(OFF * S) @ mathutils.Matrix.Scale(S, 4) @ mw)
mesh.matrix_world = mathutils.Matrix.Identity(4)

# ---- the armature, at the model's pose (normalized coords, then T)
J = {}
def j(n, x, y, z): J[n] = T(x, y, z)
# body chain
j('root', 0, -0.10, 0.11); j('spine', 0, -0.22, 0.12); j('chest', 0, -0.34, 0.13)
j('neck0', 0, -0.45, 0.16); j('neck1', 0, -0.52, 0.20); j('neck2', 0, -0.58, 0.235); j('head', 0, -0.625, 0.255); j('snout', 0, -0.95, 0.21)
j('hinge', 0, -0.645, 0.245); j('chin', 0, -0.94, 0.165)
for i, (y, z) in enumerate([(0.02, 0.14), (0.14, 0.125), (0.26, 0.124), (0.38, 0.125), (0.50, 0.135), (0.62, 0.15), (0.74, 0.158), (0.84, 0.135), (0.94, 0.10)]):
    j('t%d' % i, 0, y, z)
# legs: hip, knee, ankle, ball, tip, tip end
legs = {'L': [(0.085, -0.11, 0.06), (0.09, -0.14, -0.14), (0.10, -0.235, -0.29), (0.105, -0.29, -0.35), (0.108, -0.33, -0.378), (0.108, -0.35, -0.384)],
        'R': [(-0.085, -0.11, 0.06), (-0.09, -0.03, -0.10), (-0.075, 0.095, -0.24), (-0.075, 0.085, -0.352), (-0.08, -0.04, -0.375), (-0.08, -0.06, -0.38)]}
arms = {s: [(sx * 0.1, -0.434, 0.084), (sx * 0.105, -0.405, 0.03), (sx * 0.1, -0.434, -0.016), (sx * 0.098, -0.455, -0.066), (sx * 0.098, -0.462, -0.078)] for s, sx in (('L', 1), ('R', -1))}

arm_data = bpy.data.armatures.new('rig')
arm = bpy.data.objects.new('rig', arm_data)
bpy.context.scene.collection.objects.link(arm)
bpy.context.view_layer.objects.active = arm
bpy.ops.object.mode_set(mode='EDIT')
eb = arm_data.edit_bones
def bone(name, h, t, parent=None):
    b = eb.new(name); b.head = h; b.tail = t; b.roll = 0
    if parent: b.parent = eb[parent]
    return b
bone('root', J['root'], J['spine'])
prev = 'root'
for i in range(8):
    bone('tail%d' % i, J['t%d' % i], J['t%d' % (i + 1)], prev); prev = 'tail%d' % i
bone('spine', J['spine'], J['chest'], 'root')
bone('chest', J['chest'], J['neck0'], 'spine')
bone('neck0', J['neck0'], J['neck1'], 'chest')
bone('neck1', J['neck1'], J['neck2'], 'neck0')
bone('neck2', J['neck2'], J['head'], 'neck1')
bone('head', J['head'], J['snout'], 'neck2')
bone('jaw', J['hinge'], J['chin'], 'head')
for s, pts in legs.items():
    P = [T(*p) for p in pts]
    bone('thigh' + s, P[0], P[1], 'root'); bone('shin' + s, P[1], P[2], 'thigh' + s); bone('meta' + s, P[2], P[3], 'shin' + s)
    bone('toe' + s, P[3], P[4], 'meta' + s); bone('tip' + s, P[4], P[5], 'toe' + s)
for s, pts in arms.items():
    P = [T(*p) for p in pts]
    bone('arm' + s, P[0], P[1], 'chest'); bone('fore' + s, P[1], P[2], 'arm' + s); bone('hand' + s, P[2], P[3], 'fore' + s); bone('finger' + s, P[3], P[4], 'hand' + s)
bpy.ops.object.mode_set(mode='OBJECT')

# ---- heat weights
bpy.ops.object.select_all(action='DESELECT')
mesh.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('PARENTED', [g.name for g in mesh.vertex_groups][:5], len(mesh.vertex_groups))

# ---- the jaw, the skull and the teeth
vg = {g.name: g for g in mesh.vertex_groups}
gname0 = {g.index: g.name for g in mesh.vertex_groups}
n = len(me.vertices)
co = np.array([v.co for v in me.vertices]) / S - np.array(OFF)  # back to normalized coords for the tests
# base colour brightness per vertex (the teeth are pale)
img = None
for node in me.materials[0].node_tree.nodes:
    if node.type == 'TEX_IMAGE' and node.outputs[0].links and node.outputs[0].links[0].to_socket.name == 'Base Color': img = node.image
lum = np.zeros(n)
if img:
    W, H = img.size
    px = np.array(img.pixels[:]).reshape(H, W, 4)
    uvl = me.uv_layers.active.data
    for poly in me.polygons:
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index
            u, v = uvl[li].uv
            c = px[min(H - 1, max(0, int(v * H))), min(W - 1, max(0, int(u * W)))]
            lum[vi] = max(lum[vi], 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2])
ys = np.array([-0.97, -0.81, -0.74, -0.644, -0.58]); zs = np.array([0.18, 0.20, 0.218, 0.254, 0.27])
line = np.interp(co[:, 1], ys, zs)
y, z = co[:, 1], co[:, 2]
inHead = y < -0.6
teeth = inHead & (lum > 0.42) & (z > line - 0.065) & (z < line + 0.012)
jawv = inHead & (z < line - 0.004) & ~teeth & (y < -0.635)
skull = inHead & ~jawv & (y < -0.665)
throat = (y >= -0.64) & (y < -0.55) & (z < 0.19)
print('TEETH', int(teeth.sum()), 'JAW', int(jawv.sum()), 'SKULL', int(skull.sum()), 'THROAT', int(throat.sum()))
allg = list(mesh.vertex_groups)
gidx = {g.name: g.index for g in mesh.vertex_groups}
x = co[:, 0]
def seg_dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + np.outer(t, ab)), axis=1)
# where a limb's weight leaks onto the body (the back over the hips, the chest), hand it to the body's bone
moved = 0
for side, sx in (('L', 1), ('R', -1)):
    L = [np.array(p) for p in legs[side]]
    dleg = np.min([seg_dist(co, L[k], L[k + 1]) for k in range(len(L) - 1)], axis=0)
    A = [np.array(p) for p in arms[side]]
    darm = np.min([seg_dist(co, A[k], A[k + 1]) for k in range(len(A) - 1)], axis=0)
    for i in range(n):
        v = me.vertices[i]
        for g in list(v.groups):
            name = gname0[g.group]
            leak = (name.startswith('thigh') and name.endswith(side) and (z[i] > 0.1 or x[i] * sx < 0.015 or dleg[i] > 0.16)) or                    (name[:-1] in ('arm', 'fore', 'hand', 'finger') and name.endswith(side) and darm[i] > 0.045)
            if leak and g.weight > 0:
                w = g.weight; g.weight = 0.0
                vg['root' if name.startswith('thigh') else 'chest'].add([i], w, 'ADD'); moved += 1
print('LEAKS MOVED', moved)
# smooth every group, so no weight changes sharply between neighbours (a sharp step tears the skin when posed)
G = len(allg)
Wt = np.zeros((n, G))
for v in me.vertices:
    for g in v.groups: Wt[v.index, g.group] = g.weight
E = np.array([e.vertices[:] for e in me.edges])
deg = np.bincount(E.ravel(), minlength=n).astype(float)[:, None]
for _ in range(10):
    acc = np.zeros_like(Wt)
    np.add.at(acc, E[:, 0], Wt[E[:, 1]]); np.add.at(acc, E[:, 1], Wt[E[:, 0]])
    Wt = 0.5 * Wt + 0.5 * acc / np.maximum(deg, 1)
# keep the four largest, normalized
top = np.argsort(-Wt, axis=1)[:, :4]
for i in range(n):
    ws = Wt[i, top[i]]; tot = ws.sum()
    for g in allg:
        try: g.remove([i])
        except RuntimeError: pass
    for gi, w in zip(top[i], ws):
        if w > 1e-3 and tot > 0: allg[gi].add([i], float(w / tot), 'REPLACE')
print('SMOOTHED')
def setonly(i, name, w=1.0):
    for g in allg:
        try: g.remove([i])
        except RuntimeError: pass
    vg[name].add([i], w, 'REPLACE')
for i in np.where(jawv)[0]: setonly(int(i), 'jaw')
for i in np.where(skull | teeth)[0]: setonly(int(i), 'head')
for i in np.where(throat)[0]:
    w = float(np.clip((-0.56 - y[i]) / 0.08, 0, 1)) * 0.6
    if w > 0: vg['jaw'].add([int(i)], w, 'ADD')
# normalize
for v in me.vertices:
    tot = sum(g.weight for g in v.groups)
    if tot > 0:
        for g in v.groups: g.weight /= tot
# check: vertices with no weight
# the few the heat solve left out: their nearest weighted neighbour's weights
kd = mathutils.kdtree.KDTree(n)
for v in me.vertices:
    if v.groups: kd.insert(v.co, v.index)
kd.balance()
gname = {g.index: g.name for g in mesh.vertex_groups}
fixed = 0
for v in me.vertices:
    if v.groups: continue
    _, src, _ = kd.find(v.co)
    for g in me.vertices[src].groups: vg[gname[g.group]].add([v.index], g.weight, 'REPLACE')
    fixed += 1
print('UNWEIGHTED fixed', fixed)

# the seams: glTF splits a vertex where its UVs differ; its copies must move together, or the skin cracks open there
from collections import defaultdict
pos = defaultdict(list)
for v in me.vertices: pos[(round(v.co.x, 4), round(v.co.y, 4), round(v.co.z, 4))].append(v.index)
welded = 0
for ids in pos.values():
    if len(ids) < 2: continue
    acc = defaultdict(float)
    for i in ids:
        for g in me.vertices[i].groups: acc[g.group] += g.weight / len(ids)
    best = sorted(acc.items(), key=lambda kv: -kv[1])[:4]; tot = sum(w for _, w in best)
    for i in ids:
        for g in allg:
            try: g.remove([i])
            except RuntimeError: pass
        for gi, w in best: allg[gi].add([i], w / tot, 'REPLACE')
    welded += 1
print('SEAMS WELDED', welded)
import bmesh
bm = bmesh.new(); bm.from_mesh(me)
bm.verts.ensure_lookup_table()
J_ = set(int(i) for i in np.where(jawv)[0])
cut = [f for f in bm.faces if len({v.index in J_ for v in f.verts}) == 2 and all(co[v.index][1] < -0.62 for v in f.verts)]
# the lips are no longer cut: a cut leaves a ragged hole even shut, and trex.js keeps the jaw nearly closed
print('LIP faces kept', len(cut))
bm.to_mesh(me); bm.free()
# (no lining: the lips are uncut and the jaw only parts a little)
bpy.ops.object.select_all(action='DESELECT')

bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_animations=False, export_skins=True)
print('RIGGED', OUT)
