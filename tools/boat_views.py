# Pictures of boat.glb from several sides, read back from the file so that they show what was really exported.
#   blender -b -P tools/boat_views.py -- [folder] [view ...]      default: shots/out/boat, all views
import math
import os
import sys
import addon_utils
import bpy
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
OUT = os.path.abspath(args[0]) if args else os.path.join(ROOT, 'shots', 'out', 'boat')

# name: eye, look at (axes of the game: x starboard, y up, bow at -z), lens in mm
VIEWS = {
    'chase': ((0, 2.4, 12.5), (0, 1.0, -3), 35),  # about what the player sees
    'aft_quarter': ((6, 3.6, 9), (0, 0.6, 0.6), 45),
    'fore_quarter': ((-6.5, 3.0, -9), (0, 0.7, 0), 45),
    'side': ((14, 0.9, 0), (0, 0.9, 0), 45),
    'bow': ((0, 1.2, -13), (0, 0.9, 0), 45),
    'top': ((0, 16, 0.01), (0, 0, 0), 45),
    'below': ((4.5, -3.2, 8.5), (0, -0.2, 1.2), 45),
    'stern_gear': ((1.9, -0.9, 6.2), (0, -0.55, 3.9), 50),
    'deck': ((2.6, 2.6, 6.6), (0, 0.5, 2.4), 40),
    'roof': ((-2.8, 3.8, -3.2), (0, 2.3, 0.4), 45),
}

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, 'boat.glb'))
scene = bpy.context.scene
addon_utils.enable('cycles')  # on the processor, so that it also runs where there is no GPU
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples, scene.cycles.use_denoising = 48, True
scene.render.resolution_x, scene.render.resolution_y = 1280, 800
scene.view_settings.view_transform = 'Standard'  # as in the game: no film look

world = bpy.data.worlds.new('sky')
scene.world = world
world.use_nodes = True
back = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
back.inputs['Color'].default_value = (0.26, 0.30, 0.33, 1)
back.inputs['Strength'].default_value = 1.6


def place(p):
    return Vector((p[0], -p[2], p[1]))


def sun(direction, strength):
    light = bpy.data.lights.new('sun', 'SUN')
    light.energy = strength
    ob = bpy.data.objects.new('sun', light)
    ob.rotation_euler = place(direction).to_track_quat('Z', 'Y').to_euler()
    scene.collection.objects.link(ob)


sun((-0.45, 0.62, -0.64), 2.2)  # where the light of the game stands
sun((0.7, 0.3, 0.8), 0.6)

cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
scene.collection.objects.link(cam)
scene.camera = cam
for name in args[1:] or VIEWS:
    eye, look, lens = VIEWS[name]
    cam.location = place(eye)
    cam.rotation_euler = (place(eye) - place(look)).to_track_quat('Z', 'Y').to_euler()
    if name == 'top':
        cam.rotation_euler = (0, 0, math.pi / 2)
    cam.data.lens = lens
    scene.render.filepath = os.path.join(OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('VIEW', scene.render.filepath)
