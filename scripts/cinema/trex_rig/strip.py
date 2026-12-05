# Drop the metallic-roughness texture (the hide's roughness is set in trex.js): one map fewer on the GPU.
import bpy, sys
a = sys.argv[sys.argv.index('--') + 1:]
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=a[0])
for m in bpy.data.materials:
    if not m.use_nodes: continue
    bsdf = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    if not bsdf: continue
    for k in ('Metallic', 'Roughness'):
        for l in list(bsdf.inputs[k].links): m.node_tree.links.remove(l)
    bsdf.inputs['Metallic'].default_value = 0.0
    bsdf.inputs['Roughness'].default_value = 0.6
    print('MAT', m.name, [n.image.name for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.outputs[0].links])
bpy.ops.export_scene.gltf(filepath=a[1], export_format='GLB')
