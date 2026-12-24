# Builds the rescue boat and writes boat.glb.   blender -b -P tools/boat.py
#
# Everything here is in the axes of the game: x starboard, y up, bow at -z, metres, origin at the centre of gravity.
# The picture has to fit the shape the physics uses (SECTIONS and CABIN in boat.mjs), which this file does not change:
# the fender lies on the side of that shape. Only the propeller and rudder hang lower, where there is nothing to hit:
# all stone is upright from the sea bed. test/boat.mjs measures it.
#
# Four objects, each with its origin where it turns:
#   hull         all that is fixed. Origin at the centre of gravity
#   searchlight  a ball in a cup on the roof. Origin in the middle of the ball, light along -z
#   propeller    origin on the shaft, turns about z. Ahead is clockwise seen from astern: rotation.z goes down
#   rudder       origin on the stock, turns about y. Positive rotation.y is starboard helm
import math
import os
import bpy
import bmesh
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'boat.glb')


def rgb(h):
    return tuple((c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in ((h >> s & 255) / 255 for s in (16, 8, 0)))


ORANGE, BONE, DARK, RUBBER, DECK = rgb(0xe2571a), rgb(0xd9d6ca), rgb(0x2a3136), rgb(0x1f2224), rgb(0x565d60)
YELLOW, STEEL, BRONZE, GLASS, GREY = rgb(0xecb220), rgb(0xa4acb0), rgb(0xb48a4c), rgb(0x101c23), rgb(0x7d868a)

# name: roughness, glow. The colour of a surface is in its vertices, so all paint is one draw call.
MATERIALS = {
    'paint': (0.5, None), 'matte': (0.92, None), 'glass': (0.12, None),
    'lamp_white': (0.4, rgb(0xfff2d8)), 'lamp_red': (0.4, rgb(0xff2a1c)),
    'lamp_green': (0.4, rgb(0x1fe070)), 'lamp_amber': (0.4, rgb(0xffa018)),
}
MAT = {name: i for i, name in enumerate(MATERIALS)}

SEARCHLIGHT, PROPELLER, RUDDER = (0, 2.34, -0.5), (0, -1.11, 3.72), (0, -0.86, 4.14)


def lamp(name):
    """A lamp glows in its own colour, so its surface is dark. White under the glow would wash it out."""
    return tuple(0.25 * c for c in MATERIALS[name][1])


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(a, b, x):
    t = min(1, max(0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


# ---- Parts. Each one is a closed shape, so its outside can be found without help.

class Model:
    def __init__(self):
        self.verts, self.faces, self.color, self.mat, self.sharp = [], [], [], [], []

    def add(self, verts, faces, color, mat='paint', angle=35, bevel=0, paint=None, cut=None):
        """angle: edges bent more than this stay sharp. paint(centre, normal) may give another colour or material.
        cut: (point, normal) of a plane that divides all faces, so that a change of colour there is a straight line."""
        bm = bmesh.new()
        vs = [bm.verts.new(v) for v in verts]
        for f in faces:
            bm.faces.new([vs[i] for i in dict.fromkeys(f)])
        bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)
        if bevel:
            bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=1, affect='EDGES', profile=0.5)
        if cut is not None:
            bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], dist=1e-5, plane_co=cut[0], plane_no=cut[1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
        bm.verts.index_update()
        bm.normal_update()
        base = len(self.verts)
        self.verts += [v.co.copy() for v in bm.verts]
        for f in bm.faces:
            c, m = color, mat
            if paint:
                c, m = paint(f.calc_center_median(), f.normal) or (color, mat)
            self.faces.append([base + v.index for v in f.verts])
            self.color.append(c)
            self.mat.append(MAT[m])
        for e in bm.edges:
            if len(e.link_faces) != 2 or e.calc_face_angle() > math.radians(angle):
                self.sharp.append(tuple(sorted((base + e.verts[0].index, base + e.verts[1].index))))
        open_edges = sum(len(e.link_faces) != 2 for e in bm.edges)
        if open_edges:
            raise RuntimeError('a part is not closed: %d open edges near %s' % (open_edges, tuple(verts[0])))
        bm.free()

    def loft(self, rings, color, mat='paint', loop=False, **more):
        """Skin over rings with the same number of points. loop joins the last ring to the first, else both get a cap."""
        n, verts = len(rings[0]), [p for r in rings for p in r]
        faces = []
        for i in range(len(rings) if loop else len(rings) - 1):
            a, b = i * n, (i + 1) % len(rings) * n
            faces += [(a + j, a + (j + 1) % n, b + (j + 1) % n, b + j) for j in range(n)]
        if not loop:
            faces += [tuple(range(n)), tuple(range((len(rings) - 1) * n, len(rings) * n))]
        self.add(verts, faces, color, mat, **more)

    def box(self, c, half, color, mat='paint', bevel=0.012, turn=None, taper=1.0, **more):
        """taper: how wide the top is against the bottom."""
        m = turn or Matrix()
        v = []
        for y in (-1, 1):
            k = taper if y > 0 else 1
            for x, z in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                v.append(Vector(c) + m @ Vector((x * half[0] * k, y * half[1], z * half[2] * k)))
        f = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        self.add(v, f, color, mat, bevel=bevel, angle=20, **more)

    def lathe(self, c, axis, profile, color, mat='paint', n=20, **more):
        """profile: (distance along axis, radius) from one end to the other."""
        axis = Vector(axis).normalized()
        u = axis.orthogonal().normalized()
        w = axis.cross(u)
        rings = [[Vector(c) + axis * h + (u * math.cos(a) + w * math.sin(a)) * max(r, 1e-3)
                  for a in (2 * math.pi * i / n for i in range(n))] for h, r in profile]
        self.loft(rings, color, mat, **more)

    def tube(self, path, r, color, mat='paint', n=8, loop=False):
        """A bent pipe. Give it round corners with bend()."""
        path = [Vector(p) for p in path]
        k = len(path)
        rings, side = [], None
        for i, p in enumerate(path):
            a = path[i - 1] if i or loop else p
            b = path[(i + 1) % k] if i < k - 1 or loop else p
            t = (b - a).normalized()
            side = (side - t * side.dot(t)).normalized() if side else t.orthogonal().normalized()
            up = t.cross(side)
            rings.append([p + (side * math.cos(q) + up * math.sin(q)) * r for q in (2 * math.pi * j / n for j in range(n))])
        self.loft(rings, color, mat, loop=loop, angle=60)

    def strip(self, path, profile, color, mat='paint', loop=False, angle=35, **more):
        """Runs a profile of (outward, up) along a path. Outward is level and to the starboard side of the way back.
        profile may be a function of the number of the point."""
        k, rings = len(path), []
        for i, p in enumerate(path):
            a = Vector(path[i - 1] if i or loop else p)
            b = Vector(path[(i + 1) % k] if i < k - 1 or loop else p)
            t = b - a
            out = Vector((-t.z, 0, t.x)).normalized()
            rings.append([Vector(p) + out * o + Vector((0, h, 0)) for o, h in (profile(i) if callable(profile) else profile)])
        self.loft(rings, color, mat, loop=loop, angle=angle, **more)


def bend(points, r, n=4):
    """A path with its corners rounded off."""
    points = [Vector(p) for p in points]
    out = [points[0]]
    for a, b, c in zip(points, points[1:], points[2:]):
        u, w = a - b, c - b
        d = min(r, u.length / 2, w.length / 2)
        p, q = b + u.normalized() * d, b + w.normalized() * d
        for i in range(n + 1):
            t = i / n
            out.append(p * (1 - t) ** 2 + b * 2 * t * (1 - t) + q * t * t)
    return out + [points[-1]]


def mirror(p):
    return (-p[0], p[1], p[2])


# ---- Lines of the hull

BLUNT = 3.0  # 2 is an oval bow, more is squarer. The physics hull has a square one, 2 m wide
FENDER = 0.11  # how far the fender stands out of the shell
# The boat of the physics floats 4 degrees bow down: at rest the water is at y -0.1 at the bow and -0.65 at the stern.
# The paint line runs along it, a little higher.
PAINT_LINE, FLOATS = -0.28, 0.068
LOW, RAMP = 0.03, (2.12, 1.3)  # height of the rescue deck, and where its edge climbs to the main deck


def envelope(z):
    """Half beam of the physics hull at the height of the fender. Its sides lean in, and aft the fender is lower."""
    return 1.6 - 0.05 * smooth(RAMP[1], RAMP[0], z) if z > -1.5 else 1.6 - 0.2 * (-1.5 - z)


def sheer(z):
    main = 0.47 + 0.25 * (max(0, 1.3 - z) / 5.69) ** 1.6
    return lerp(main, LOW, smooth(RAMP[1], RAMP[0], z))


def outline():
    """Half of the deck edge seen from above, (z, half beam), from the transom to the stem."""
    pts = []
    for i in range(6, 0, -1):  # round corner aft
        a = math.pi / 2 * i / 6
        pts.append((4.09 + 0.3 * math.sin(a), envelope(4.09) - FENDER - 0.3 * (1 - math.cos(a))))
    z = 4.09
    while z > -3.3:
        pts.append((z, envelope(z) - FENDER))
        z -= 0.115 if RAMP[1] - 0.1 < z < RAMP[0] + 0.1 else 0.23
    for i in range(0, 15):  # blunt round bow
        a = math.pi / 2 * i / 14
        z = -3.4 - 0.99 * math.sin(a) ** (2 / BLUNT)
        pts.append((z, (envelope(z) - FENDER) * (math.cos(a) ** (2 / BLUNT) if i < 14 else 0)))
    return pts


EDGE = outline()


def keel(z):
    y = -0.93 + 0.243 * max(0, -1.5 - z)
    return lerp(y, -0.84, smooth(1.3, 3.5, z))


def section(z, b):
    """Right half of a frame, keel to deck edge. Forward, the lower points lie further aft: a raked stem."""
    t = max(0, -1.5 - z) / 2.89
    zc, zk = z + 0.19 * t * t, z + 0.54 * t * t
    bc = b * lerp(0.945, 0.68, t)
    yc = lerp(-0.6, 0.0, t ** 1.4) - 0.1 * smooth(1.5, 3.8, z)
    yk, ys = min(keel(zk), yc - 0.01), sheer(z)  # the keel is never above the chine, or the transom folds
    pts = []
    for i in range(5):
        v = i / 5
        pts.append(Vector((bc * v, lerp(yk, yc, v) - 0.05 * math.sin(math.pi * v) * (1 - t) * (1 - smooth(1.3, 3.5, z)), lerp(zk, zc, v))))
    for i in range(7):
        v = i / 6
        hollow = 0.16 * t * v * (1 - v)
        pts.append(Vector((max(0, lerp(bc, b, v) - hollow * min(1, b)), lerp(yc, ys, v), lerp(zc, z, v))))
    return pts


def hull_shell(m):
    across, rings = 10, []
    for z, b in EDGE:
        s = section(z, b)
        deck = [Vector((lerp(b, -b, i / across), sheer(z) + 0.03 * (1 - (2 * i / across - 1) ** 2), z)) for i in range(1, across)]
        rings.append(s + deck + [Vector(mirror(p)) for p in reversed(s[1:])])
    # The transom is a grid of quads instead of one face with forty corners.
    n, half = len(rings[0]), len(section(*EDGE[0]))
    verts = [p for r in rings for p in r]
    faces = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rings) - 1) for j in range(n)]
    left = lambda j: (n - j) % n
    faces += [(j, j + 1, left(j + 1), left(j)) for j in range(half - 1)]
    faces.append(tuple(range(half - 1, half + across)))

    def paint(c, normal):
        if normal.y > 0.6 or (c.z > 4 and c.y > LOW - 0.1):
            return DECK, 'matte'
        return (DARK, 'matte') if c.y + FLOATS * c.z < PAINT_LINE else (ORANGE, 'paint')
    m.add(verts, faces, ORANGE, angle=32, paint=paint, cut=((0, PAINT_LINE, 0), Vector((0, 1, FLOATS)).normalized()))


def around(inset=0.0, y=0.0, front=99, tail=False):
    """The deck edge as a path from the starboard side aft, round the bow, to port. front: leave out all aft of this z."""
    half = [(b, sheer(z) + y, z) for z, b in EDGE if z < front]
    path = half + [mirror(p) for p in reversed(half[:-1])]
    if tail:  # close it across the transom
        x, h, z = path[-1]
        path += [(lerp(x, -x, i / 8), h, z) for i in range(1, 8)]
    if not inset:
        return path
    out = []
    for i, p in enumerate(path):
        a, b = Vector(path[max(0, i - 1)]), Vector(path[min(len(path) - 1, i + 1)])
        t = b - a
        out.append(tuple(Vector(p) - Vector((-t.z, 0, t.x)).normalized() * inset))
    return out


def fender(m):
    d = [(-0.04, -0.13), (0.05, -0.13), (0.09, -0.095), (FENDER, -0.04), (FENDER, 0.04), (0.09, 0.095), (0.05, 0.13), (-0.04, 0.13)]
    path = around(y=-0.12, tail=True)
    m.strip(path, d, RUBBER, 'matte', loop=True, angle=50)
    # Straps that hold it, one about every 0.8 m.
    big = [(o + (0.008 if o > 0 else 0), h * 1.07) for o, h in d]
    gone, k = 0.4, len(path)
    for i in range(k):
        a, b = Vector(path[i]), Vector(path[(i + 1) % k])
        gone += (b - a).length
        if gone > 0.8 and (b - a).length > 0.06:
            t, c = (b - a).normalized() * 0.03, (a + b) / 2
            m.strip([c - t, c + t], big, GREY, 'matte', angle=50)
            gone = 0


def bulwark(m):
    path = around(front=1.25)
    height = lambda i: 0.03 + 0.19 * smooth(1.25, 0.5, path[i][2])
    m.strip(path, lambda i: [(-0.05, -0.03), (0, -0.03), (0, height(i)), (-0.05, height(i))], ORANGE)
    m.strip(path, lambda i: [(-0.065, height(i) - 0.005), (0.015, height(i) - 0.005), (0.015, height(i) + 0.022), (-0.065, height(i) + 0.022)], DARK, 'matte')
    # Rail round the foredeck.
    top = lambda p: Vector((p[0] * 0.96, p[1] + 0.68, p[2]))
    rail = [p for p in around(inset=0.03, front=-0.75)]
    ends = [Vector(rail[0]) + Vector((0, 0.2, 0.3)), Vector(rail[-1]) + Vector((0, 0.2, 0.3))]
    m.tube(bend([ends[0], top(rail[0])], 0.1) + [top(p) for p in rail[1:-1]] + [top(rail[-1]), ends[1]], 0.02, BONE)
    for want in (-1.55, -2.5, -3.45, -4.15):
        p = min(rail, key=lambda q: abs(q[2] - want) + (q[0] < 0))
        for q in (p, mirror(p)):
            m.tube([Vector(q) + Vector((0, 0.18, 0)), top(q)], 0.014, BONE, n=6)


def under_water(m):
    # A fin along the middle that holds the shaft.
    def fin(z, low):
        w = 0.045 * (1 - 0.6 * smooth(2.9, 3.4, z))
        y = keel(z) + 0.1
        return [(-w, y, z), (-w, low + 0.03, z), (0, low, z), (w, low + 0.03, z), (w, y, z)]
    m.loft([fin(z, lerp(keel(z) - 0.01, -1.21, smooth(-0.6, 2.5, z)) if z < 3.1 else lerp(-1.21, -1.15,(z - 3.1) / 0.35))
            for z in (-1.2, -0.6, 0, 0.6, 1.2, 1.7, 2.1, 2.5, 2.9, 3.1, 3.3, 3.45)], DARK, 'matte', angle=40)
    x, y, z = PROPELLER
    m.lathe((x, y, 0), (0, 0, 1), [(3.1, 0.05), (3.5, 0.05), (3.56, 0.035), (z - 0.03, 0.035)], STEEL, n=12)
    m.lathe((0, RUDDER[1] - 0.02, RUDDER[2]), (0, 1, 0), [(0, 0.05), (0.12, 0.05)], STEEL, n=12)
    for s in (-1, 1):  # trim tabs
        m.box((s * 0.85, -0.77, 4.32), (0.26, 0.012, 0.12), STEEL, bevel=0.004, turn=Matrix.Rotation(s * 0.1, 4, 'Z'))


# ---- Wheelhouse

ROOF = 1.92
# Half of its plan from the middle of the front to the middle of the back: x, z at y 0, then x, z at the roof.
HOUSE = [((0, -0.56), (0, -0.92)), ((0.52, -0.56), (0.47, -0.92)), ((1.0, -0.16), (0.9, -0.5)),
         ((1.0, 1.9), (0.9, 1.84)), ((0.9, 2.0), (0.8, 1.94)), ((0, 2.0), (0, 1.94))]
FRONT, QUARTER, SIDE, CORNER, BACK = range(5)


def on_house(wall, s, y, out=0.0, side=1):
    """A place on a wall: s from 0 (forward or middle) to 1, y in metres, out = distance from the wall."""
    (b0, t0), (b1, t1) = HOUSE[wall], HOUSE[wall + 1]
    v = y / ROOF
    at = lambda q, w: Vector((lerp(lerp(b0[0], b1[0], q), lerp(t0[0], t1[0], q), w), w * ROOF, lerp(lerp(b0[1], b1[1], q), lerp(t0[1], t1[1], q), w)))
    n = (at(1, 0.5) - at(0, 0.5)).cross(at(0.5, 1) - at(0.5, 0)).normalized()
    p = at(s, v) + (n if n.dot(at(0.5, 0.5) - Vector((0, 1, 0.7))) > 0 else -n) * out
    return Vector((p.x * side, p.y, p.z))


def rounded(w0, w1, h0, h1, r, n=4):
    pts = []
    for cx, cy, a0 in ((w1 - r, h1 - r, 0), (w0 + r, h1 - r, 90), (w0 + r, h0 + r, 180), (w1 - r, h0 + r, 270)):
        for i in range(n + 1):
            a = math.radians(a0 + 90 * i / n)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def panel(m, wall, side, w0, w1, h0, h1, r=0.06, frame=0.035, fill=GLASS, mat='glass', proud=0.012, edge=DARK):
    """A window or door on a wall of the house. w0, w1 in metres along the wall at half height."""
    long = (on_house(wall, 1, 1) - on_house(wall, 0, 1)).length
    ring = lambda grow, out: [on_house(wall, x / long, y, out, side) for x, y in rounded(w0 - grow, w1 + grow, h0 - grow, h1 + grow, r + grow)]
    m.loft([ring(0, -0.02), ring(0, proud)], fill, mat)
    if frame:
        m.loft([ring(frame, -0.02), ring(frame, 0.02), ring(frame - 0.008, 0.028), ring(-0.004, 0.028), ring(-0.004, -0.02)], edge, 'matte', loop=True)


def wheelhouse(m):
    def ring(y):
        half = []
        for w in range(5):
            long = (on_house(w, 1, 1) - on_house(w, 0, 1)).length
            k = max(1, round(long / 0.2))
            half += [on_house(w, i / k, y) for i in range(k)]
        end = on_house(BACK, 1, y)
        return half + [end] + [Vector(mirror(p)) for p in reversed(half[1:])]
    m.loft([ring(y) for y in (0, 0.2, 0.4, 0.55, 0.7, 0.85, 1.0, 1.15, 1.3, 1.45, 1.6, 1.75, ROOF)], ORANGE, angle=25)

    # Roof: overhangs all round and most over the windscreen.
    def slab(grow, y, brow):
        pts = []
        for p in ring(ROOF):
            d = Vector((p.x, 0, p.z - 0.5))
            q = p + Vector((math.copysign(min(1, abs(d.x) / 0.5), d.x) * grow, 0, max(-1, min(1, d.z / 0.9)) * grow))
            pts.append(Vector((q.x, y, q.z - brow * smooth(-0.3, -0.9, p.z))))
        return pts
    shrunk = lambda k: [Vector((p.x * k, ROOF + 0.085 + 0.035 * (1 - k * k), 0.5 + (p.z - 0.5) * k)) for p in slab(0.04, 0, 0.05)]
    m.loft([slab(0.05, ROOF - 0.02, 0.06), slab(0.085, ROOF, 0.09), slab(0.085, ROOF + 0.05, 0.09), slab(0.04, ROOF + 0.085, 0.05),
            *(shrunk(k) for k in (0.8, 0.6, 0.4, 0.2, 0.03))], BONE, angle=28)

    lo, hi = 1.1, 1.72
    for s in (1, -1):
        panel(m, FRONT, s, 0.035, 0.44, lo, hi)
        panel(m, QUARTER, s, 0.08, 0.5, lo, hi)
        panel(m, SIDE, s, 0.14, 0.98, lo, hi, r=0.08)
        panel(m, SIDE, s, 1.12, 1.8, lo, hi, r=0.08)
        # wipers
        a, b = on_house(FRONT, 0.75, hi + 0.02, 0.04, s), on_house(FRONT, 0.35, lo + 0.14, 0.035, s)
        m.tube([a, b], 0.008, DARK, 'matte', n=6)
        # a rail to hold on to along the side, and a vent
        rail = [on_house(SIDE, q, 0.93, d, s) for q, d in ((0.08, 0), (0.08, 0.07), (0.92, 0.07), (0.92, 0))]
        m.tube(bend(rail, 0.05), 0.014, BONE)
        for i in range(4):
            c = on_house(SIDE, 0.78, 0.66 + 0.045 * i, 0.008, s)
            m.box(c, (0.012, 0.012, 0.17), DARK, 'matte', bevel=0.004)
        # sidelights, port red and starboard green, each in its box
        c = on_house(SIDE, 0.03, 1.83, 0.03, s)
        m.box(c, (0.03, 0.045, 0.09), DARK, 'matte', bevel=0.006)
        m.box(c + Vector((s * 0.022, 0, -0.045)), (0.022, 0.032, 0.035), lamp('lamp_green' if s > 0 else 'lamp_red'), 'lamp_green' if s > 0 else 'lamp_red', bevel=0.008)


def back_wall(m):
    # Along this wall a panel is measured from the corner to the middle.
    long = (on_house(BACK, 1, 1) - on_house(BACK, 0, 1)).length
    at = lambda x, y, out: on_house(BACK, 1 - abs(x) / long, y, out, 1 if x > 0 else -1)
    # Door to starboard with a window, a handle and a step.
    panel(m, BACK, 1, 0.12, 0.76, 0.14, 1.76, r=0.09, frame=0.03, fill=BONE, mat='paint', proud=0.02)
    panel(m, BACK, 1, 0.24, 0.64, 1.08, 1.62, r=0.07, frame=0.025, proud=0.03)
    m.tube(bend([at(0.68, 0.98, 0.01), at(0.68, 0.98, 0.07), at(0.68, 0.78, 0.07), at(0.68, 0.78, 0.01)], 0.03), 0.012, STEEL)
    m.box((0.41, 0.09, 2.13), (0.36, 0.07, 0.14), DARK, 'matte')
    # port side: window over a life ring
    panel(m, BACK, -1, 0.16, 0.74, 1.14, 1.68, r=0.08)
    c, u, v = at(-0.42, 0.62, 0.05), Vector((1, 0, 0)), (at(-0.42, 1, 0) - at(-0.42, 0.3, 0)).normalized()
    ring = [c + (u * math.cos(a) + v * math.sin(a)) * 0.24 for a in (2 * math.pi * i / 32 for i in range(32))]
    m.tube(ring, 0.055, BONE, 'matte', n=10, loop=True)
    for q in range(4):
        a0 = math.pi / 4 + q * math.pi / 2
        m.tube([c + (u * math.cos(a) + v * math.sin(a)) * 0.24 for a in (a0 - 0.22, a0 - 0.07, a0 + 0.07, a0 + 0.22)], 0.06, ORANGE, 'matte', n=10)
    # grab rails on both back corners
    for s in (1, -1):
        foot = on_house(CORNER, 0.5, 0.5, 0, s)
        head = on_house(CORNER, 0.5, 1.6, 0, s)
        out = (on_house(CORNER, 0.5, 1, 1, s) - on_house(CORNER, 0.5, 1, 0, s)) * 0.08
        m.tube(bend([foot, foot + out, head + out, head], 0.05), 0.016, YELLOW)


# ---- Everything on the decks and the roof

def fittings(m):
    # Rescue deck: yellow line round it, ribs to stand on, a hatch, steps up to the side decks.
    deck = lambda x, z: sheer(z) + 0.03 * (1 - (x / 1.49) ** 2)
    line = [(1.24, 2.3), (1.24, 3.9), (1.02, 4.12), (-1.02, 4.12), (-1.24, 3.9), (-1.24, 2.3)]
    path = []
    for (x0, z0), (x1, z1) in zip(line, line[1:]):
        k = max(2, round(math.hypot(x1 - x0, z1 - z0) / 0.25))
        path += [(lerp(x0, x1, i / k), 0, lerp(z0, z1, i / k)) for i in range(k)]
    path = [(x, deck(x, z), z) for x, _, z in path + [(-1.24, 0, 2.3)]]
    m.strip(path, [(-0.035, -0.01), (0.035, -0.01), (0.035, 0.008), (-0.035, 0.008)], YELLOW, 'matte')
    for i in range(-5, 6):
        if abs(i) > 2:
            m.box((i * 0.2, deck(i * 0.2, 3), 3.15), (0.022, 0.012, 0.82), RUBBER, 'matte', bevel=0.004)
    m.box((0, 0.065, 3.1), (0.46, 0.022, 0.5), GREY, 'matte', bevel=0.012)
    for x in (-0.3, 0.3):
        m.box((x, 0.09, 3.56), (0.05, 0.008, 0.03), STEEL, bevel=0.003)
    for s in (1, -1):
        for y, z0, z1 in ((0.17, 1.95, 2.2), (0.32, 1.7, 1.95)):
            m.box((s * 1.24, y - 0.1, (z0 + z1) / 2), (0.19, 0.1, (z1 - z0) / 2 + 0.01), DECK, 'matte')
            m.box((s * 1.24, y + 0.002, z1 - 0.025), (0.17, 0.006, 0.02), YELLOW, 'matte', bevel=0.003)
        # A rolled net for people in the water on each side, and a hoop on each quarter.
        m.lathe((s * 1.36, 0.13, 0), (0, 0, 1), [(2.42, 0.03), (2.44, 0.065), (3.38, 0.065), (3.4, 0.03)], YELLOW, 'matte', n=12)
        for z in (2.6, 2.91, 3.22):
            m.lathe((s * 1.36, 0.13, z), (0, 0, 1), [(-0.02, 0.055), (-0.02, 0.073), (0.02, 0.073), (0.02, 0.055)], DARK, 'matte', n=12)
        m.tube(bend([(s * 1.38, 0, 3.55), (s * 1.38, 0.72, 3.55), (s * 1.38, 0.72, 4.23), (s * 1.12, 0.72, 4.23), (s * 1.12, 0, 4.23)], 0.12, 6), 0.024, YELLOW)
        m.tube(bend([(s * 1.38, 0.38, 3.55), (s * 1.38, 0.38, 4.23), (s * 1.12, 0.38, 4.23)], 0.12, 6), 0.015, YELLOW)
        # cleats
        for z in (-2.9, 0.6):
            x, y = (envelope(z) - FENDER - 0.16) * s, sheer(z) + 0.02
            m.box((x, y + 0.03, z), (0.018, 0.035, 0.04), STEEL, bevel=0.005)
            m.box((x, y + 0.07, z), (0.016, 0.014, 0.11), STEEL, bevel=0.006)

    # Foredeck: a low trunk with a hatch, a towing post, an anchor in its roller.
    y0 = sheer(-1.6)
    m.box((0, y0 + 0.15, -1.62), (0.66, 0.17, 0.86), ORANGE, bevel=0.05, taper=0.84)
    m.box((0, y0 + 0.335, -1.75), (0.29, 0.025, 0.29), GREY, 'matte', bevel=0.015)
    m.box((0, y0 + 0.365, -1.75), (0.2, 0.008, 0.2), GLASS, 'glass', bevel=0.005)
    y1 = sheer(-3.1) + 0.02
    m.box((0, y1 + 0.02, -3.1), (0.2, 0.02, 0.16), STEEL, bevel=0.008)
    for x in (-0.11, 0.11):
        m.lathe((x, y1, -3.1), (0, 1, 0), [(0, 0.045), (0.22, 0.045), (0.23, 0.06), (0.27, 0.06), (0.285, 0.045)], STEEL, n=14)
    m.tube([(-0.2, y1 + 0.15, -3.1), (0.2, y1 + 0.15, -3.1)], 0.022, STEEL)

    # Roof: cup for the searchlight, rails, horn.
    top, (x, y, z) = ROOF + 0.09, SEARCHLIGHT
    m.lathe((x, 0, z), (0, 1, 0), [(top - 0.03, 0.15), (top + 0.03, 0.14), (top + 0.07, 0.1), (y - 0.19, 0.1), (y - 0.145, 0.13), (y - 0.105, 0.148),
                                  (y - 0.105, 0.13), (y - 0.145, 0.09), (y - 0.165, 0.02)], DARK, 'matte', n=24)
    for s in (1, -1):
        rail = [(s * 0.78, top - 0.02, -0.2), (s * 0.78, top + 0.12, -0.2), (s * 0.78, top + 0.12, 1.1), (s * 0.78, top - 0.02, 1.1)]
        m.tube(bend(rail, 0.07), 0.016, BONE)
        m.lathe((s * 0.42, top + 0.055, -0.62), (0, 0, 1), [(-0.12, 0.055), (-0.1, 0.05), (0, 0.025), (0.12, 0.025), (0.14, 0.01)], STEEL, n=14)
        m.box((s * 0.42, top + 0.01, -0.57), (0.02, 0.035, 0.03), DARK, 'matte', bevel=0.004)


def mast(m):
    top = ROOF + 0.09
    legs = {}
    for s in (1, -1):
        a, b = Vector((s * 0.46, top - 0.04, 1.2)), Vector((s * 0.3, top + 0.98, 1.52))
        legs[s] = lambda y, a=a, b=b: a.lerp(b, (y - a.y) / (b.y - a.y))
        m.tube([a, b], 0.032, BONE, n=12)
        m.tube([Vector((s * 0.42, top - 0.04, 0.72)), legs[s](top + 0.62)], 0.02, BONE)
        m.lathe(a, (0, 1, 0), [(0.02, 0.07), (0.09, 0.07), (0.1, 0.06)], DARK, 'matte', n=14)
    for y, over in ((top + 0.45, 0.0), (top + 0.95, 0.24)):
        r, l = legs[1](y), legs[-1](y)
        m.tube([l - Vector((over, 0, 0)), r + Vector((over, 0, 0))], 0.026, BONE, n=10)
    # Radar on a shelf in front of the lower bar.
    c = legs[1](top + 0.45)
    m.box((0, c.y + 0.02, c.z - 0.1), (0.2, 0.014, 0.2), DARK, 'matte', bevel=0.005)
    m.lathe((0, c.y + 0.034, c.z - 0.1), (0, 1, 0), [(0, 0.19), (0.02, 0.215), (0.09, 0.215), (0.12, 0.205), (0.145, 0.18), (0.163, 0.14), (0.173, 0.08), (0.176, 0.01)], BONE, n=28, angle=50)
    # Two floodlights that look down on the rescue deck.
    for s in (1, -1):
        p = legs[s](top + 0.45) + Vector((-s * 0.13, -0.08, 0.05))
        turn = Matrix.Rotation(math.radians(38), 4, 'X')
        m.box(p, (0.085, 0.055, 0.045), DARK, 'matte', bevel=0.01, turn=turn)
        m.box(p + turn @ Vector((0, 0, 0.045)), (0.07, 0.04, 0.008), lamp('lamp_white'), 'lamp_white', bevel=0.003, turn=turn)
        # Amber lights on the ends of the upper bar, and a whip aerial beside each.
        e = legs[s](top + 0.95) + Vector((s * 0.2, 0, 0))
        m.lathe(e, (0, 1, 0), [(0.01, 0.05), (0.05, 0.05)], DARK, 'matte', n=16)
        m.lathe(e, (0, 1, 0), [(0.05, 0.044), (0.13, 0.044), (0.16, 0.03), (0.168, 0.008)], lamp('lamp_amber'), 'lamp_amber', n=16)
        w = legs[s](top + 0.95) + Vector((s * 0.05, 0, 0))
        m.tube([w, w + Vector((0, 0.16, 0.02))], 0.016, DARK, 'matte')
        m.tube([w + Vector((0, 0.16, 0.02)), w + Vector((s * 0.03, 1.0, 0.16))], 0.008, BONE, n=6)
    # White light on top of all.
    p = (legs[1](top + 0.95) + legs[-1](top + 0.95)) / 2
    m.tube([p, p + Vector((0, 0.36, 0.05))], 0.02, BONE)
    q = p + Vector((0, 0.35, 0.05))
    m.lathe(q, (0, 1, 0), [(0, 0.05), (0.03, 0.05)], DARK, 'matte', n=16)
    m.lathe(q, (0, 1, 0), [(0.03, 0.04), (0.11, 0.04)], lamp('lamp_white'), 'lamp_white', n=16)
    m.lathe(q, (0, 1, 0), [(0.11, 0.05), (0.125, 0.05), (0.145, 0.02)], DARK, 'matte', n=16)


# ---- The three that move. Built round their own origin.

def searchlight(m):
    ball = [(0.16 * -math.cos(a), 0.16 * math.sin(a)) for a in (math.pi * i / 14 for i in range(15))]
    m.lathe((0, 0, 0), (0, 1, 0), ball, BONE, n=28, angle=40)
    # barrel along -z
    m.lathe((0, 0, 0), (0, 0, -1), [(0.02, 0.12), (0.09, 0.15), (0.2, 0.162), (0.27, 0.162), (0.285, 0.15), (0.285, 0.132), (0.235, 0.125)], DARK, 'matte', n=28, angle=30)
    m.lathe((0, 0, 0), (0, 0, -1), [(0.2, 0.12), (0.25, 0.134), (0.262, 0.1), (0.27, 0.05), (0.272, 0.004)], lamp('lamp_white'), 'lamp_white', n=28, angle=40)
    for z in (0.12, 0.155, 0.19):
        m.lathe((0, 0, 0), (0, 0, -1), [(z, 0.14), (z, 0.176), (z + 0.012, 0.176), (z + 0.012, 0.14)], DARK, 'matte', n=28)
    m.tube(bend([(-0.07, 0.12, 0.06), (-0.07, 0.21, 0.09), (0.07, 0.21, 0.09), (0.07, 0.12, 0.06)], 0.04), 0.011, STEEL)


def propeller(m):
    m.lathe((0, 0, 0), (0, 0, 1), [(-0.1, 0.045), (-0.08, 0.06), (0.06, 0.055), (0.12, 0.035), (0.15, 0.008)], BRONZE, n=20, angle=40)
    for k in range(4):
        turn = Matrix.Rotation(math.pi / 2 * k, 4, 'Z')
        rings = []
        for i in range(9):
            v = i / 8
            r = lerp(0.045, 0.25, v)
            chord = 0.115 * math.sin(math.pi * (0.2 + 0.72 * v)) ** 0.7 + 0.012
            fi = math.atan2(0.42, 2 * math.pi * r)  # pitch 0.42 m
            thick = lerp(0.011, 0.003, v)
            ring = []
            # The leading edge is to starboard and forward on the upper blade, so clockwise from astern drives ahead.
            for a in (2 * math.pi * j / 12 for j in range(12)):
                c, t = chord * math.cos(a), thick * math.sin(a)
                x, z = c * math.cos(fi) - t * math.sin(fi), -c * math.sin(fi) - t * math.cos(fi)
                w = x / max(r, 0.08)  # wrap the blade round the shaft
                ring.append(turn @ Vector((r * math.sin(w), r * math.cos(w), z)))
            rings.append(ring)
        m.loft(rings, BRONZE, angle=50)


def rudder(m):
    m.lathe((0, 0, 0), (0, 1, 0), [(-0.1, 0.028), (0.08, 0.028)], STEEL, n=12)
    rings = []
    for y, a, b in ((-0.055, -0.1, 0.25), (-0.07, -0.115, 0.27), (-0.25, -0.115, 0.28), (-0.44, -0.1, 0.26), (-0.485, -0.08, 0.23)):
        ring = []
        for i in range(16):
            q = 2 * math.pi * i / 16
            c = 0.5 - 0.5 * math.cos(q)
            t = 0.032 * (math.sin(q) if abs(math.sin(q)) > 1e-9 else 0) * (1.25 - c)
            ring.append((t, y, lerp(a, b, c)))
        rings.append(ring)
    m.loft(rings, DARK, 'matte', angle=50)


# ---- To Blender and out

def to_blender(p):
    return Vector((p[0], -p[2], p[1]))


def materials():
    for name, (rough, glow) in MATERIALS.items():
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        mat.use_backface_culling = True
        tree = mat.node_tree
        bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
        bsdf.inputs['Roughness'].default_value = rough
        bsdf.inputs['Metallic'].default_value = 0
        color = tree.nodes.new('ShaderNodeVertexColor')
        color.layer_name = 'Color'
        tree.links.new(color.outputs['Color'], bsdf.inputs['Base Color'])
        if glow:
            bsdf.inputs['Emission Color'].default_value = (*glow, 1)
            bsdf.inputs['Emission Strength'].default_value = 1
        yield mat


def make_object(name, model, origin, mats):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([to_blender(v) for v in model.verts], [], model.faces)
    for mat in mats:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set('material_index', model.mat)
    mesh.polygons.foreach_set('use_smooth', [True] * len(model.faces))
    sharp = set(model.sharp)
    for e in mesh.edges:
        e.use_edge_sharp = tuple(sorted(e.vertices)) in sharp
    mesh.update()
    if mesh.validate():
        raise RuntimeError(name + ' had broken faces')
    ob = bpy.data.objects.new(name, mesh)
    ob.location = to_blender(origin)
    bpy.context.collection.objects.link(ob)
    return ob


def shade(objects, models, rays=64, far=1.6):
    """Paints each corner with its colour, darker where little of the sky gets in. The game has no shadows of its own."""
    bpy.context.view_layer.update()
    verts, faces = [], []
    for ob in objects:
        base = len(verts)
        verts += [ob.matrix_world @ v.co for v in ob.data.vertices]
        faces += [[base + i for i in p.vertices] for p in ob.data.polygons]
    tree = BVHTree.FromPolygons(verts, faces)
    golden = math.pi * (3 - math.sqrt(5))
    dome = []
    for i in range(rays):
        u = (i + 0.5) / rays
        dome.append((math.sqrt(u) * math.cos(i * golden), math.sqrt(u) * math.sin(i * golden), math.sqrt(1 - u)))
    for ob, model in zip(objects, models):
        mesh, known = ob.data, {}
        layer = mesh.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
        normals = [n.vector.copy() for n in mesh.corner_normals]
        for poly in mesh.polygons:
            base = model.color[poly.index]
            for li in poly.loop_indices:
                vi, n = mesh.loops[li].vertex_index, normals[li]
                key = (vi, round(n.x, 3), round(n.y, 3), round(n.z, 3))
                if key not in known:
                    p = ob.matrix_world @ mesh.vertices[vi].co + n * 0.012
                    u = n.orthogonal().normalized()
                    w = n.cross(u)
                    open_sky = 0
                    for a, b, c in dome:
                        hit = tree.ray_cast(p, u * a + w * b + n * c, far)
                        open_sky += 1 if hit[0] is None else (hit[3] / far) ** 2
                    known[key] = open_sky / rays
                k = lerp(0.3, 1, known[key])
                layer.data[li].color = (base[0] * k, base[1] * k, base[2] * k, 1)
        mesh.color_attributes.active_color = layer
        mesh.color_attributes.render_color_index = 0


def check_swing(hull, lamp, prop, blade):
    """The parts that move must not touch the hull, however the game turns them."""
    tree = BVHTree.FromPolygons([v.co for v in hull.data.vertices], [p.vertices[:] for p in hull.data.polygons])
    up = Vector((0, 0, 1))  # Blender axes: the bow is at +y
    turns = {
        prop: ([Matrix.Rotation(math.radians(a), 4, 'Y') for a in range(0, 90, 6)], lambda v: math.hypot(v.x, v.z) > 0.08),
        blade: ([Matrix.Rotation(math.radians(a), 4, up) for a in range(-40, 41, 5)], lambda v: v.z < -0.05),
        lamp: ([Matrix.Rotation(math.radians(a), 4, up) @ Matrix.Rotation(math.radians(b), 4, 'X') for a in range(-180, 180, 30) for b in (-20, 0, 40)],
               lambda v: v.y > 0.18),
    }
    for ob, (ways, moving) in turns.items():
        points = [v.co for v in ob.data.vertices if moving(v.co)]
        room = min(tree.find_nearest(ob.location + way @ p)[3] for way in ways for p in points)
        print('BOAT', ob.name, 'keeps %.3f m from the hull' % room)
        if room < 0.01:
            raise RuntimeError(ob.name + ' touches the hull')


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    hull, lamp, prop, blade = Model(), Model(), Model(), Model()
    for part in (hull_shell, fender, bulwark, under_water, wheelhouse, back_wall, fittings, mast):
        part(hull)
    searchlight(lamp)
    propeller(prop)
    rudder(blade)
    mats, models = list(materials()), [hull, lamp, prop, blade]
    objects = [make_object(n, m, o, mats) for n, m, o in zip(
        ('hull', 'searchlight', 'propeller', 'rudder'), models, ((0, 0, 0), SEARCHLIGHT, PROPELLER, RUDDER))]
    check_swing(*objects)
    shade(objects, models)
    total = 0
    for ob in objects:
        ob.data.calc_loop_triangles()
        total += len(ob.data.loop_triangles)
        print('BOAT', ob.name, len(ob.data.loop_triangles), 'triangles')
    print('BOAT total', total, 'triangles')
    if total > 60000:
        raise RuntimeError('too many triangles')
    bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_animations=False, export_texcoords=False,
                              export_vertex_color='MATERIAL', export_all_vertex_colors=False)
    print('BOAT wrote', OUT, os.path.getsize(OUT), 'bytes')


main()
