# Builds public/tornillo/sls.glb: NASA's SLS Block 1 model split into the fifty parts Tornillo shows.
#
# Source: NASA 3D Resources, "3D Models/Space Launch System Block 1/Block 1 (GNC markings).7z"
# (https://github.com/nasa/NASA-3D-Resources). The .blend inside holds 4,604 detail meshes at real scale
# (metres, Z up) but not the big outer shells: the core stage tanks, the booster cases, the abort tower,
# the crew module and the upper stage. Those are rebuilt here as lathed profiles, placed against the detail
# parts (the booster nose profile is fitted to its 1,787 rivets) and NASA's published diameters.
#
# Run:  blender -b "Block 1 (GNC markings).blend" --python scripts/tornillo/build_sls.py -- public/tornillo/sls.glb
import bpy, bmesh, math, sys, re
from mathutils import Vector, Matrix

OUT = sys.argv[sys.argv.index('--') + 1]
TAU = math.tau
SRB_X = (-6.162, 6.209)  # booster axes (left, right), fitted to the rivet rings
CORE_R = 4.2             # 8.4 m core stage
SRB_R = 1.855            # 3.71 m booster case
MAX_TRIS = 20000         # per clickable instance, after decimation

scene = bpy.context.scene
objs = list(bpy.data.objects)


def chain(o):
    out, p = [], o.parent
    while p:
        out.append(p.name)
        p = p.parent
    return out


def centre(o):
    pts = [o.matrix_world @ Vector(c) for c in o.bound_box]
    return sum(pts, Vector()) / 8


# ---------- 1. assign every NASA mesh to a part ----------

ENGINE_OF = {'RS_25_Eng0': 0, 'RS_25_Eng1': 1, 'RS_25_Eng2': 2, 'RS_25_Eng3': 3}
PANEL_OF = {'ESM_Panels': 0, 'ESM_Panel0': 1, 'ESM_Panel2': 2}
DROP = ('Metal_loop', 'Metal_loo0')  # two aft rings that sit away from either booster in the source file

panel_angle = {}
for o in objs:
    if o.type == 'MESH' and o.name.startswith('ESM_Panel'):
        c = centre(o)
        panel_angle[PANEL_OF[chain(o)[0]]] = math.atan2(c.y, c.x)


def nearest_panel(o):
    c = centre(o)
    a = math.atan2(c.y, c.x)
    return min(panel_angle, key=lambda k: abs(math.remainder(a - panel_angle[k], TAU)))


def assign(o):
    """(part id, instance) for a NASA mesh, or None to drop it."""
    C = chain(o)
    n = o.name
    if not C or any(d in C for d in DROP) or n.startswith('Box5227'):
        return None
    if 'LAS_&_Abor' in C:
        if n.startswith('LAS_nozzle'): return ('las-abort-nozzles', 0)
        if n.startswith('LAS_Feedli'): return ('las-raceway', 0)
        return ('las-adapter', 0)
    # Dummy_NewS is the access hatch on the fairing's skin, not part of the capsule: its door is the LAS hatch.
    if n == 'Hatch' and 'Dummy_NewS' in C: return ('las-hatch', 0)
    if 'Ogive_Orio' in C or 'Dummy_NewS' in C: return ('ogive', 0)
    if 'Dummy_Orio' in C: return ('orion-cm', 0)
    if 'Dummy_ESM_' in C: return ('esm-fairing', nearest_panel(o))
    if 'MSA001' in C: return ('osa', 0)
    if 'Dummy_ICPS' in C or 'ICPS_2015_' in C:
        return ('icps-small-tank', 0) if n.startswith('OilTank') else ('icps-lh2', 0)
    if 'Dummy_LVSA' in C: return ('lvsa', 0)
    for eng, i in ENGINE_OF.items():
        if eng in C:
            if n.startswith('RS_25_Noz'): return ('rs25-nozzle', i)
            if any(c.startswith('EngRings') for c in C): return ('rs25-hatbands', i)  # lowest ring -> aft manifold, below
            if any(c.startswith('Tube_Eng') for c in C): return ('rs25-feed-ducts', i)
            return ('rs25-lines', i)
    for side, root in enumerate(('SRB_Left02', 'SRB_Right0')):
        if root in C:
            if any(c.startswith(('Rivets', 'Lg_rivet', 'dots_riv')) for c in C): return ('srb-rivets', side)
            if any(c.startswith('CapPlate') for c in C): return ('srb-fwd-bsm', side)
            if any(c.startswith('booster00') for c in C): return ('srb-aft-bsm', side)
            if n.startswith(('Cylinde248', 'Cylinde259')): return ('srb-aft-ring', side)  # the ring round the aft segment
            if any(c.startswith(('FrontBrace', 'back_Brace', 'Group401', 'Group402')) for c in C) or n.startswith(('FrontBrace', 'back_Brace')):
                return ('srb-aft-attach', side)
            if any(c.startswith('Aft_parts') for c in C): return ('srb-aft-skirt', side)
            if n.startswith(('Box7096', 'Box7097')): return ('srb-systems-tunnel', side)
            return ('srb-fwd-skirt', side)
    if any(c.startswith('Cam_boat') for c in C):  # NASA's camera housings, split by the section they sit on
        if 'Intertank0' in C: return ('intertank-cameras', 0)
        if 'Cam_boatt3' in C: return ('fwd-skirt-camera', 0)
        return ('cameras', 0)
    if 'BoatTail' in C:
        if any(c.startswith('TSM_parts') for c in C) or (n.startswith('Object') and C[0] == 'BoatTail'): return ('tsm-umbilicals', 0)
        for k, quarter in enumerate(('BoatTail_F', 'BoatTail_0', 'BoatTail_1', 'BoatTail_2')):
            if quarter in C:
                # Each quarter: the fairing (Cylinde232) and the blanket ring around its engine (Cylinde231).
                return ('engine-heat-shield', k) if n.startswith('Cylinde231') else ('boattail', k)
        return ('core-engine-section', 0)  # brackets and fittings on the barrel
    if 'FeedLine_0' in C: return ('lox-feedline', 0)
    if 'FeedLine_F' in C: return ('lox-feedline', 1)
    if 'Intertank0' in C and n.startswith(('Box1274', 'Box1275', 'Box1276', 'Box1277')):
        return ('srb-fwd-attach', 0 if centre(o).x < 0 else 1)  # the core's forward attach fittings and their balls
    if 'Intertank0' in C: return ('intertank', 0)
    if 'DAC3_10000' in C:
        return ('press-line', 0) if n.startswith('PressLineC') else ('core-raceway', 0)
    return None


# The left booster's systems-tunnel cap sits 16.9 m off to the side in the source file; its twin on the right
# booster is in place, so move it back to the mirrored position.
stray = bpy.data.objects.get('Box7096')
if stray:
    stray.matrix_world = Matrix.Translation((0, -16.9, 0)) @ stray.matrix_world

groups = {}
dropped = 0
for o in objs:
    if o.type != 'MESH':
        continue
    key = assign(o)
    if key is None:
        dropped += 1
        continue
    groups.setdefault(key, []).append(o)
print('assigned', sum(len(v) for v in groups.values()), 'meshes to', len(groups), 'instances; dropped', dropped)

engine_xy = {}
for (pid, i), members in list(groups.items()):
    if pid == 'rs25-nozzle':
        c = centre(members[0])
        engine_xy[i] = (c.x, c.y)
    if pid == 'rs25-hatbands':
        # The thick ring at the nozzle's rim is the aft manifold, where the coolant enters the tubes.
        rim = min(members, key=lambda o: centre(o).z)
        members.remove(rim)
        groups[('rs25-aft-manifold', i)] = [rim]
print('engines', engine_xy)


# ---------- 2. rebuild the missing shells ----------

def lathe(name, profile, cx=0.0, cy=0.0, seg=96, ridges=0, ridge=0.0, ring=None):
    """Surface of revolution about a vertical axis. profile: [(r, z)] bottom to top.
    ridges: number of stringers (alternate vertices pushed out by `ridge`)."""
    if ridges:
        seg = ridges * 2
    verts, faces = [], []
    for r, z in profile:
        for j in range(seg):
            a = TAU * j / seg
            rr = r + (ridge if ridges and j % 2 == 0 and r > 0.01 else 0.0)
            verts.append((cx + rr * math.cos(a), cy + rr * math.sin(a), z))
    for i in range(len(profile) - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            faces.append((a, b, b + seg, a + seg))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # collapses the axis points into poles
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def cyl(r, z0, z1):
    return [(0, z0), (r, z0), (r, z1), (0, z1)]


def box(name, cx, cy, z0, sx, sy, sz, rot=0.0):
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    o.scale = (sx, sy, sz)
    o.rotation_euler = (0, 0, rot)
    o.location = (cx, cy, z0 + sz / 2)
    return o


def add(pid, inst, o):
    groups.setdefault((pid, inst), []).append(o)


# Launch abort system: nose cone, attitude control motor, jettison motor, abort motor (nozzles come from NASA).
add('las-adapter', 0, lathe('las_adapter', [(0, 85.5), (0.95, 85.5), (0.62, 86.4), (0, 86.4)], seg=64))
add('las-abort-motor', 0, lathe('las_abort', [(0, 86.4), (0.46, 86.4), (0.46, 90.2), (0.62, 90.45), (0.62, 91.45), (0.46, 91.6), (0, 91.6)], seg=64))
add('las-jettison-motor', 0, lathe('las_jettison', [(0, 91.6), (0.46, 91.6), (0.46, 92.7), (0, 92.7)], seg=64))
for k in range(4):
    a = TAU * (k + 0.5) / 4
    noz = lathe(f'las_jet_noz{k}', [(0, 0), (0.07, 0), (0.12, -0.28), (0.0, -0.28)], seg=24)
    noz.matrix_world = Matrix.Translation((0.46 * math.cos(a), 0.46 * math.sin(a), 92.55)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(-0.6, 4, 'Y')
    add('las-jettison-nozzles', 0, noz)
add('las-acm', 0, lathe('las_acm', [(0, 92.7), (0.46, 92.7), (0.46, 93.3), (0.5, 93.35), (0.5, 93.75), (0.46, 93.8), (0.46, 94.1), (0, 94.1)], seg=64))
for k in range(8):
    a = TAU * k / 8
    add('las-acm-valves', 0, lathe(f'las_acm_port{k}', [(0, 0), (0.07, 0), (0.07, 0.06), (0, 0.06)], seg=16))
    groups[('las-acm-valves', 0)][-1].matrix_world = Matrix.Translation((0.5 * math.cos(a), 0.5 * math.sin(a), 93.55)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(math.pi / 2, 4, 'Y')
add('las-nose', 0, lathe('las_nose', [(0, 94.1), (0.46, 94.1), (0.43, 94.5), (0.33, 94.95), (0.18, 95.3), (0.05, 95.5), (0, 95.52)], seg=64))

# Orion crew module and heat shield, under the ogive fairing.
add('orion-heatshield', 0, lathe('heatshield', [(0, 81.05), (1.4, 81.1), (2.3, 81.2), (2.51, 81.32), (2.51, 81.4), (0, 81.4)], seg=96))
# The forward bay cover (NASA: protects the top of the capsule and the parachutes, wears the back shell's tiles, is
# jettisoned at about 23,000 ft) is the cone above the pressure vessel's forward bulkhead. Its lower edge, schematic,
# sits on a row line of the tiles below (FBC_Z), so each tile belongs to one side.
FBC_Z = 81.6 + (84.15 - 81.6) / math.hypot(2.46 - 1.05, 84.15 - 81.6) * ((math.hypot(2.46 - 1.05, 84.15 - 81.6) - 14 * 0.2) / 2 + 10 * 0.2)
FBC_R = 2.46 - (2.46 - 1.05) * (FBC_Z - 81.6) / (84.15 - 81.6)
add('orion-cm', 0, lathe('crew_module', [(0, 81.4), (2.5, 81.4), (2.46, 81.6), (FBC_R, FBC_Z), (0, FBC_Z)], seg=96))
add('cm-forward-bay-cover', 0, lathe('cm_fbc', [(FBC_R, FBC_Z), (1.05, 84.15), (0.78, 84.2), (0.78, 84.55), (0.55, 84.55)], seg=96))

# European Service Module under its three fairing panels: body, folded solar wings, main engine.
add('esm-body', 0, lathe('esm_body', cyl(2.0, 76.85, 80.95), seg=64))
# Four solar wings of three 2.13 x 1.92 m panels each (ESA), folded flat against the module for launch: the panels'
# stacking here is schematic.
for k in range(4):
    a = TAU * (k + 0.5) / 4
    for j in range(3):
        r = 2.06 + 0.05 * j
        add('esm-solar-arrays', k, box(f'esm_wing{k}_{j}', r * math.cos(a), r * math.sin(a), 77.6, 0.035, 1.92, 2.13, rot=a))


def capsule(name, r, length, cx, cy, z0, seg=24):
    q = [i / 6 * math.pi / 2 for i in range(7)]
    return lathe(name, [(r * math.sin(t), z0 + r - r * math.cos(t)) for t in q]
                 + [(r * math.cos(t), z0 + r + length + r * math.sin(t)) for t in q], cx=cx, cy=cy, seg=seg)


# Inside (hidden): four 2,000-litre propellant tanks, two MMH and two MON, 1,154 mm across and 2,542 mm tall (ESA;
# hemispherical ends assumed, places schematic).
TANK_R, TANK_H = 0.577, 2.542
for k in range(4):
    a = TAU * k / 4
    add('esm-tanks', k, capsule(f'esm_tank{k}', TANK_R, TANK_H - 2 * TANK_R, 1.05 * math.cos(a), 1.05 * math.sin(a), 77.35, seg=32))
# Two high-pressure helium tanks that push the propellants into the engines (ESA). Size and place not published: two
# spheres stacked on the module's axis, between the propellant tanks, schematic.
for k, z0 in enumerate((77.45, 78.4)):
    add('esm-helium-tanks', k, capsule(f'esm_helium{k}', 0.4, 0.0, 0.0, 0.0, z0, seg=32))
# Primary structure (hidden; NASA/Airbus 2014): six longerons that carry the propulsion pods and solar wings, the tank
# bulkhead the propellant and consumables tanks stand on, and the lower platform that carries the main engine and
# auxiliary thrusters. Thicknesses and heights schematic.
for k in range(6):
    a = TAU * k / 6
    add('esm-structure', 0, box(f'esm_longeron{k}', 1.9 * math.cos(a), 1.9 * math.sin(a), 76.95, 0.1, 0.1, 4.0, rot=a))
add('esm-structure', 0, lathe('esm_tank_bulkhead', cyl(1.84, 77.25, 77.33), seg=48))
add('esm-structure', 0, lathe('esm_lower_platform', cyl(1.84, 76.87, 76.95), seg=48))
# Consumables (hidden; ESA): four cylindrical water tanks with metal bellows, 240 L in all (60 L each: r 0.18 m,
# 0.6 m long), standing between the propellant tanks; three oxygen tanks (90 kg) and one nitrogen tank (30 kg),
# cylinders with domed ends, on top of the tank bulkhead. Sizes from the volumes, places schematic.
for k in range(4):
    a = TAU * k / 4 + math.pi / 4
    add('esm-water-tanks', k, capsule(f'esm_water{k}', 0.18, 0.47, 1.45 * math.cos(a), 1.45 * math.sin(a), 77.5))
for k in range(4):
    a = TAU * k / 4 + math.pi / 4
    add('esm-gas-tanks', k, capsule(f'esm_gas{k}', 0.22, 0.3, 1.05 * math.cos(a), 1.05 * math.sin(a), 79.65))

# Power electronics (hidden; ESA power page, NASA ESM page): the Power Conditioning and Distribution Unit, which
# regulates the wings' power and routes it to the equipment and to the crew module adapter, and the Solar Array Drive
# Electronics that steer the wings. Boxes, sizes and places schematic, above the tanks.
add('esm-power-units', 0, box('esm_pcdu', 1.3, 0.0, 80.5, 0.35, 0.55, 0.3))
add('esm-power-units', 0, box('esm_sade', -1.3, 0.0, 80.5, 0.3, 0.4, 0.22))


def arc_panel(name, r0, r1, a0, a1, z0, z1, seg=12):
    """A curved slab on the module's side, between radii r0-r1, angles a0-a1, heights z0-z1."""
    bm = bmesh.new()
    rings = []
    for i in range(seg + 1):
        a = a0 + (a1 - a0) * i / seg
        c, s = math.cos(a), math.sin(a)
        rings.append([bm.verts.new((r * c, r * s, z)) for r, z in ((r0, z0), (r1, z0), (r1, z1), (r0, z1))])
    for i in range(seg):
        for j in range(4):
            bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][(j + 1) % 4], rings[i][(j + 1) % 4]))
    bm.faces.new(list(reversed(rings[0])))
    bm.faces.new(rings[-1])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


# Six body-mounted radiators outside the module (ESA media kit; NASA/Airbus 2014: two coolant loops). Panel sizes and
# places schematic: between the RCS pods, above the folded wings' root.
for k in range(6):
    a = math.radians(60 * k + 30)
    add('esm-radiators', k, arc_panel(f'esm_radiator{k}', 2.0, 2.02, a - math.radians(20), a + math.radians(20), 79.0, 80.1))


def thruster(name, pos, direction, r=0.05, length=0.16):
    """A small bell pointing along `direction` from `pos`."""
    o = lathe(name, [(0, 0), (r * 0.45, 0), (r, -length), (0, -length)], seg=12)
    o.matrix_world = Matrix.Translation(pos) @ Vector((0, 0, -1)).rotation_difference(Vector(direction).normalized()).to_matrix().to_4x4()
    return o


# Eight 490 N auxiliary thrusters on the aft face around the main engine, in pairs (placement schematic).
for k in range(8):
    a = TAU * (k // 2) / 4 + math.pi / 4 + (0.12 if k % 2 else -0.12)
    add('esm-aux-thrusters', 0, thruster(f'esm_aux{k}', (1.45 * math.cos(a), 1.45 * math.sin(a), 76.85), (0, 0, -1), r=0.07, length=0.3))
# Twenty-four 220 N reaction control thrusters in six pods of four on the module's side (placement schematic).
for k in range(6):
    a = TAU * k / 6
    c = Vector((2.05 * math.cos(a), 2.05 * math.sin(a), 80.4))
    add('esm-rcs', k, box(f'esm_rcs_pod{k}', c.x, c.y, 80.25, 0.16, 0.3, 0.3, rot=a))
    t = Vector((-math.sin(a), math.cos(a), 0))
    for j, d in enumerate((t, -t, Vector((0, 0, 1)), Vector((0, 0, -1)))):
        add('esm-rcs', k, thruster(f'esm_rcs{k}_{j}', c + d * 0.15 + Vector((math.cos(a), math.sin(a), 0)) * 0.03, d))

# Crew module, inside the forward bay (hidden): the docking tunnel and the eleven parachutes, packed around it
# (NASA: 3 forward bay cover, 2 drogue, 3 pilot, 3 main). Pack sizes and places are schematic.
def cm_r(z):  # the capsule's cone radius at height z
    return 2.46 - (2.46 - 1.05) * (z - 81.6) / (84.15 - 81.6)


add('cm-docking-tunnel', 0, lathe('cm_tunnel', [(0, 83.3), (0.42, 83.3), (0.42, 84.45), (0.5, 84.45), (0.5, 84.53), (0, 84.53)], seg=48))
for kind, n, rad, r, h, a0 in (('cm-main-chutes', 3, 0.78, 0.28, 0.55, 90), ('cm-drogue-chutes', 2, 0.8, 0.17, 0.4, 30),
                                ('cm-pilot-chutes', 3, 0.95, 0.09, 0.22, 0), ('cm-fbc-chutes', 3, 0.6, 0.07, 0.16, 60)):
    for k in range(n):
        a = math.radians(a0 + (120 if n == 3 else 120) * k)
        z0 = 83.45
        add(kind, k, lathe(f'{kind}{k}', [(0, z0), (r * 0.85, z0), (r, z0 + 0.05), (r, z0 + h - 0.05), (r * 0.85, z0 + h), (0, z0 + h)],
                           cx=rad * math.cos(a), cy=rad * math.sin(a), seg=24))
# Mortars (NASA crew module page): the two drogues and three pilots are fired out of the forward bay by cannon-like
# mortars. One tube with its breech round each of those packs; NASA gives no count or size, so schematic.
for kind, n, rad, r, h, a0 in (('drogue', 2, 0.8, 0.17, 0.4, 30), ('pilot', 3, 0.95, 0.09, 0.22, 0)):
    for k in range(n):
        a = math.radians(a0 + 120 * k)
        r0, z0, z1 = r + 0.005, 83.41, 83.45 + h + 0.02
        add('cm-chute-mortars', 0, lathe(f'cm_mortar_{kind}{k}', [(0, z0 - 0.04), (r0 + 0.015, z0 - 0.04), (r0 + 0.015, z1), (r0, z1), (r0, z0), (0, z0)],
                                         cx=rad * math.cos(a), cy=rad * math.sin(a), seg=24))
# Twelve reaction control thrusters on the capsule's cone, in six pairs (placement and directions schematic).
for k in range(6):
    a = math.radians(60 * k + 15)
    for j, sgn in enumerate((-1, 1)):
        b = a + sgn * 0.08
        r = cm_r(83.2) + 0.01
        t = Vector((-math.sin(b), math.cos(b), 0)) * sgn
        add('cm-rcs', 0, thruster(f'cm_rcs{k}_{j}', (r * math.cos(b), r * math.sin(b), 83.2), t + Vector((math.cos(b), math.sin(b), 0)) * 0.6, r=0.04, length=0.1))
# Windows and side hatch on the capsule's cone (NASA: four cone windows of three panes each, plus a window in the side
# hatch and one in the docking hatch). Sizes and places are schematic; they sit between the thruster pairs.
CONE_TILT = math.atan2(2.46 - 1.05, 84.15 - 81.6)
# The side hatch faces the fairing's own hatch (NASA's mesh "Hatch", centred at 251.8 degrees and z 82.22).
HATCH_A, HATCH_Z = math.radians(251.8), 82.25


def cone_panel(name, ang, zc, w, h, t, out=0.0):
    """A flat panel lying on the capsule's cone, facing outward, centred at height zc."""
    o = box(name, 0, 0, -t / 2, 1, 1, 1)
    o.scale = (1, 1, 1)
    r = cm_r(zc) + out
    o.matrix_world = (Matrix.Translation((r * math.cos(ang), r * math.sin(ang), zc)) @ Matrix.Rotation(ang, 4, 'Z')
                      @ Matrix.Rotation(-CONE_TILT, 4, 'Y') @ Matrix.Diagonal((t, w, h, 1)))
    return o


for k, deg in enumerate((45, 105, 225, 285)):
    add('cm-windows', 0, cone_panel(f'cm_window{k}', math.radians(deg), 83.0, 0.3, 0.26, 0.03, 0.005))
add('cm-side-hatch', 0, cone_panel('cm_hatch', HATCH_A, HATCH_Z, 0.95, 1.0, 0.05, 0.01))


def mesh_from(name, verts, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)  # each block is closed: point every face outward
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def slab(verts, faces, grid_lo, grid_hi):
    """Close a block between two (rows x cols) grids of points: the outer face, the inner face and four sides."""
    rows, cols = len(grid_lo), len(grid_lo[0])
    base = len(verts)
    for g in (grid_lo, grid_hi):
        for row in g:
            verts.extend(row)
    lo = lambda i, j: base + i * cols + j
    hi = lambda i, j: base + rows * cols + i * cols + j
    for i in range(rows - 1):
        for j in range(cols - 1):
            faces.append((lo(i, j), lo(i, j + 1), lo(i + 1, j + 1), lo(i + 1, j)))
            faces.append((hi(i, j), hi(i + 1, j), hi(i + 1, j + 1), hi(i, j + 1)))
    for i in range(rows - 1):
        faces.append((lo(i, 0), lo(i + 1, 0), hi(i + 1, 0), hi(i, 0)))
        faces.append((lo(i, cols - 1), hi(i, cols - 1), hi(i + 1, cols - 1), lo(i + 1, cols - 1)))
    for j in range(cols - 1):
        faces.append((lo(0, j), hi(0, j), hi(0, j + 1), lo(0, j + 1)))
        faces.append((lo(rows - 1, j), lo(rows - 1, j + 1), hi(rows - 1, j + 1), hi(rows - 1, j)))


# Heat shield's outer surface (NASA, crew module page): 186 Avcoat blocks, each machined to its own shape, bonded to
# the titanium skeleton and composite skin, the gaps between them filled with adhesive. The block layout is not
# published: here six rings, the counts set by each ring's area so they add up to 186. Blocks stand 2.5 cm proud.
HS = [(0, 81.05), (1.4, 81.1), (2.3, 81.2), (2.51, 81.32)]


def hs_z(r):
    for (r0, z0), (r1, z1) in zip(HS, HS[1:]):
        if r <= r1:
            return z0 + (z1 - z0) * (r - r0) / (r1 - r0)
    return HS[-1][1]


verts, faces = [], []
edges = [0, 0.42, 0.84, 1.26, 1.68, 2.08, 2.45]
counts = [5, 16, 26, 36, 47, 56]
GAP = 0.008
for (r0, r1), n in zip(zip(edges, edges[1:]), counts):
    rr0 = r0 + GAP if r0 else 0.0
    rr1 = r1 - GAP
    for k in range(n):
        ga = GAP / max((r0 + r1) / 2, 0.2)
        a0, a1 = TAU * k / n + ga + (0.3 * (counts.index(n) % 2)), TAU * (k + 1) / n - ga + (0.3 * (counts.index(n) % 2))
        lo, hi = [], []
        for i in range(3):
            r = rr0 + (rr1 - rr0) * i / 2
            row_lo, row_hi = [], []
            for j in range(5):
                a = a0 + (a1 - a0) * j / 4
                z = hs_z(r)
                row_lo.append((r * math.cos(a), r * math.sin(a), z - 0.025))
                row_hi.append((r * math.cos(a), r * math.sin(a), z + 0.01))
            lo.append(row_lo)
            hi.append(row_hi)
        slab(verts, faces, lo, hi)
add('orion-heatshield-blocks', 0, mesh_from('hs_blocks', verts, faces))
print('heat shield blocks', sum(counts))

# Back shell tiles (NASA): about 1,300 AETB-8 tiles, on average 20 x 20 cm, many of a standard size. The layout is not
# published: here rows of 20 cm tiles up the model's cone, skipping the windows, the side hatch and the thruster pairs.
# Tiles stand 1.2 cm proud of the shell. The rows above FBC_Z belong to the forward bay cover.
verts, faces = [], []
fbc_verts, fbc_faces = [], []
n_fbc = 0
CB, CT = (2.46, 81.6), (1.05, 84.15)
slant = math.hypot(CB[0] - CT[0], CT[1] - CB[1])
tr, tz = (CT[0] - CB[0]) / slant, (CT[1] - CB[1]) / slant   # up the slant
nr, nz = tz, -tr                                             # outward normal in (r, z)
TILE, TGAP = 0.2, 0.006
rows = int(slant // TILE)
skips = [(math.radians(d), 83.0, 0.25, 0.23) for d in (45, 105, 225, 285)] + [(HATCH_A, HATCH_Z, 0.58, 0.6)]
skips += [(math.radians(60 * k + 15), 83.2, 0.28, 0.14) for k in range(6)]
n_tiles = 0
for i in range(rows):
    s0 = (slant - rows * TILE) / 2 + i * TILE + TGAP
    s1 = s0 + TILE - 2 * TGAP
    rm = CB[0] + tr * (s0 + s1) / 2
    zm = CB[1] + tz * (s0 + s1) / 2
    n = max(6, round(TAU * rm / TILE))
    off = (i % 2) * 0.5
    for k in range(n):
        ac = TAU * (k + 0.5 + off) / n
        if any(abs(math.remainder(ac - a, TAU)) * rm < w and abs(zm - z) < h for a, z, w, h in skips):
            continue
        ga = TGAP / rm
        a0, a1 = TAU * (k + off) / n + ga, TAU * (k + 1 + off) / n - ga
        lo, hi = [], []
        for s in (s0, s1):
            r = CB[0] + tr * s
            z = CB[1] + tz * s
            row_lo, row_hi = [], []
            for j in range(3):
                a = a0 + (a1 - a0) * j / 2
                for d, row in ((0.012, row_lo), (-0.01, row_hi)):
                    row.append(((r + nr * d) * math.cos(a), (r + nr * d) * math.sin(a), z + nz * d))
            lo.append(row_lo)
            hi.append(row_hi)
        if zm > FBC_Z:
            slab(fbc_verts, fbc_faces, lo, hi)
            n_fbc += 1
        else:
            slab(verts, faces, lo, hi)
            n_tiles += 1
add('cm-backshell-tiles', 0, mesh_from('cm_tiles', verts, faces))
add('cm-forward-bay-cover', 0, mesh_from('cm_fbc_tiles', fbc_verts, fbc_faces))
print('back shell tiles', n_tiles, 'forward bay cover tiles', n_fbc, 'FBC_Z', round(FBC_Z, 3))
add('cm-windows', 0, cone_panel('cm_hatch_window', HATCH_A, HATCH_Z + 0.15, 0.22, 0.2, 0.03, 0.035))
# Inside the cabin (hidden): four seats, commander and pilot on one side of the hatch opening, the two mission
# specialists on the other (NASA). The crew lie on their backs, knees bent 90 degrees, feet on foot pans; seat shapes
# and places schematic.
# Laid out facing +x, then turned so the feet point at the side hatch.
for k, y in enumerate((-1.0, -0.4, 0.4, 1.0)):
    for o in (box(f'cm_seat_back{k}', -0.45, y, 81.75, 1.0, 0.5, 0.08),
              box(f'cm_seat_legs{k}', 0.09, y, 81.75, 0.08, 0.5, 0.45),
              box(f'cm_seat_feet{k}', 0.33, y, 82.15, 0.4, 0.5, 0.05)):
        o.matrix_world = Matrix.Rotation(HATCH_A, 4, 'Z') @ o.matrix_basis
        add('cm-seats', k, o)
# Pressure vessel (hidden, inside the outer shell; NASA crew module page): seven aluminium alloy elements welded at
# Michoud, three cone panels from AMRO and the barrel, tunnel, forward and aft bulkheads from Ingersoll. The tunnel is
# the docking tunnel part; the other six are here, the cone's three panels split at their weld lines. Shape and
# sizes schematic, kept inside the shell and around the seats.
def sector(name, profile, a0, a1, seg=24):
    verts, faces = [], []
    for r, z in profile:
        for j in range(seg + 1):
            a = a0 + (a1 - a0) * j / seg
            verts.append((r * math.cos(a), r * math.sin(a), z))
    for i in range(len(profile) - 1):
        for j in range(seg):
            q = i * (seg + 1) + j
            faces.append((q, q + 1, q + seg + 2, q + seg + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


PV_R, PV_TOP_R, PV_TOP = 2.25, 1.3, 83.3
add('cm-pressure-vessel', 0, lathe('cm_pv_aft', [(0, 81.48), (1.2, 81.52), (PV_R, 81.6)], seg=96))
add('cm-pressure-vessel', 0, lathe('cm_pv_barrel', [(PV_R, 81.6), (PV_R, 81.85)], seg=96))
for k in range(3):
    gap = 0.012 / PV_R
    add('cm-pressure-vessel', 0, sector(f'cm_pv_cone{k}', [(PV_R, 81.85), (PV_TOP_R, PV_TOP)], TAU * k / 3 + gap, TAU * (k + 1) / 3 - gap, seg=40))
add('cm-pressure-vessel', 0, lathe('cm_pv_fwd', [(0.45, PV_TOP), (PV_TOP_R, PV_TOP)], seg=96))
# Crew module uprighting system (hidden, on top of the capsule above the parachute packs): five airbags packed in
# containers (NASA) and five composite-overwrapped helium bottles that inflate them (ARDE, per NASA's SLS guide).
# Container and bottle sizes and places schematic.
for k in range(5):
    a = TAU * k / 5 + math.radians(18)
    add('cm-uprighting-bags', k, lathe(f'cm_cmus_bag{k}', [(0, 84.02), (0.12, 84.02), (0.12, 84.14), (0, 84.14)],
                                       cx=0.85 * math.cos(a), cy=0.85 * math.sin(a), seg=20))
    b = a + TAU / 10
    add('cm-uprighting-helium', k, lathe(f'cm_cmus_he{k}', [(0.09 * math.sin(math.pi * i / 8), 84.03 + 0.09 - 0.09 * math.cos(math.pi * i / 8)) for i in range(9)],
                                         cx=0.6 * math.cos(b), cy=0.6 * math.sin(b), seg=16))
add('esm-engine', 0, lathe('esm_engine', [(0, 75.5), (0.48, 75.5), (0.42, 75.9), (0.2, 76.45), (0.24, 76.85), (0, 76.85)], seg=48))

# Orion stage adapter: Artemis I carried ten CubeSats bolted inside it.
# NASA: the dispensers sit on mounting brackets in the adapter, and one more slot holds the deployment system's avionics
# unit. Slots spread evenly here; the real layout was not found.
for k in range(11):
    a = TAU * (k + 0.5) / 11
    if k < 10:
        add('osa-cubesats', 0, box(f'cubesat{k}', 2.15 * math.cos(a), 2.15 * math.sin(a), 75.55, 0.25, 0.37, 0.24, rot=a))
    else:
        add('osa-avionics', 0, box('osa_avionics', 2.2 * math.cos(a), 2.2 * math.sin(a), 75.55, 0.3, 0.3, 0.2, rot=a))
    add('osa-brackets', 0, box(f'osa_bracket{k}', 2.15 * math.cos(a), 2.15 * math.sin(a), 75.49, 0.44, 0.42, 0.06, rot=a))
# Frangible joint at the top of the LVSA, where the core stage and adapter let go of the upper stack (size schematic).
add('lvsa-frangible-joint', 0, lathe('lvsa_fj', [(2.52, 72.12), (2.64, 72.12), (2.64, 72.3), (2.52, 72.3), (2.52, 72.12)], seg=128))

# Interim Cryogenic Propulsion Stage inside the stage adapter: LH2 tank dome, LOX tank, RL10 engine.
add('icps-lh2', 0, lathe('icps_lh2', [(0, 71.3), (1.3, 71.45), (2.1, 71.8), (2.5, 72.3), (2.5, 75.35), (0, 75.35)], seg=64))
lox = [(0, 68.75)] + [(1.6 * math.sin(t), 70.0 - 1.25 * math.cos(t)) for t in [i * math.pi / 16 for i in range(1, 16)]] + [(0, 71.25)]
add('icps-lox', 0, lathe('icps_lox', lox, seg=48))
# RL10B-2, shown with its nozzle extension deployed: three carbon-carbon cones, about 2.5 m long and 2.1 m across
# at the exit (IAC-18 paper). The engine above it (chamber, fixed nozzle, pumps) is one simplified shape.
add('rl10', 0, lathe('rl10', [(0, 67.2), (0.44, 67.2), (0.2, 67.75), (0.3, 67.9), (0.36, 68.6), (0, 68.7)], seg=64))
for k, (z0, z1, r0, r1) in enumerate(((64.7, 65.57, 1.07, 0.87), (65.53, 66.4, 0.89, 0.66), (66.36, 67.22, 0.68, 0.43))):
    add('rl10-nozzle-ext', k, lathe(f'rl10_ext{k}', [(r0 - 0.025, z0), (r0, z0), (r1, z1), (r1 - 0.025, z1), (r0 - 0.025, z0)], seg=64))

# Core stage: 8.4 m, foam-covered tanks; the intertank is the only bolted section, stiffened by stringers.
add('core-engine-section', 0, lathe('engine_section', cyl(CORE_R, 5.5, 12.4), seg=128))
add('core-heat-shield', 0, lathe('heat_shield', [(0, 5.35), (CORE_R - 0.05, 5.35), (CORE_R - 0.05, 5.5), (0, 5.5)], seg=128))

# Inside the engine section (hidden): the bolted thrust structure the engines hang from, one TVC platform per engine
# on top of it with its hydraulic power unit, and five helium bottles. Layout schematic, from NASA's descriptions.
ENG_X, ENG_Y = (2.04, -2.04), (-1.87, 2.2)
for x in ENG_X:
    for y in ENG_Y:
        add('thrust-structure', 0, box(f'thrust_post{x}{y}', x, y, 5.5, 0.55, 0.55, 2.0))
for y in ENG_Y:
    add('thrust-structure', 0, box(f'thrust_beam_x{y}', 0, y, 7.5, 7.6, 0.4, 0.5))
for x in ENG_X:
    add('thrust-structure', 0, box(f'thrust_beam_y{x}', x, 0.165, 7.5, 0.4, 7.4, 0.5))
add('thrust-structure', 0, lathe('thrust_ring', [(3.8, 7.5), (CORE_R - 0.1, 7.5), (CORE_R - 0.1, 8.0), (3.8, 8.0), (3.8, 7.5)], seg=96))
for k, (x, y) in enumerate((x, y) for x in ENG_X for y in ENG_Y):
    add('tvc-platform', k, box(f'tvc_platform{k}', x, y, 8.0, 1.5, 1.2, 0.08))
    add('capu', k, lathe(f'capu{k}', [(0, 8.08), (0.16, 8.08), (0.2, 8.2), (0.2, 8.5), (0.12, 8.62), (0, 8.62)], cx=x + 0.35 * math.copysign(1, x), cy=y, seg=24))
    add('capu', k, box(f'capu_hx{k}', x - 0.3 * math.copysign(1, x), y, 8.08, 0.4, 0.5, 0.3))  # exhaust heat exchanger
for k in range(5):
    a = TAU * (k + 0.5) / 5 + 0.3
    add('helium-bottles', k, lathe(f'he{k}', [(0, 9.0), (0.22, 9.06), (0.3, 9.25), (0.3, 9.95), (0.22, 10.14), (0, 10.2)], cx=3.3 * math.cos(a), cy=3.3 * math.sin(a), seg=24))
# Weld lands as square lips, so their edges stay sharp and the bands between them shade flat.
# Tanks as their welded barrels (5 for LH2, 2 for LOX), each with a weld land at its upper joint.
def barrels(pid, z0, z1, n):
    step = (z1 - z0) / n
    for k in range(n):
        lo, hi = z0 + k * step, z0 + (k + 1) * step
        prof = [(CORE_R, lo), (CORE_R, hi - 0.06)]
        prof += [(CORE_R + 0.025, hi - 0.06), (CORE_R + 0.025, hi), (CORE_R, hi)] if k < n - 1 else [(CORE_R, hi)]
        add(pid, k, lathe(f'{pid}{k}', prof, seg=128))


barrels('core-lh2-tank', 12.4, 44.6, 5)
add('intertank', 0, lathe('intertank', [(CORE_R, 44.6), (CORE_R, 50.8)], ridges=96, ridge=0.035))
barrels('core-lox-tank', 50.8, 61.0, 2)


# The four domes that close the tanks (shape schematic: elliptical, 2.2 m deep), hidden inside the neighbouring sections.
def dome(name, z0, depth):
    r = CORE_R - 0.03
    prof = [(r * math.cos(t), z0 + depth * math.sin(t)) for t in (math.pi / 2 * i / 12 for i in range(13))]
    return lathe(name, prof, seg=96)


add('lh2-aft-dome', 0, dome('lh2_aft_dome', 12.4, -2.2))
add('lh2-fwd-dome', 0, dome('lh2_fwd_dome', 44.6, 2.2))
add('lox-aft-dome', 0, dome('lox_aft_dome', 50.8, -2.2))
add('lox-fwd-dome', 0, dome('lox_fwd_dome', 61.0, 2.2))
# Seven machined rings join the core's sections (NASA SLS Reference Guide figure: engine section 1, LH2 tank 2,
# intertank none, LOX tank 2, forward skirt 2). Each tank's pair sits where its domes meet the barrels; the skirt's at
# both ends; the engine section's at its forward end (which end is not said). Cross-section schematic: 30 cm tall,
# 7.5 cm deep, inside the foam-covered wall.
for k, (z0, z1) in enumerate(((12.1, 12.4), (12.4, 12.7), (44.3, 44.6), (50.8, 51.1), (60.7, 61.0), (61.0, 61.3), (63.8, 64.1))):
    add('core-rings', k, lathe(f'core_ring{k}', [(CORE_R - 0.08, z0), (CORE_R - 0.005, z0), (CORE_R - 0.005, z1), (CORE_R - 0.08, z1), (CORE_R - 0.08, z0)], seg=128))
# Intertank thrust beam: one I-beam across the intertank between the two booster forward-attach fittings
# (NASA's Box1274/Box1276 at x = +-4.2, z 46.6-48.1).
add('intertank-thrust-beam', 0, box('beam_web', 0, 0, 46.85, 8.2, 0.12, 1.0))
for z in (46.8, 47.82):
    add('intertank-thrust-beam', 0, box(f'beam_flange{z}', 0, 0, z, 8.2, 0.7, 0.1))
# NASA's feedlines are only their clamps and intertank fairings: rebuild the two pipes, sized to the clamps
# (inner diameter about 0.42 m), from the fairing down into the engine section.
for k, y in ((0, 4.67), (1, -4.50)):
    add('lox-feedline', k, lathe(f'lox_feed_pipe{k}', cyl(0.2, 11.8, 46.15), cx=0, cy=y, seg=32))
# LOX outlets: from the aft dome's low point out through the intertank wall to the two feedlines (routing schematic).
for k, sgn in enumerate((-1, 1)):
    y_in, z_dome = sgn * 1.9, 50.8 - 2.2 * math.sqrt(1 - (1.9 / (CORE_R - 0.03)) ** 2)
    pipe = lathe(f'lox_out_v{k}', cyl(0.2, 47.4, z_dome + 0.05), cx=0, cy=y_in, seg=24)
    add('lox-outlets', k, pipe)
    run = lathe(f'lox_out_h{k}', cyl(0.2, 0, abs(4.45 - 1.9)), seg=24)
    run.matrix_world = Matrix.Translation((0, y_in, 47.4)) @ Matrix.Rotation(-sgn * math.pi / 2, 4, 'X')
    add('lox-outlets', k, run)
    add('lox-outlets', k, lathe(f'lox_out_elbow{k}', [(0, 47.2), (0.26, 47.2), (0.26, 47.62), (0, 47.62)], cx=0, cy=y_in, seg=24))


def pipe(name, pts, r, seg=20):
    """Straight runs between points, with a ball at each bend so the elbows close."""
    parts = []
    for k, (a, b) in enumerate(zip(pts, pts[1:])):
        a, b = Vector(a), Vector(b)
        run = lathe(f'{name}_{k}', cyl(r, 0, (b - a).length), seg=seg)
        run.matrix_world = Matrix.Translation(a) @ Vector((0, 0, 1)).rotation_difference(b - a).to_matrix().to_4x4()
        parts.append(run)
    for k, p in enumerate(pts[1:-1]):
        ring = [(r * math.sin(t), p[2] - r * math.cos(t)) for t in (math.pi * i / 8 for i in range(9))]
        parts.append(lathe(f'{name}_bend{k}', ring, cx=p[0], cy=p[1], seg=seg))
    return parts


# Solar array drive mechanisms (ESA): each wing turns on two axes, the inner one through -35 to +25 degrees, the outer
# one all the way round, with power passing through the rotating joints. One per wing at its root; place and size
# schematic.
for k in range(4):
    a = TAU * (k + 0.5) / 4
    add('esm-sadm', k, box(f'esm_sadm_plate{k}', 2.02 * math.cos(a), 2.02 * math.sin(a), 77.3, 0.04, 0.26, 0.26, rot=a))
    for o in pipe(f'esm_sadm{k}', [(2.04 * math.cos(a), 2.04 * math.sin(a), 77.43), (2.2 * math.cos(a), 2.2 * math.sin(a), 77.43)], 0.08, seg=20):
        add('esm-sadm', k, o)


# Propellant feed in the engine section (hidden). The hydrogen leaves the aft dome through a manifold at its low
# point and runs to each engine in its own line; the two oxygen downcomers each split in two. Every engine line
# carries a prevalve. Lines end on the low-pressure pump inlets; routing and pipe sizes are schematic.
def lp_inlet(i, ang):
    x, y = engine_xy[i]
    out = math.atan2(y, x)
    return x + 0.92 * math.cos(out + ang), y + 0.92 * math.sin(out + ang)


add('lh2-aft-manifold', 0, lathe('lh2_manifold', [(0, 8.62), (0.2, 8.62), (0.3, 8.7), (0.3, 9.6), (0.42, 9.8), (0.42, 10.25), (0, 10.25)], seg=40))
for i in engine_xy:
    fx, fy = lp_inlet(i, 0.8)
    a = math.atan2(fy, fx)
    for o in pipe(f'lh2_feed{i}', [(0.3 * math.cos(a), 0.3 * math.sin(a), 8.8), (fx, fy, 8.8), (fx, fy, 5.15)], 0.1):
        add('lh2-engine-feedlines', i, o)
    add('lh2-prevalves', i, lathe(f'lh2_prevalve{i}', [(0, 6.2), (0.13, 6.2), (0.17, 6.28), (0.17, 6.52), (0.13, 6.6), (0, 6.6)], cx=fx, cy=fy, seg=24))
    add('lh2-prevalves', i, box(f'lh2_prevalve_act{i}', fx + 0.22 * math.cos(a), fy + 0.22 * math.sin(a), 6.3, 0.18, 0.14, 0.2, rot=a))
    ox, oy = lp_inlet(i, -0.8)
    yd = 4.67 if oy > 0 else -4.50  # the downcomer on this engine's side
    tee = (0, math.copysign(3.5, yd), 10.6)
    route = [tee, (ox, oy, 10.6), (ox, oy, 5.1)]
    if ox > 0:  # the downcomer's turn into the engine section goes with the line on the +x side
        route = [(0, yd, 11.8), (0, yd, 10.6)] + route
    for o in pipe(f'lox_feed{i}', route, 0.11):
        add('lox-engine-feedlines', i, o)
    add('lox-prevalves', i, lathe(f'lox_prevalve{i}', [(0, 6.2), (0.14, 6.2), (0.18, 6.28), (0.18, 6.52), (0.14, 6.6), (0, 6.6)], cx=ox, cy=oy, seg=24))
    b = math.atan2(oy, ox)
    add('lox-prevalves', i, box(f'lox_prevalve_act{i}', ox + 0.23 * math.cos(b), oy + 0.23 * math.sin(b), 6.3, 0.18, 0.14, 0.2, rot=b))
add('core-fwd-skirt', 0, lathe('fwd_skirt', [(CORE_R, 61.0), (CORE_R, 64.1)], ridges=96, ridge=0.025))

# Core avionics (hidden). NASA: the three flight computers sit in the forward skirt, the stage carries a redundant
# inertial navigation unit, and more avionics are spread through the intertank and the engine section. NASA does
# not list the boxes or their places, so these are schematic boxes on the inner wall, clear of the domes, the
# thrust beam, the oxygen outlets and the downcomers.
def wall_box(pid, inst, name, ang, z0, w, d, h, r=CORE_R - 0.27):
    add(pid, inst, box(name, r * math.cos(ang), r * math.sin(ang), z0, d, w, h, rot=ang))


for k in range(3):
    wall_box('core-flight-computers', k, f'fcc{k}', math.radians(150) + (k - 1) * 0.13, 62.3, 0.44, 0.3, 0.5)
wall_box('core-inu', 0, 'inu', math.radians(330), 62.3, 0.4, 0.34, 0.36)
for k in range(4):
    a = math.radians(45 + 90 * k)
    for j, dz in enumerate((0.0, 0.48)):
        wall_box('intertank-avionics', k, f'it_av{k}_{j}', a, 48.2 + dz, 0.6, 0.28, 0.4)
for k, a in enumerate((0.0, math.pi)):
    for j, da in enumerate((-0.09, 0.09)):
        wall_box('engine-section-avionics', k, f'es_av{k}_{j}', a + da, 8.7, 0.34, 0.28, 0.55)

# Cameras inside the LVSA that watch the ICPS separate (NASA SLS Reference Guide: two). NASA's model has the outer
# ones (engine section, intertank, forward skirt) but not these: places on the inner wall and housings schematic.
for k, a in enumerate((30, 210)):
    ang, r, z = math.radians(a), 2.95, 68.45
    add('lvsa-cameras', k, box(f'lvsa_cam{k}_body', r * math.cos(ang), r * math.sin(ang), z, 0.16, 0.14, 0.24, rot=ang))
    add('lvsa-cameras', k, lathe(f'lvsa_cam{k}_lens', cyl(0.045, z + 0.24, z + 0.3), cx=r * math.cos(ang), cy=r * math.sin(ang), seg=16))


# Turbopump insides (hidden in the housings): impellers at the pump end, a two-stage turbine at the top under the
# preburner whose gas drives it, and the shaft. Counts from the RS-25 references; sizes and spacing schematic.
def rotor(pid, i, cx, cy, impellers, turbine, z0, z1):
    add(pid + '-impellers', i, lathe(f'{pid}_shaft{i}', cyl(0.03, z0, z1), cx=cx, cy=cy, seg=12))
    for k, (z, r) in enumerate(impellers):
        add(pid + '-impellers', i, lathe(f'{pid}_imp{i}{k}', [(0, z), (r, z + 0.01), (r * 0.55, z + 0.06), (0, z + 0.07)], cx=cx, cy=cy, ridges=12, ridge=0.012))
    for k, z in enumerate(turbine):
        add(pid + '-turbine', i, lathe(f'{pid}_turb{i}{k}', [(0, z), (0.19, z), (0.19, z + 0.05), (0, z + 0.05)], cx=cx, cy=cy, ridges=40, ridge=0.02))


# Preburner and main injector details (hidden inside the powerhead). NTRS 19850008631: the fuel preburner injector has
# 264 concentric (coaxial) elements and three baffles and is lit by its own augmented spark igniter; NTRS 19840011401:
# both preburners have coaxial elements and three radial baffles, the main injector one circular and five radial
# baffles. No NASA count found for the oxidizer preburner's elements (a US patent gives 120). Sizes schematic.
def injector(pid, i, cx, cy, n, r_out, z, r_in=0.04, h=0.05):
    """A faceplate at z with n coaxial elements standing on it in rings between r_in and r_out."""
    add(pid, i, lathe(f'{pid}_face{i}', cyl(r_out + 0.012, z - 0.012, z), cx=cx, cy=cy, seg=40))
    rings = max(1, round((r_out - r_in) / 0.017) + 1)
    radii = [r_in + (r_out - r_in) * k / max(1, rings - 1) for k in range(rings)]
    counts = [round(n * r / sum(radii)) for r in radii]
    counts[-1] += n - sum(counts)
    for k, (rr, m) in enumerate(zip(radii, counts)):
        for e in range(m):
            a = TAU * (e + 0.5 * (k % 2)) / m
            add(pid, i, lathe(f'{pid}_el{i}_{k}_{e}', cyl(0.004, z, z + h), cx=cx + rr * math.cos(a), cy=cy + rr * math.sin(a), seg=6))


def baffles(pid, i, cx, cy, z, depth, r0, r1, radial, ring=None, rot=0.0):
    """Radial baffle plates hanging below a faceplate at z, and optionally a circular one at radius ring."""
    for k in range(radial):
        a = rot + TAU * k / radial
        rm = (r0 + r1) / 2
        add(pid, i, box(f'{pid}_rad{i}_{k}', cx + rm * math.cos(a), cy + rm * math.sin(a), z - depth, r1 - r0, 0.008, depth, rot=a))
    if ring:
        add(pid, i, lathe(f'{pid}_ring{i}', [(ring - 0.004, z - depth), (ring + 0.004, z - depth), (ring + 0.004, z), (ring - 0.004, z)], cx=cx, cy=cy, seg=48))


# RS-25 above the nozzle (top at z 4.09, r 0.34), hidden inside the boattail: sizes from published figures
# (throat 0.26 m, chamber 0.45 m, pump envelopes), layout around the engine axis simplified.
for i, (x, y) in engine_xy.items():
    out = math.atan2(y, x)  # away from the core's axis

    def at(r, ang):
        return x + r * math.cos(out + ang), y + r * math.sin(out + ang)

    add('rs25-mcc', i, lathe(f'mcc{i}', [(0, 4.05), (0.36, 4.05), (0.31, 4.18), (0.2, 4.32), (0.28, 4.45), (0.29, 4.72), (0, 4.72)], cx=x, cy=y, seg=48))
    # Inside the chamber (hidden): the liner with its ~390 cooling channels as a pattern, the main injector's coaxial
    # elements in rings on the faceplate (count schematic) and the augmented spark igniter at its centre.
    add('rs25-mcc-liner', i, lathe(f'mcc_liner{i}', [(0.33, 4.07), (0.29, 4.18), (0.185, 4.32), (0.26, 4.45), (0.27, 4.64)], cx=x, cy=y, ridges=390, ridge=0.006))
    # The nozzle's 1,080 coolant tubes as a ribbed skin just inside NASA's nozzle (profile sampled from its mesh).
    tubes = [(1.10, 0.9), (1.045, 1.376), (0.952, 1.919), (0.834, 2.461), (0.77, 2.733), (0.675, 3.004), (0.556, 3.275),
             (0.43, 3.547), (0.30, 3.818), (0.225, 4.05)]
    add('rs25-nozzle-tubes', i, lathe(f'noz_tubes{i}', [(r - 0.012, z) for r, z in tubes], cx=x, cy=y, ridges=1080, ridge=0.008))
    add('rs25-main-injector', i, lathe(f'inj_face{i}', cyl(0.27, 4.63, 4.65), cx=x, cy=y, seg=48))
    for ring_k in range(1, 11):
        rr = 0.021 * ring_k + 0.025
        n = round(TAU * rr / 0.021)
        for e in range(n):
            a = TAU * (e + 0.5 * (ring_k % 2)) / n
            add('rs25-main-injector', i, lathe(f'inj_el{i}_{ring_k}_{e}', cyl(0.006, 4.65, 4.715), cx=x + rr * math.cos(a), cy=y + rr * math.sin(a), seg=6))
    baffles('rs25-main-injector-baffles', i, x, y, 4.63, 0.07, 0.125, 0.255, 5, ring=0.12)
    add('rs25-asi', i, lathe(f'asi{i}', [(0, 4.6), (0.012, 4.6), (0.012, 4.65), (0.028, 4.66), (0.028, 4.715), (0, 4.715)], cx=x, cy=y, seg=16))
    add('rs25-hgm', i, lathe(f'hgm{i}', [(0, 4.72), (0.45, 4.72), (0.5, 4.8), (0.5, 5.0), (0.4, 5.12), (0, 5.12)], cx=x, cy=y, seg=48))
    # Oxidizer heat exchanger (hidden, inside the manifold): a coil in the manifold's oxidizer-side bowl, where the
    # oxidizer turbopump's turbine exhaust is turned onto it (NTRS 19950017018). Coil size and turns schematic.
    hx, hy = at(0.3, -1.9)
    coil = [(hx + 0.1 * math.cos(TAU * t / 12), hy + 0.1 * math.sin(TAU * t / 12), 4.79 + 0.18 * t / 48) for t in range(49)]
    for o in pipe(f'hex{i}', coil, 0.012, seg=8):
        add('rs25-hex', i, o)
    add('rs25-gimbal', i, lathe(f'gimbal{i}', [(0, 5.12), (0.24, 5.12), (0.24, 5.17), (0.13, 5.2), (0.15, 5.3), (0.13, 5.38), (0.26, 5.4), (0.26, 5.47), (0, 5.47)], cx=x, cy=y, seg=32))
    # High-pressure turbopumps hang beside the chamber, each under its preburner.
    cx, cy = at(0.66, 1.9)
    add('rs25-hpftp', i, lathe(f'hpftp{i}', [(0, 3.95), (0.15, 3.95), (0.25, 4.05), (0.275, 4.2), (0.275, 4.55), (0.22, 4.65), (0.25, 4.72), (0.25, 4.95), (0, 4.95)], cx=cx, cy=cy, seg=40))
    rotor('rs25-hpftp', i, cx, cy, ((4.1, 0.2), (4.25, 0.21), (4.4, 0.21)), (4.76, 4.85), 4.02, 4.92)
    add('rs25-fuel-preburner', i, lathe(f'fpb{i}', [(0, 4.95), (0.19, 4.95), (0.19, 5.12), (0.13, 5.25), (0, 5.3)], cx=cx, cy=cy, seg=32))
    injector('rs25-fpb-injector', i, cx, cy, 264, 0.165, 5.1, h=0.06)
    baffles('rs25-fpb-injector', i, cx, cy, 5.088, 0.06, 0.035, 0.17, 3)
    add('rs25-preburner-asi', i, lathe(f'fpb_asi{i}', [(0, 5.07), (0.012, 5.07), (0.012, 5.1), (0.024, 5.11), (0.024, 5.18), (0, 5.18)], cx=cx, cy=cy, seg=16))
    cx, cy = at(0.68, -1.9)
    add('rs25-hpotp', i, lathe(f'hpotp{i}', [(0, 4.05), (0.2, 4.05), (0.3, 4.15), (0.3, 4.55), (0.24, 4.65), (0.26, 4.72), (0.26, 4.92), (0, 4.92)], cx=cx, cy=cy, seg=40))
    rotor('rs25-hpotp', i, cx, cy, ((4.22, 0.23), (4.42, 0.15)), (4.75, 4.84), 4.1, 4.9)
    add('rs25-ox-preburner', i, lathe(f'opb{i}', [(0, 4.92), (0.16, 4.92), (0.16, 5.08), (0.11, 5.2), (0, 5.24)], cx=cx, cy=cy, seg=32))
    injector('rs25-opb-injector', i, cx, cy, 120, 0.13, 5.06, r_in=0.035, h=0.05)
    baffles('rs25-opb-injector', i, cx, cy, 5.048, 0.05, 0.03, 0.14, 3, rot=0.5)
    add('rs25-preburner-asi', i, lathe(f'opb_asi{i}', [(0, 5.03), (0.011, 5.03), (0.011, 5.06), (0.022, 5.07), (0.022, 5.13), (0, 5.13)], cx=cx, cy=cy, seg=16))
    # POGO suppression accumulator, just upstream of the oxidizer turbopump (Wikipedia, RS-25): no membrane, charged
    # with helium and with gaseous oxygen from the heat exchanger, baffles inside. Size, place and its stub schematic.
    ax, ay = at(1.0, -1.35)
    add('rs25-pogo', i, capsule(f'pogo{i}', 0.11, 0.12, ax, ay, 4.3, seg=24))
    for o in pipe(f'pogo_duct{i}', [(ax, ay, 4.36), (cx + (ax - cx) * 0.45, cy + (ay - cy) * 0.45, 4.36)], 0.04, seg=12):
        add('rs25-pogo', i, o)
    # Low-pressure pumps further out (45 x 60 cm and 45 x 45 cm).
    cx, cy = at(0.92, 0.8)
    add('rs25-lpftp', i, lathe(f'lpftp{i}', [(0, 4.55), (0.16, 4.55), (0.225, 4.65), (0.225, 5.0), (0.17, 5.15), (0, 5.15)], cx=cx, cy=cy, seg=32))
    cx, cy = at(0.92, -0.8)
    add('rs25-lpotp', i, lathe(f'lpotp{i}', [(0, 4.65), (0.16, 4.65), (0.225, 4.75), (0.225, 5.0), (0.15, 5.1), (0, 5.1)], cx=cx, cy=cy, seg=32))
    # Engine controller on the outboard side, below the manifold.
    cx, cy = at(0.62, 0)
    add('rs25-controller', i, box(f'controller{i}', cx, cy, 4.25, 0.22, 0.42, 0.45, rot=out))
    # Five propellant valves: main fuel, main oxidizer, chamber coolant, and one oxidizer valve per preburner.
    for k, (r, ang, z) in enumerate(((0.45, 1.3, 4.47), (0.45, -1.3, 4.47), (0.42, 2.5, 4.42), (0.55, 1.55, 5.13), (0.55, -1.55, 5.13))):
        cx, cy = at(r, ang)
        add('rs25-valves', i, lathe(f'valve{i}{k}', [(0, z), (0.07, z), (0.07, z + 0.14), (0.04, z + 0.14), (0.04, z + 0.22), (0, z + 0.22)], cx=cx, cy=cy, seg=20))
    # Two hydraulic actuators from the thrust structure down to the powerhead.
    for s in (-1, 1):
        bx, by = at(0.5, s * 2.55)
        tx, ty = at(0.95, s * 2.55)
        lo, hi = Vector((bx, by, 4.85)), Vector((tx, ty, 5.45))
        act = lathe(f'rs25_tvc{i}{s}', [(0, 0), (0.07, 0), (0.07, 0.45), (0.05, 0.47), (0.05, (hi - lo).length), (0, (hi - lo).length)], seg=20)
        act.matrix_world = Matrix.Translation(lo) @ Vector((0, 0, 1)).rotation_difference(hi - lo).to_matrix().to_4x4()
        add('rs25-tvc', i, act)

# Five-segment boosters, one profile per piece.
SEG = [6.6, 14.3, 22.0, 29.6, 37.3, 44.9]
for side, x in enumerate(SRB_X):
    # Nozzle, after NASA's QM-1 paper: exit cone, throat and nose (expansion ratio 7.2), flex bearing, cowl; the case's
    # aft dome above. Contours and the flex bearing's size are schematic; the exit-to-throat ratio follows the 7.2.
    add('srb-nozzle', side, lathe(f'srb_nozzle{side}', [(1.78, 0.35), (1.9, 0.35), (1.55, 1.3), (1.15, 2.6), (0.98, 3.6), (0.86, 3.6), (1.03, 2.6), (1.78, 0.35)], cx=x, seg=64))
    add('srb-nozzle-throat', side, lathe(f'srb_throat{side}', [(0.86, 3.6), (0.98, 3.6), (0.86, 4.35), (1.12, 5.3), (1.0, 6.3), (0.86, 6.3), (0.71, 4.35), (0.86, 3.6)], cx=x, seg=64))
    flex = [(1.12, 4.6)]
    for k in range(9):  # laminated: rubber and steel shims, shown as ridges
        flex += [(1.42 if k % 2 == 0 else 1.36, 4.6 + 0.08 * k)]
    flex += [(1.42, 5.32), (1.12, 5.32), (1.12, 4.6)]
    add('srb-flex-bearing', side, lathe(f'srb_flex{side}', flex, cx=x, seg=64))
    add('srb-nozzle-cowl', side, lathe(f'srb_cowl{side}', [(1.0, 3.75), (1.5, 3.95), (1.55, 4.55), (1.45, 4.55), (1.4, 4.05), (1.0, 3.85), (1.0, 3.75)], cx=x, seg=64))
    add('srb-aft-dome', side, lathe(f'srb_aft_dome{side}', [(1.42, 5.32)] + [(1.42 + (SRB_R - 0.01 - 1.42) * math.sin(t), 6.6 - 1.28 * math.cos(t)) for t in (math.pi / 2 * i / 10 for i in range(1, 11))], cx=x, seg=96))
    for k, a in enumerate((math.radians(75), math.radians(105))):  # two hydraulic power units between the actuators
        hx, hy = x + 1.85 * math.cos(a), 1.85 * math.sin(a)
        add('srb-hpu', side, box(f'srb_apu{side}{k}', hx, hy, 4.0, 0.42, 0.34, 0.5, rot=a))
        tx, ty = x + 1.72 * math.cos(a), 1.72 * math.sin(a)  # its hydrazine tank above
        add('srb-hpu', side, lathe(f'srb_n2h4_{side}{k}', [(0, 4.62), (0.15, 4.65), (0.22, 4.75), (0.22, 5.05), (0.15, 5.15), (0, 5.18)], cx=tx, cy=ty, seg=24))

# Separation: each booster hangs on four frangible bolts, one in the forward ball joint and one inside each of the
# three aft struts (NTRS 20240016417). Bolts placed at the ball fittings and the struts' middles; size schematic.
for side, (fx, struts) in enumerate(((-4.25, ((-4.47, -1.49, 6.77), (-4.52, 1.435, 6.71), (-4.3, 0.915, 6.715))),
                                     (4.27, ((4.51, -1.455, 6.9), (4.56, 1.435, 6.85), (4.27, 0.865, 6.855))))):
    x = SRB_X[side]  # this booster's axis (the case below is built here too)
    add('srb-sep-bolts', side, lathe(f'sep_fwd{side}', cyl(0.04, 48.08, 48.34), cx=fx, cy=-0.085, seg=16))
    for k, (bx, by, bz) in enumerate(struts):
        bolt = lathe(f'sep_aft{side}{k}', cyl(0.05, -0.09, 0.09), seg=16)
        bolt.matrix_world = Matrix.Translation((bx, by, bz)) @ Matrix.Rotation(math.pi / 2, 4, 'Y')
        add('srb-sep-bolts', side, bolt)
    add('srb-aft-skirt', side, lathe(f'srb_aft_skirt{side}', [(2.6, 2.0), (2.62, 2.15), (2.45, 3.0), (2.0, 5.5), (SRB_R + 0.02, 6.6)], cx=x, seg=96))
    for k in range(2):  # thrust vector control: rock and tilt actuators
        a = math.pi / 2 * k + math.pi / 4
        act = lathe(f'tvc{side}{k}', cyl(0.09, 0, 1.6), seg=16)
        act.matrix_world = Matrix.Translation((x + 1.25 * math.cos(a), 1.25 * math.sin(a), 3.4)) @ Matrix.Rotation(a, 4, 'Z') @ Matrix.Rotation(-0.35, 4, 'Y')
        add('srb-tvc', side, act)
    add('srb-aft-segment', side, lathe(f'srb_aft_seg{side}', [(SRB_R, SEG[0]), (SRB_R, SEG[1])], cx=x, seg=96))
    for k in range(3):
        add('srb-center-segment', side * 3 + k, lathe(f'srb_ctr_seg{side}{k}', [(SRB_R, SEG[k + 1]), (SRB_R, SEG[k + 2])], cx=x, seg=96))
    add('srb-fwd-segment', side, lathe(f'srb_fwd_seg{side}', [(SRB_R, SEG[4]), (SRB_R, SEG[5])], cx=x, seg=96))
    for k, z in enumerate(SEG[1:5]):
        add('srb-field-joints', side, lathe(f'srb_joint{side}{k}', [(SRB_R + 0.045, z - 0.16), (SRB_R + 0.045, z + 0.16)], cx=x, seg=96))
    add('srb-fwd-skirt', side, lathe(f'srb_fwd_skirt{side}', [(SRB_R, SEG[5]), (SRB_R, 48.7)], cx=x, seg=96))
    add('srb-nose', side, lathe(f'srb_nose{side}', [(SRB_R, 48.7), (1.83, 48.75), (0.56, 52.85), (0.5, 53.1), (0.36, 53.4), (0.16, 53.6), (0, 53.65)], cx=x, seg=96))


# Inside each booster (hidden). NASA's QM-1 paper (NTRS 20150016520): PBI-NBR case insulation, a 12-fin star grain
# in the forward segment, inhibitors on the centre segments' faces, the igniter in the forward segment. Thicknesses,
# bore and fin sizes are not published there: schematic.
GRAIN_R, BORE_R, FIN_R = SRB_R - 0.05, 0.6, 1.35


def star_grain(name, cx, z0, z1, fins=12, per=16):
    """Hollow propellant prism: round outside, star-shaped bore with `fins` slots cut outward."""
    n = fins * per
    ring_in, ring_out = [], []
    for j in range(n):
        a = TAU * j / n
        phase = (j % per) - per / 2
        r = FIN_R if abs(phase) <= 1 else (BORE_R + (FIN_R - BORE_R) * 0.35 if abs(phase) == 2 else BORE_R)
        ring_in.append((r * math.cos(a), r * math.sin(a)))
        ring_out.append((GRAIN_R * math.cos(a), GRAIN_R * math.sin(a)))
    verts = []
    for z in (z0, z1):
        verts += [(cx + px, py, z) for px, py in ring_out] + [(cx + px, py, z) for px, py in ring_in]
    faces = []
    for j in range(n):
        k = (j + 1) % n
        ob, ib, ot, it = 0, n, 2 * n, 3 * n
        faces += [(ob + j, ob + k, ot + k, ot + j), (ib + k, ib + j, it + j, it + k),  # outer, bore
                  (ot + j, ot + k, it + k, it + j), (ob + k, ob + j, ib + j, ib + k)]  # top, bottom
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new(name, me)
    scene.collection.objects.link(o)
    return o


def ring(name, cx, r0, r1, z0, z1, seg=64):
    return lathe(name, [(r0, z0), (r1, z0), (r1, z1), (r0, z1), (r0, z0)], cx=cx, seg=seg)


for side, x in enumerate(SRB_X):
    add('srb-insulation', side, ring(f'srb_ins{side}', x, GRAIN_R, SRB_R - 0.01, SEG[0] + 0.05, SEG[5] - 0.05, seg=96))
    add('srb-grain-star', side, star_grain(f'srb_star{side}', x, 41.6, SEG[5] - 0.25))
    add('srb-grain-star', side, ring(f'srb_fwd_grain{side}', x, BORE_R, GRAIN_R, SEG[4] + 0.08, 41.6))
    for k in range(4):  # aft segment and the three centre segments: round bore
        add('srb-grain', side, ring(f'srb_grain{side}{k}', x, BORE_R, GRAIN_R, SEG[k] + 0.08, SEG[k + 1] - 0.08))
    for k in range(1, 4):  # inhibitors on both faces of each centre segment's grain
        for j, z in enumerate((SEG[k] + 0.08, SEG[k + 1] - 0.08)):
            add('srb-inhibitors', side, ring(f'srb_inhib{side}{k}{j}', x, BORE_R + 0.05, GRAIN_R, z - 0.03, z + 0.03))
    # Igniter: a small rocket motor in the forward dome firing down the bore, with the safe-and-arm device on top.
    add('srb-igniter', side, lathe(f'srb_igniter{side}', [(0, SEG[5] - 1.25), (0.2, SEG[5] - 1.25), (0.28, SEG[5] - 1.1), (0.28, SEG[5] - 0.3), (0.45, SEG[5] - 0.25), (0.45, SEG[5] + 0.05), (0, SEG[5] + 0.05)], cx=x, seg=32))
    add('srb-igniter', side, box(f'srb_sa{side}', x + 0.25, 0, SEG[5] + 0.05, 0.3, 0.22, 0.2))
    # Booster avionics in the forward skirt (NASA: they talk to the SLS avionics, watch the booster and steer its
    # nozzle). NASA gives no count, size or layout: four boxes on a shelf ring against the skirt wall, schematic.
    add('srb-avionics', side, ring(f'srb_av_shelf{side}', x, SRB_R - 0.45, SRB_R - 0.03, 45.55, 45.6, seg=64))
    for k in range(4):
        a = TAU * (k + 0.5) / 4
        add('srb-avionics', side, box(f'srb_av{side}{k}', x + 1.5 * math.cos(a), 1.5 * math.sin(a), 45.6, 0.32, 0.5, 0.3, rot=a))


# ---------- 3. one mesh per clickable instance ----------

for o in list(bpy.data.objects):
    if o.type not in ('MESH', 'EMPTY'):
        bpy.data.objects.remove(o)

# Some NASA meshes are parents of others: un-parent everything first (keeping world positions), or joining a
# parent away would drop its children back into local coordinates.
bpy.context.view_layer.update()
world = {o.name: o.matrix_world.copy() for o in bpy.data.objects}
for o in bpy.data.objects:
    o.parent = None
for o in bpy.data.objects:
    o.matrix_world = world[o.name]
bpy.context.view_layer.update()

final = []
for (pid, inst), members in sorted(groups.items()):
    for m in members:
        if m.data.users > 1:
            m.data = m.data.copy()
    target = members[0]
    if len(members) > 1:
        with bpy.context.temp_override(active_object=target, selected_editable_objects=members, object=target):
            bpy.ops.object.join()
    bpy.context.view_layer.update()
    target.data.transform(target.matrix_world)
    # Bake into the vertices and zero every transform, including the keyframes and delta transforms the 3ds Max
    # import left (the exporter would otherwise re-apply them).
    target.animation_data_clear()
    target.location = target.delta_location = (0, 0, 0)
    target.rotation_mode = 'XYZ'
    target.rotation_euler = target.delta_rotation_euler = (0, 0, 0)
    target.rotation_quaternion = target.delta_rotation_quaternion = (1, 0, 0, 0)
    target.scale = target.delta_scale = (1, 1, 1)
    if target.data.materials:
        target.data.materials.clear()
    target.name = f'{pid}#{inst}'
    target['part'] = pid
    target['inst'] = inst
    final.append(target)

for o in list(bpy.data.objects):
    if o not in final:
        bpy.data.objects.remove(o)

total = 0
for o in final:
    tris = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if tris > MAX_TRIS:
        mod = o.modifiers.new('decimate', 'DECIMATE')
        mod.ratio = MAX_TRIS / tris
        with bpy.context.temp_override(active_object=o, object=o):
            bpy.ops.object.modifier_apply(modifier=mod.name)
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(40))
    after = sum(len(p.vertices) - 2 for p in o.data.polygons)
    total += after
    print(f'{o.name:28s} {tris:8d} -> {after:7d}')
print('instances', len(final), 'parts', len({o["part"] for o in final}), 'triangles', total)

bpy.ops.export_scene.gltf(
    filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_extras=True,
    export_materials='NONE', export_texcoords=False, export_normals=True, export_animations=False,
    export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14, export_draco_normal_quantization=10,
)
print('wrote', OUT)
