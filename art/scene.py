"""Renders the pictures on the site with Blender's own renderer. See art/README.md.
   python scene.py hero out.png 1920 1080 96
"""
import math, sys
import os
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
shot, out, W, H, samples = sys.argv[1], sys.argv[2], *map(int, sys.argv[3:6])
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

def rgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(((x / 12.92) if x <= .04045 else ((x + .055) / 1.055) ** 2.4) for x in c) + (1,)

def material(name, **values):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    for key, value in values.items():
        b.inputs[key.replace('_', ' ')].default_value = value
    return m

def resin(name, colour, depth=1.0):
    """Tinted, slightly frosted resin that light passes through."""
    m = material(name, Base_Color=(1, 1, 1, 1), Roughness=.13, IOR=1.46)
    m.node_tree.nodes['Principled BSDF'].inputs['Transmission Weight'].default_value = 1
    m.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value = .5
    m.node_tree.nodes['Principled BSDF'].inputs['Coat Roughness'].default_value = .03
    v = m.node_tree.nodes.new('ShaderNodeVolumeAbsorption')
    v.inputs['Color'].default_value = rgb(colour)
    v.inputs['Density'].default_value = 9 * depth
    m.node_tree.links.new(v.outputs[0], m.node_tree.nodes['Material Output'].inputs['Volume'])
    return m

def coin(name, mat, r=1.0, t=.3, steps=720):
    """A thick coin with a rounded rim and a sunk face, turned like on a lathe."""
    rim, sink, e = .17 * r, .062, .07
    half = t / 2
    inner = r - rim
    # A gently domed middle, so the light bends through it like a lens.
    prof = [(inner * i / 14, half - sink + .05 * (1 - (i / 14) ** 2)) for i in range(15)]
    prof += [(inner + .03 * math.sin(a), half - .05 + .05 * (1 - math.cos(a)))
             for a in [math.pi / 2 * i / 6 for i in range(1, 7)]]
    prof += [(r - e + e * math.sin(a), half - e + e * math.cos(a))
             for a in [math.pi / 2 * i / 12 for i in range(13)]]
    prof += [(x, -z) for x, z in reversed(prof)]
    verts, faces = [], []
    n = len(prof)
    for x, z in prof[1:-1]:
        for k in range(steps):
            a = 2 * math.pi * k / steps
            # A milled edge, the way coins have one.
            g = 1 - .011 * (.5 + .5 * math.cos(120 * a)) * max(0, (x - r + e) / e) ** 2
            verts.append((x * g * math.cos(a), x * g * math.sin(a), z))
    rows = n - 2
    for j in range(rows - 1):
        for k in range(steps):
            k2 = (k + 1) % steps
            faces.append((j * steps + k, (j + 1) * steps + k, (j + 1) * steps + k2, j * steps + k2))
    faces.append(tuple(range(steps)))
    faces.append(tuple((rows - 1) * steps + k for k in reversed(range(steps))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.shade_smooth()
    ob = bpy.data.objects.new(name, mesh)
    ob.data.materials.append(mat)
    scene.collection.objects.link(ob)
    bpy.context.view_layer.objects.active = ob
    ob.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    ob.select_set(False)
    return ob

def card(w=2.1, h=3.0, t=.06, r=.16):
    """The contract card: a thick, softly polished card with round corners."""
    outline = []
    for cx, cy, start in [(w / 2 - r, r, -90), (w / 2 - r, h - r, 0), (-w / 2 + r, h - r, 90), (-w / 2 + r, r, 180)]:
        for i in range(17):
            a = math.radians(start + 90 * i / 16)
            outline.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    n = len(outline)
    verts = [(x, 0, z) for x, z in outline] + [(x, t, z) for x, z in outline]
    faces = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))]
    faces += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    mesh = bpy.data.meshes.new('card')
    mesh.from_pydata(verts, [], faces)
    layer = mesh.uv_layers.new()
    for loop in mesh.loops:
        x, _, z = verts[loop.vertex_index]
        layer.data[loop.index].uv = (x / w + .5, z / h)
    face = material('face', Roughness=.5)
    face.node_tree.nodes['Principled BSDF'].inputs['Coat Weight'].default_value = .1
    tex = face.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(HERE + '/paper.png')
    face.node_tree.links.new(tex.outputs['Color'], face.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    mesh.materials.append(face)
    mesh.materials.append(material('edge', Base_Color=rgb('#fbfbfd'), Roughness=.35))
    for poly in mesh.polygons:
        poly.material_index = 0 if poly.index == 0 else 1
    ob = bpy.data.objects.new('card', mesh)
    scene.collection.objects.link(ob)
    bevel = ob.modifiers.new('bevel', 'BEVEL')
    bevel.width, bevel.segments, bevel.limit_method = .012, 3, 'ANGLE'
    return ob

def key(mat):
    """A plain key: a ring, a stem and two teeth, all of the same resin."""
    parts = []
    bpy.ops.mesh.primitive_torus_add(major_radius=.42, minor_radius=.125, major_segments=128, minor_segments=40, location=(0, 0, 0))
    parts.append(bpy.context.object)
    bpy.ops.mesh.primitive_cylinder_add(radius=.115, depth=1.55, vertices=64, location=(1.22, 0, 0), rotation=(0, math.pi / 2, 0))
    parts.append(bpy.context.object)
    for x, long in [(1.55, .36), (1.84, .46)]:
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, -long / 2, 0))
        tooth = bpy.context.object
        tooth.scale = (.17, long, .17)
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        parts.append(tooth)
    body = parts[0]
    for i, part in enumerate(parts[1:]):
        join = body.modifiers.new(f'join{i}', 'BOOLEAN')
        join.operation, join.object, join.solver = 'UNION', part, 'EXACT'
    soft = body.modifiers.new('soft', 'REMESH')
    soft.mode, soft.voxel_size = 'VOXEL', .012
    smooth = body.modifiers.new('smooth', 'SMOOTH')
    smooth.iterations, smooth.factor = 14, .6
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = body
    body.select_set(True)
    for name in [m.name for m in body.modifiers]:
        bpy.ops.object.modifier_apply(modifier=name)
    for part in parts[1:]:
        bpy.data.objects.remove(part)
    body.data.materials.clear()
    body.data.materials.append(mat)
    for poly in body.data.polygons:
        poly.use_smooth, poly.material_index = True, 0
    return body

def box(w, d, h):
    """A taped cardboard parcel."""
    parts = []
    for size, at, colour, rough, bevel in [
        ((w, d, h), (0, 0, h / 2), '#c99a66', .8, .035),
        ((w * .17, d + .012, h + .012), (0, 0, h / 2), '#f3dcb8', .25, .036),
    ]:
        bpy.ops.mesh.primitive_cube_add(size=1, location=at)
        ob = bpy.context.object
        ob.scale = size
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
        b = ob.modifiers.new('b', 'BEVEL')
        b.width, b.segments = bevel, 5
        ob.data.materials.append(material('card', Base_Color=rgb(colour), Roughness=rough))
        parts.append(ob)
    root = bpy.data.objects.new('box', None)
    scene.collection.objects.link(root)
    for ob in parts:
        ob.parent = root
    return root

def light(name, loc, target, size, power, colour='#ffffff', size_y=None):
    d = bpy.data.lights.new(name, 'AREA')
    d.energy, d.size, d.color = power, size, rgb(colour)[:3]
    if size_y:
        d.shape, d.size_y = 'RECTANGLE', size_y
    o = bpy.data.objects.new(name, d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    o.visible_camera = False
    scene.collection.objects.link(o)
    return o

def camera(loc, target, lens, shift=(0, 0), fstop=None):
    d = bpy.data.cameras.new('cam')
    d.lens, d.shift_x, d.shift_y = lens, *shift
    if fstop:
        d.dof.use_dof = True
        d.dof.aperture_fstop = fstop
        d.dof.focus_distance = (Vector(target) - Vector(loc)).length
    o = bpy.data.objects.new('cam', d)
    o.location = loc
    o.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(o)
    scene.camera = o

HONEY = resin('honey', '#ffcf4a', 1.15)
ROSE = resin('rose', '#ffb0ae', .55)
INDIGO = resin('indigo', '#8478f4', .95)

world = bpy.data.worlds.new('w')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = rgb('#e6e8f6')
bg.inputs['Strength'].default_value = .55

def sweep(colour):
    """A studio floor that curves up into the wall."""
    verts, faces = [], []
    pts = [(-14, 0)] + [(3.2 + 3 * math.sin(a), 3 - 3 * math.cos(a)) for a in [math.pi / 2 * i / 24 for i in range(25)]] + [(6.2, 16)]
    for y, z in pts:
        verts += [(-30, y, z), (30, y, z)]
    for i in range(len(pts) - 1):
        faces.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
    mesh = bpy.data.meshes.new('sweep')
    mesh.from_pydata(verts, [], faces)
    mesh.shade_smooth()
    ob = bpy.data.objects.new('sweep', mesh)
    mesh.materials.append(material('floor', Base_Color=rgb(colour), Roughness=.42))
    scene.collection.objects.link(ob)

if shot in ('hero', 'hero-phone'):
    sweep('#dfe2f2')
    p = card()
    p.location = (0, 0, .02)
    p.rotation_euler = (math.radians(-9), math.radians(2), math.radians(-14))
    front = coin('front', HONEY, 1.0, .34)
    front.rotation_euler = (math.radians(90 - 7), 0, math.radians(-20))
    front.location = (-.95, -.42, 1.0)
    back = coin('back', INDIGO, 1.16, .34)
    back.rotation_euler = (math.radians(90 - 12), 0, math.radians(-10))
    back.location = (.98, .62, 1.16)
    flat = coin('flat', ROSE, .8, .34)
    flat.location = (.95, -1.15, .172)
    flat.rotation_euler = (0, 0, 0)
    light('sun', (-6.5, 3.2, 6.2), (0, 0, .8), 1.6, 1500, '#ffe9cf')
    light('key', (4.5, -6, 6), (0, 0, 1.2), 5, 420, '#ffffff')
    light('strip', (6, 1.5, 3), (0, 0, 1), .7, 260, '#ffd9e6', 5)
    light('fill', (-8, -7, 6), (-3, 3, 3), 8, 420, '#eef0ff')
    if shot == 'hero':
        camera((.6, -11.5, 2.7), (0, 0, 1.36), 47, (-.235, .012))
    else:
        camera((.6, -11.5, 2.7), (.12, 0, 1.3), 74)

def studio():
    sweep('#dfe2f2')
    light('sun', (-6, 3.0, 6.0), (0, 0, .6), 1.4, 1500, '#ffe3c2')
    light('key', (4.5, -6, 6), (0, 0, 1), 5, 380)
    light('strip', (6, 1.5, 3), (0, 0, 1), .7, 260, '#ffd9e6', 5)
    light('fill', (-8, -7, 6), (-3, 3, 3), 8, 420, '#eef0ff')

if shot == 'lock':
    studio()
    p = card()
    p.location = (.1, .1, .02)
    p.rotation_euler = (math.radians(-9), 0, math.radians(10))
    a = coin('a', HONEY, .92, .34)
    a.rotation_euler = (math.radians(83), 0, math.radians(14))
    a.location = (.62, -.36, .92)
    camera((-.6, -11, 2.5), (.12, 0, 1.4), 86)

if shot == 'key':
    studio()
    p = card()
    p.location = (.35, .35, .02)
    p.rotation_euler = (math.radians(-9), 0, math.radians(-12))
    k = key(HONEY)
    k.rotation_euler = (math.radians(74), math.radians(-24), math.radians(-6))
    k.location = (-1.12, -.62, .62)
    c0 = coin('c', INDIGO, .62, .27)
    c0.location = (1.35, -.95, .136)
    camera((-.4, -11, 2.7), (.12, 0, 1.34), 86)

if shot == 'goods':
    studio()
    b = box(2.3, 1.7, 1.55)
    b.rotation_euler = (0, 0, math.radians(-24))
    a = coin('a', HONEY, .62, .27)
    a.rotation_euler = (math.radians(77), 0, math.radians(-24))
    a.location = (-.75, -1.02, .62)
    v = coin('v', INDIGO, .62, .27)
    v.location = (1.45, -1.15, .136)
    camera((0, -11, 4.6), (.1, -.1, .74), 88)

if shot == 'back':
    studio()
    for i, m in enumerate([INDIGO, ROSE, HONEY]):
        c0 = coin(f's{i}', m, 1.05, .4)
        c0.location = (.06 * (-1) ** i, .05 * i, .202 + .404 * i)
    top = coin('top', HONEY, .8, .34)
    top.rotation_euler = (math.radians(80), 0, math.radians(24))
    top.location = (1.42, -.75, .8)
    camera((0, -11, 3.7), (.22, 0, .78), 88)

CUTOUTS = {'coin-honey': HONEY, 'coin-rose': ROSE, 'coin-indigo': INDIGO, 'key-honey': HONEY}
if shot in CUTOUTS:
    if shot.startswith('key'):
        a = key(CUTOUTS[shot])
        a.rotation_euler = (math.radians(72), math.radians(-38), 0)
        a.location = (-.62, 0, -.46)
        camera((0, -11, 0), (0, 0, 0), 150)
    else:
        a = coin('a', CUTOUTS[shot], 1, .36)
        a.rotation_euler = (math.radians(76), 0, math.radians(16))
        camera((0, -11, 0), (0, 0, 0), 176)
    light('sun', (-5, 5, 5), (0, 0, 0), 1.5, 1500, '#ffe3c2')
    light('key', (6, -2, 6), (0, 0, 0), 5, 600)
    light('fill', (-6, -7, 1), (0, 0, 0), 6, 260, '#eef0ff')

scene.render.engine = 'CYCLES'
c = scene.cycles
c.samples = samples
c.use_denoising = True
c.denoiser = 'OPENIMAGEDENOISE'
c.max_bounces = 14
c.transmission_bounces = 12
c.transparent_max_bounces = 12
c.caustics_refractive = True
c.blur_glossy = .6
c.sample_clamp_indirect = 8
scene.view_settings.view_transform = 'AgX'
scene.view_settings.exposure = 1.05
scene.view_settings.look = 'AgX - Punchy'
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.film_transparent = shot in CUTOUTS
c.film_transparent_glass = False
if shot in CUTOUTS:
    bg.inputs['Strength'].default_value = 1.0
    bg.inputs['Color'].default_value = (1, 1, 1, 1)
scene.render.filepath = out
scene.render.image_settings.file_format = 'PNG'
bpy.ops.render.render(write_still=True)
