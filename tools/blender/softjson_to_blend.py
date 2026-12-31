#!/usr/bin/env python3
"""Render a SoftScene description (the JSON the engine's SoftScene composition reads) with Blender Cycles.
Same shapes, same matrices, same materials, but with real film light: path-traced soft shadows, light bouncing between
objects, glossy glass, depth of field, then a denoiser.
Run with Blender's Python (pip package "bpy" or `blender -b -P`):
    python softjson_to_blend.py scene.json out.png [--samples 64] [--scale 1.0] [--blend out.blend]
Coordinates: the JSON is y-up (three.js); Blender is z-up. Each object's local geometry is built in the JSON's frame and
placed with  C @ M  where C turns y-up into z-up."""
import argparse, json, math, sys, time
import numpy as np
import bpy, bmesh

C = np.array([[1, 0, 0, 0], [0, 0, -1, 0], [0, 1, 0, 0], [0, 0, 0, 1]], float)   # (x, y, z)_three -> (x, -z, y)_blender

def srgb2lin(c):
    c = np.asarray(c, float); return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def hexrgb(h):
    h = (h or '#cccccc').lstrip('#')[:6]; return srgb2lin([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])

# ---------------------------------------------------------------- geometry (local, y-up), as (verts Nx3, faces list)
def lathe(prof, seg=40):
    """revolve a (radius, y) profile around +y. The ring wraps, so there is no seam."""
    V = []; F = []
    for (r, y) in prof:
        for k in range(seg):
            a = 2 * math.pi * k / seg; V.append((r * math.sin(a), y, r * math.cos(a)))
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg; c, d = a + seg, b + seg
            if prof[i] == prof[i + 1]: continue
            F.append((a, b, d, c))
    return np.array(V), F
def g_sphere(r, t0=0.0, tl=math.pi):
    n = 28; ts = np.linspace(t0 + tl, t0, n + 1)   # from the bottom of the range up
    return lathe([(r * math.sin(t), r * math.cos(t)) for t in ts], 48)
def g_capsule(r, L):
    pr = [(r * math.sin(t), -L / 2 - r * math.cos(t)) for t in np.linspace(0, math.pi / 2, 10)]
    pr += [(r * math.sin(t), L / 2 + r * math.cos(t)) for t in np.linspace(math.pi / 2, 0, 10)]
    return lathe(pr, 32)
def g_cyl(rt, rb, h):
    return lathe([(0, -h / 2), (rb, -h / 2), (rb, -h / 2), (rt, h / 2), (rt, h / 2), (0, h / 2)], 40)
def g_cone(r, h):
    return lathe([(0, -h / 2), (r, -h / 2), (r, -h / 2), (0, h / 2)], 32)
def g_torus(R, tr, arc=2 * math.pi):
    nu, nv = 64, 20; full = abs(arc - 2 * math.pi) < 1e-6; nu_ = nu if full else nu + 1
    V = [((R + tr * math.cos(v)) * math.cos(u), (R + tr * math.cos(v)) * math.sin(u), tr * math.sin(v))
         for i in range(nu_) for u in [arc * i / nu] for j in range(nv) for v in [2 * math.pi * j / nv]]
    F = []
    for i in range(nu):
        i2 = (i + 1) % nu if full else i + 1
        if i2 >= nu_: break
        for j in range(nv):
            j2 = (j + 1) % nv; F.append((i * nv + j, i2 * nv + j, i2 * nv + j2, i * nv + j2))
    return np.array(V), F
def g_plane(w, h):
    return np.array([(-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0)]), [(0, 1, 2, 3)]
def g_rbox(w, h, d, r):
    """rounded box: a cube grid whose points are pulled onto the rounded surface."""
    half = np.array([w, h, d]) / 2; r = float(min(r, *(half * 0.999)))
    def axis(hh):
        a = [-(hh - r) - r * math.sin(t) for t in np.linspace(math.pi / 2, 0, 7)]
        b = [(hh - r) + r * math.sin(t) for t in np.linspace(0, math.pi / 2, 7)]
        return a + b
    ax = [axis(v) for v in half]; V = []; F = []
    for dim in range(3):
        for sgn in (-1, 1):
            u, v = [i for i in range(3) if i != dim]
            if sgn < 0: u, v = v, u
            us, vs = ax[u], ax[v]; base = len(V)
            for vi in vs:
                for ui in us:
                    p = np.zeros(3); p[dim] = sgn * half[dim]; p[u] = ui; p[v] = vi; V.append(p)
            nu = len(us)
            for j in range(len(vs) - 1):
                for i in range(nu - 1):
                    a = base + j * nu + i; F.append((a, a + 1, a + nu + 1, a + nu))
    V = np.array(V); inner = np.clip(V, -(half - r), half - r); dv = V - inner; L = np.linalg.norm(dv, axis=1, keepdims=True)
    V = inner + np.where(L > 1e-9, dv / np.maximum(L, 1e-9) * r, 0)
    return V, F
def g_height(o):
    w, d = o['size']; nx, nz = o['n']; h = o['h']; V = []
    for j in range(nz + 1):
        for i in range(nx + 1):
            V.append((-w / 2 + w * i / nx, h[j * (nx + 1) + i], -d / 2 + d * j / nz))
    F = [(j * (nx + 1) + i, (j + 1) * (nx + 1) + i, (j + 1) * (nx + 1) + i + 1, j * (nx + 1) + i + 1) for j in range(nz) for i in range(nx)]
    return np.array(V), F
def geo(o):
    s = o.get('size', []); k = o['kind']
    g = lambda i, dflt: s[i] if len(s) > i else dflt
    if k == 'rbox': return g_rbox(g(0, 1), g(1, 1), g(2, 1), g(3, 0.1)), True
    if k == 'sphere': return g_sphere(g(0, 0.5), g(1, 0.0), g(2, math.pi)), True
    if k == 'capsule': return g_capsule(g(0, 0.2), g(1, 0.5)), True
    if k == 'cylinder': return g_cyl(g(0, 0.5), g(1, g(0, 0.5)), g(2, 1)), True
    if k == 'cone': return g_cone(g(0, 0.5), g(1, 1)), True
    if k == 'torus': return g_torus(g(0, 0.5), g(1, 0.1), g(2, 2 * math.pi)), True
    if k == 'plane': return g_plane(g(0, 1), g(1, 1)), False
    if k == 'heightfield': return g_height(o), True
    return g_rbox(0.1, 0.1, 0.1, 0.01), False

def euler_xyz(rx, ry, rz):
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]]); Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]); Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rx @ Ry @ Rz
def obj_matrix(o):
    if 'm' in o: return np.array(o['m'], float).reshape(4, 4)
    M = np.eye(4); sc = o.get('scale', 1); sc = [sc] * 3 if np.isscalar(sc) else sc
    M[:3, :3] = euler_xyz(*(o.get('rot') or [0, 0, 0])) @ np.diag(sc); M[:3, 3] = o.get('pos') or [0, 0, 0]; return M

# ---------------------------------------------------------------- materials
_mats = {}
def material(m, vcol=False):
    key = json.dumps(m, sort_keys=True) + str(vcol)
    if key in _mats: return _mats[key]
    mt = bpy.data.materials.new('m%d' % len(_mats)); mt.use_nodes = True; nt = mt.node_tree
    bs = nt.nodes.get('Principled BSDF'); I = bs.inputs
    col = list(hexrgb(m.get('color'))) + [1]
    if vcol:
        at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'Col'; nt.links.new(at.outputs['Color'], I['Base Color'])
    else:
        I['Base Color'].default_value = col
    I['Roughness'].default_value = m.get('rough', 0.55); I['Metallic'].default_value = m.get('metal', 0)
    if m.get('transmission'): I['Transmission Weight'].default_value = m['transmission']; I['IOR'].default_value = m.get('ior', 1.45)
    if m.get('clearcoat'): I['Coat Weight'].default_value = m['clearcoat']; I['Coat Roughness'].default_value = m.get('clearcoatRough', 0.15)
    if m.get('sheen'):
        I['Sheen Weight'].default_value = m['sheen']; I['Sheen Roughness'].default_value = m.get('sheenRough', 0.5)
        I['Sheen Tint'].default_value = list(hexrgb(m.get('sheenColor', '#ffffff'))) + [1]
    if m.get('glow'):
        I['Emission Color'].default_value = list(hexrgb(m.get('emissive') or m.get('color'))) + [1]; I['Emission Strength'].default_value = m['glow'] * 0.8
    if m.get('opacity', 1) < 1: I['Alpha'].default_value = m['opacity']
    _mats[key] = mt; return mt

def make_mesh(name, V, F, mat, smooth, colors=None):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in V], [], [tuple(f) for f in F]); me.update()
    if smooth: me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    if colors is not None:
        ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.asarray(colors, np.float32).reshape(-1))
    me.materials.append(mat); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); return ob

def tomat(A): import mathutils; return mathutils.Matrix([list(r) for r in A])

def build(scene):
    for i, o in enumerate(scene['objects']):
        k = o['kind']
        if k == 'inst':
            it = o['item']; (V0, F0), sm = geo(it); V0 = np.asarray(V0, float); n0 = len(V0); Vs = []; Fs = []; Cs = []
            cols = o.get('colors')
            for j, a in enumerate(o['at']):
                s = a[6] if len(a) > 6 else 1; sy = a[7] if len(a) > 7 else 1
                M = np.eye(4); M[:3, :3] = euler_xyz(a[3], a[4], a[5]) @ np.diag([s, s * sy, s]); M[:3, 3] = a[:3]
                W = (C @ M) @ np.c_[V0, np.ones(n0)].T; Vs.append(W[:3].T); Fs += [tuple(x + j * n0 for x in f) for f in F0]
                if cols: Cs.append(np.tile(list(hexrgb(cols[j % len(cols)])) + [1], (n0, 1)))
            ob = make_mesh('inst%d' % i, np.vstack(Vs), Fs, material(it.get('mat', {}), bool(cols)), sm, np.vstack(Cs) if cols else None)
            ob.visible_shadow = bool(o.get('shadow', False)) or True
            continue
        if k == 'label':
            cu = bpy.data.curves.new('lab%d' % i, 'FONT'); cu.body = o.get('text', ''); cu.align_x = 'CENTER'; cu.align_y = 'CENTER'
            cu.size = (o.get('size') or [0.2])[0] * 0.62; cu.extrude = 0.004
            ob = bpy.data.objects.new('lab%d' % i, cu); bpy.context.collection.objects.link(ob)
            ob.data.materials.append(material({'color': o.get('textColor', '#ffffff'), 'rough': 0.4}))
            ob.matrix_world = tomat(C @ obj_matrix(o)); continue
        (V, F), sm = geo(o)
        cols = None
        if o.get('c'): cols = np.array([list(hexrgb(c)) + [1] for c in o['c']])
        ob = make_mesh('o%d' % i, V, F, material(o.get('mat', {}), cols is not None), sm, cols)
        ob.matrix_world = tomat(C @ obj_matrix(o))
        if o.get('shadow') is False: ob.visible_shadow = False

def world_and_lights(scene):
    sky, sun = scene['sky'], scene['sun']
    w = bpy.data.worlds.new('sky'); bpy.context.scene.world = w; w.use_nodes = True; nt = w.node_tree; N = nt.nodes; L = nt.links
    bg = N.get('Background'); tc = N.new('ShaderNodeTexCoord'); sep = N.new('ShaderNodeSeparateXYZ'); L.new(tc.outputs['Generated'], sep.inputs[0])
    ramp = N.new('ShaderNodeValToRGB'); mr = N.new('ShaderNodeMapRange'); mr.inputs['From Min'].default_value = -0.25; mr.inputs['From Max'].default_value = 0.55
    L.new(sep.outputs['Z'], mr.inputs['Value']); L.new(mr.outputs['Result'], ramp.inputs['Fac'])
    els = ramp.color_ramp.elements; els[0].position = 0.0; els[0].color = list(hexrgb(sky['bottom'])) + [1]
    els[1].position = 1.0; els[1].color = list(hexrgb(sky['top'])) + [1]; e = els.new(0.3125); e.color = list(hexrgb(sky['mid'])) + [1]
    sd = np.array(sun['dir'], float); sd /= np.linalg.norm(sd); toward = (C[:3, :3] @ -sd)
    dot = N.new('ShaderNodeVectorMath'); dot.operation = 'DOT_PRODUCT'; dot.inputs[1].default_value = list(toward)
    nrm = N.new('ShaderNodeVectorMath'); nrm.operation = 'NORMALIZE'; L.new(tc.outputs['Generated'], nrm.inputs[0]); L.new(nrm.outputs['Vector'], dot.inputs[0])
    pw = N.new('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 6.0; pw.use_clamp = True
    mx = N.new('ShaderNodeMath'); mx.operation = 'MAXIMUM'; mx.inputs[1].default_value = 0.0; L.new(dot.outputs['Value'], mx.inputs[0]); L.new(mx.outputs[0], pw.inputs[0])
    mul = N.new('ShaderNodeMixRGB'); mul.blend_type = 'ADD'; L.new(pw.outputs[0], mul.inputs['Fac']); L.new(ramp.outputs['Color'], mul.inputs['Color1'])
    mul.inputs['Color2'].default_value = list(hexrgb(sky.get('sunGlow', '#ffd27a')) * 0.55) + [1]
    L.new(mul.outputs['Color'], bg.inputs['Color']); bg.inputs['Strength'].default_value = scene.get('blender', {}).get('sky', 1.0)
    # the sun: a lamp with a soft angle (soft shadows), pointing along the light's travel direction
    ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = sun.get('i', 3) * scene.get('blender', {}).get('sun', 1.25); ld.color = tuple(hexrgb(sun.get('color', '#ffffff')))
    ld.angle = math.radians(scene.get('blender', {}).get('sunAngle', 4.0)); so = bpy.data.objects.new('sun', ld); bpy.context.collection.objects.link(so)
    dvec = C[:3, :3] @ sd; import mathutils; so.rotation_euler = mathutils.Vector(tuple(dvec)).to_track_quat('-Z', 'Y').to_euler()
    for j, f in enumerate(scene.get('fills', [])):
        if f.get('i', 0) <= 0: continue
        pl = bpy.data.lights.new('fill%d' % j, 'POINT'); pl.energy = f['i'] * 40; pl.color = tuple(hexrgb(f['color'])); pl.shadow_soft_size = 1.0
        po = bpy.data.objects.new('fill%d' % j, pl); bpy.context.collection.objects.link(po); po.location = tuple((C[:3, :3] @ np.array(f['pos'], float)))

def camera(scene):
    import mathutils
    c = scene['cam']; cd = bpy.data.cameras.new('cam'); co = bpy.data.objects.new('cam', cd); bpy.context.collection.objects.link(co)
    p = C[:3, :3] @ np.array(c['pos'], float); t = C[:3, :3] @ np.array(c['target'], float)
    co.location = tuple(p); co.rotation_euler = mathutils.Vector(tuple(t - p)).to_track_quat('-Z', 'Y').to_euler()
    cd.sensor_fit = 'VERTICAL'; cd.angle_y = math.radians(c.get('fov', 40)); cd.clip_end = 3000
    cd.dof.use_dof = True; cd.dof.focus_distance = c.get('focus', float(np.linalg.norm(t - p))); cd.dof.aperture_fstop = scene.get('blender', {}).get('fstop', 4.0)
    bpy.context.scene.camera = co

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('scene'); ap.add_argument('out'); ap.add_argument('--samples', type=int, default=64)
    ap.add_argument('--scale', type=float, default=1.0); ap.add_argument('--blend'); ap.add_argument('--threads', type=int, default=0)
    a = ap.parse_args([x for x in sys.argv[1:] if x != '--'])
    t0 = time.time(); scene = json.load(open(a.scene))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    build(scene); world_and_lights(scene); camera(scene)
    S = bpy.context.scene; S.render.engine = 'CYCLES'; cy = S.cycles; cy.device = 'CPU'; cy.samples = a.samples
    cy.use_adaptive_sampling = True; cy.adaptive_threshold = 0.02; cy.use_denoising = True
    try: cy.denoiser = 'OPENIMAGEDENOISE'
    except Exception: pass
    cy.max_bounces = 6; cy.diffuse_bounces = 3; cy.glossy_bounces = 3; cy.transmission_bounces = 6; cy.transparent_max_bounces = 8
    cy.caustics_reflective = False; cy.caustics_refractive = False; cy.blur_glossy = 1.0
    S.render.resolution_x = int(scene.get('w', 1920)); S.render.resolution_y = int(scene.get('h', 1080)); S.render.resolution_percentage = int(a.scale * 100)
    if a.threads: S.render.threads_mode = 'FIXED'; S.render.threads = a.threads
    S.view_settings.view_transform = 'AgX'
    try: S.view_settings.look = 'AgX - Medium High Contrast'
    except Exception: pass
    S.view_settings.exposure = scene.get('blender', {}).get('exposure', 0.0)
    S.render.image_settings.file_format = 'PNG'; S.render.filepath = a.out
    if a.blend: bpy.ops.wm.save_as_mainfile(filepath=a.blend)
    t1 = time.time(); bpy.ops.render.render(write_still=True); t2 = time.time()
    print(f'build {t1 - t0:.1f}s render {t2 - t1:.1f}s total {t2 - t0:.1f}s')

if __name__ == '__main__':
    main()
