import bpy, sys, math, mathutils
a = sys.argv[sys.argv.index('--') + 1:]
for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
bpy.ops.import_scene.gltf(filepath=a[0])
arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
pb = arm.pose.bones
def rot(n, axis, deg):
    b = pb[n]; b.rotation_mode = 'XYZ'
    e = list(b.rotation_euler); e['XYZ'.index(axis)] += math.radians(deg); b.rotation_euler = e
scene = bpy.context.scene
scene.render.engine = 'BLENDER_WORKBENCH'; scene.render.resolution_x, scene.render.resolution_y = 1400, 800
scene.display.shading.light = 'STUDIO'; scene.display.shading.color_type = 'TEXTURE'; scene.render.image_settings.color_depth = '8'
cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = 13.5
cam = bpy.data.objects.new('cam', cd); scene.collection.objects.link(cam); scene.camera = cam
cam.location = (30, 0.5, 3.0); cam.rotation_euler = (math.radians(90), 0, math.radians(90))
out = a[1]
scene.render.filepath = out + 'rest.png'; bpy.ops.render.render(write_still=True)
# extremes: the jaw open, the neck down, the tail swung, the left leg up, the right arm moved
print([b.name for b in pb][:40])
for n, ax, d in [('jaw', 'X', 40), ('neck0', 'X', 25), ('neck1', 'X', 15), ('tail2', 'Z', 18), ('tail4', 'Z', 18), ('tail6', 'Z', 18), ('thighL', 'X', -35), ('shinL', 'X', 50), ('armR', 'X', 40)]:
    rot(n, ax, d)
bpy.context.view_layer.update()
scene.render.filepath = out + 'pose.png'; bpy.ops.render.render(write_still=True)
cd.ortho_scale = 4.0; cam.location = (30, -4.6, 4.2)
scene.render.filepath = out + 'pose_head.png'; bpy.ops.render.render(write_still=True)
cd.ortho_scale = 13.5; cam.location = (0.5, 0.5, 30); cam.rotation_euler = (0, 0, 0)
scene.render.filepath = out + 'pose_top.png'; bpy.ops.render.render(write_still=True)
