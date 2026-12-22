"""Procedural Tashkent-style city model (original design, no external assets).

Layout and character:
  - Wide tree-lined avenues (median trees) and narrower side streets.
  - Centre: taller glass towers with floor bands; one landmark with a turquoise dome.
  - Middle ring: long Soviet-era panel blocks (5-9 floors) with window bands.
  - Outer ring: low mahalla houses with pitched terracotta roofs.
  - Parks with paths, a fountain and trees; a canal on the west side.

Renders three views with a small numpy z-buffer rasterizer:
  previews/city_top.png, previews/city_street.png, previews/city_maket.png
and writes assets/models/city.glb.

Usage:  python make_city.py
Requires: tools/requirements.txt (install in a venv)
"""
import os
import numpy as np
import trimesh
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_GLB = os.path.join(ROOT, "assets", "models", "city.glb")
PREV_DIR = os.path.join(ROOT, "previews")

RNG = np.random.default_rng(7)
GRID_MIN, GRID_MAX = -7, 6   # 14 x 14 blocks
BLOCK = 58.0                 # block size (m)
MAJOR = 30.0                 # avenue width (m), every third road
MINOR = 12.0                 # side street width (m)
SIDEWALK = 2.0

ASPHALT = (0.24, 0.24, 0.26)
SIDEWALK_C = (0.78, 0.76, 0.70)
GROUND_C = (0.48, 0.58, 0.40)
WATER_C = (0.22, 0.45, 0.56)
GRASS_C = (0.36, 0.60, 0.30)
PATH_C = (0.84, 0.82, 0.76)
FOUNTAIN_C = (0.55, 0.70, 0.78)
GLASS_C = (0.22, 0.32, 0.40)
PANEL_COLORS = [(0.86, 0.82, 0.72), (0.78, 0.76, 0.70), (0.90, 0.87, 0.80), (0.74, 0.72, 0.68)]
BAND_C = (0.42, 0.45, 0.48)
TOWER_COLORS = [(0.62, 0.68, 0.72), (0.74, 0.76, 0.74), (0.55, 0.60, 0.66)]
HOUSE_COLORS = [(0.88, 0.80, 0.66), (0.80, 0.72, 0.60), (0.92, 0.88, 0.78)]
ROOF_C = (0.60, 0.32, 0.22)
WHITE_C = (0.93, 0.92, 0.88)
TURQ_C = (0.20, 0.55, 0.62)
TRUNK_C = (0.36, 0.26, 0.18)
GREENS = [(0.22, 0.46, 0.22), (0.28, 0.55, 0.25), (0.18, 0.40, 0.20)]


def _color(c):
    return np.array([*(np.array(c) * 255).astype(int), 255], dtype=np.uint8)


def box(x0, x1, y0, y1, z0, z1, color):
    m = trimesh.creation.box(extents=[x1 - x0, y1 - y0, z1 - z0])
    m.apply_translation([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2])
    m.visual.face_colors = _color(color)
    return m


def gable(x0, x1, y0, yr, z0, z1, color):
    """Triangular-profile roof prism with its ridge running along X."""
    zm = (z0 + z1) / 2
    prof = [(y0, z0), (y0, z1), (yr, zm)]
    verts = [(x0, y, z) for y, z in prof] + [(x1, y, z) for y, z in prof]
    faces = [[0, 1, 4], [0, 4, 3], [1, 2, 5], [1, 5, 4], [2, 0, 3], [2, 3, 5],
             [0, 2, 1], [3, 4, 5]]
    m = trimesh.Trimesh(np.array(verts, dtype=float), np.array(faces), process=True)
    m.visual.face_colors = _color(color)
    return m


def tree(x, z, kind="plane"):
    trunk = trimesh.creation.cylinder(radius=0.22, height=3.0, sections=6)
    trunk.apply_translation([x, 1.5, z])
    trunk.visual.face_colors = _color(TRUNK_C)
    crown = trimesh.creation.icosphere(subdivisions=0, radius=1.3 if kind == "poplar" else 2.6)
    v = crown.vertices.copy()
    if kind == "poplar":
        v[:, 1] *= 2.6  # tall, narrow crown
        cy = 6.0
    else:
        cy = 5.0
    crown.vertices = v + RNG.normal(0, 0.08, v.shape)
    crown.apply_translation([x, cy, z])
    crown.visual.face_colors = _color(GREENS[RNG.integers(len(GREENS))])
    return [trunk, crown]


def layout():
    """Block and road spans along one axis, centred on the origin."""
    spans, roads = [], []
    x = 0.0
    for i in range(GRID_MIN, GRID_MAX + 1):
        spans.append((i, x, x + BLOCK))
        w = MAJOR if i % 3 == 0 else MINOR
        roads.append((x + BLOCK, x + BLOCK + w, w == MAJOR))
        x += BLOCK + w
    total = x
    s = -total / 2
    spans = [(i, a + s, b + s) for i, a, b in spans]
    roads = [(a + s, b + s, m) for a, b, m in roads]
    return spans, roads, total / 2


def stripes(parts, x0, x1, z0, z1, y0, y1, step, color, faces):
    """Thin window bands applied to the outside of selected faces."""
    for y in np.arange(y0, y1, step):
        if "x" in faces:
            parts.append(box(x0 - 0.15, x0, y, y + 1.0, z0, z1, color))
            parts.append(box(x1, x1 + 0.15, y, y + 1.0, z0, z1, color))
        if "z" in faces:
            parts.append(box(x0, x1, y, y + 1.0, z0 - 0.15, z0, color))
            parts.append(box(x0, x1, y, y + 1.0, z1, z1 + 0.15, color))


def build_city():
    spans, roads, half = layout()
    parts = []

    def in_road(t):
        return any(a <= t <= b for a, b, _ in roads)

    # ground, asphalt, canal
    parts.append(box(-half - 12, half + 160, -0.2, 0.0, -half - 160, half + 160, GROUND_C))
    parts.append(box(-half, half, 0.0, 0.05, -half, half, ASPHALT))
    parts.append(box(-half - 260, -half - 12, -0.6, -0.1, -half - 160, half + 160, WATER_C))

    # landmark sits on the block nearest the centre
    centres = {(i, j): ((a + b) / 2, (c + d) / 2)
               for i, a, b in spans for j, c, d in spans}
    landmark_key = min(centres, key=lambda k: np.hypot(*centres[k]))

    for i, x0, x1 in spans:
        for j, z0, z1 in spans:
            mx, mz = centres[(i, j)]
            dist = np.hypot(mx, mz)
            # sidewalk and courtyard base for the whole block
            parts.append(box(x0 - SIDEWALK, x1 + SIDEWALK, 0.05, 0.25,
                             z0 - SIDEWALK, z1 + SIDEWALK, SIDEWALK_C))

            if (i * 7 + j * 3) % 19 == 0 and dist > BLOCK * 1.6:
                # park: lawn, cross paths, fountain, trees
                parts.append(box(x0 + 3, x1 - 3, 0.25, 0.45, z0 + 3, z1 - 3, GRASS_C))
                parts.append(box(x0 + 3, x1 - 3, 0.45, 0.5, mz - 1.5, mz + 1.5, PATH_C))
                parts.append(box(mx - 1.5, mx + 1.5, 0.45, 0.5, z0 + 3, z1 - 3, PATH_C))
                basin = trimesh.creation.cylinder(radius=4.5, height=0.8, sections=20)
                basin.apply_translation([mx, 0.6, mz])
                basin.visual.face_colors = _color(PATH_C)
                water = trimesh.creation.cylinder(radius=3.6, height=0.2, sections=20)
                water.apply_translation([mx, 1.0, mz])
                water.visual.face_colors = _color(FOUNTAIN_C)
                parts += [basin, water]
                for k in range(8):
                    ang = k * np.pi / 4
                    parts.extend(tree(mx + 14 * np.cos(ang), mz + 14 * np.sin(ang), "poplar"))
                continue

            if (i, j) == landmark_key:
                # original mosque-style landmark: white base, turquoise dome, four minarets
                parts.append(box(mx - 20, mx + 20, 0.25, 12, mz - 20, mz + 20, WHITE_C))
                dome = trimesh.creation.icosphere(subdivisions=2, radius=15)
                dome.vertices = dome.vertices * np.array([1.0, 0.7, 1.0])
                dome.apply_translation([mx, 12, mz])
                dome.visual.face_colors = _color(TURQ_C)
                parts.append(dome)
                for sx in (-24, 24):
                    for sz in (-24, 24):
                        mn = trimesh.creation.cylinder(radius=1.6, height=38, sections=10)
                        mn.apply_translation([mx + sx, 19.25, mz + sz])
                        mn.visual.face_colors = _color(WHITE_C)
                        parts.append(mn)
                continue

            if dist <= BLOCK * 1.6:
                # centre: two glass towers per block
                for tx0, tx1 in ((x0 + 6, x0 + 26), (x0 + 32, x0 + 52)):
                    h = RNG.uniform(30, 72)
                    col = TOWER_COLORS[RNG.integers(len(TOWER_COLORS))]
                    tz0, tz1 = z0 + 8, z0 + 28
                    parts.append(box(tx0, tx1, 0.25, h, tz0, tz1, col))
                    stripes(parts, tx0, tx1, tz0, tz1, 3.0, h - 1.5, 5.0, GLASS_C, "xz")
                    parts.append(box(tx0 + 4, tx1 - 4, h, h + 2.5, tz0 + 4, tz1 - 4, BAND_C))
                continue

            if dist <= BLOCK * 4.2:
                # middle ring: Soviet-era panel blocks, two rows per block
                for rz0, rz1 in ((z0 + 4, z0 + 18), (z0 + 40, z0 + 54)):
                    if RNG.random() < 0.2:
                        continue
                    floors = int(RNG.integers(5, 10))
                    h = 3.2 * floors + 2.0
                    col = PANEL_COLORS[RNG.integers(len(PANEL_COLORS))]
                    parts.append(box(x0 + 4, x1 - 4, 0.25, h, rz0, rz1, col))
                    stripes(parts, x0 + 4, x1 - 4, rz0, rz1, 3.5, h - 1.0, 6.4, BAND_C, "z")
                    parts.append(box(x0 + 3.5, x1 - 3.5, h, h + 0.8, rz0 - 0.3, rz1 + 0.3, BAND_C))
                continue

            # outer ring: mahalla houses on a 3 x 2 lot grid
            lw = (BLOCK - 4) / 3
            ld = (BLOCK - 4) / 2
            for a in range(3):
                for b in range(2):
                    if RNG.random() < 0.12:
                        continue  # empty lot with a garden
                    lx = x0 + 2 + a * lw
                    lz = z0 + 2 + b * ld
                    hw = RNG.uniform(7.5, 9.0)
                    hd = RNG.uniform(7.5, 9.0)
                    hx0, hz0 = lx + (lw - hw) / 2, lz + (ld - hd) / 2
                    hh = RNG.uniform(3.6, 5.2)
                    col = HOUSE_COLORS[RNG.integers(len(HOUSE_COLORS))]
                    parts.append(box(hx0, hx0 + hw, 0.25, hh, hz0, hz0 + hd, col))
                    parts.append(gable(hx0 - 0.4, hx0 + hw + 0.4, hh, hh + 2.6,
                                       hz0 - 0.4, hz0 + hd + 0.4, ROOF_C))

    # trees along the avenues: median rows where major roads cross, skipping intersections
    for a, b, major in roads:
        if not major:
            continue
        gc = (a + b) / 2
        for t in np.arange(-half + 6, half - 6, 12.0):
            if in_road(t):
                continue
            parts.extend(tree(gc, t, "plane"))
            parts.extend(tree(t, gc, "plane"))
    return parts, roads, half


# ---------------------------------------------------------------- rendering

def _rasterize(parts, eye, target, W, H, focal_ratio=0.9,
               fog=None, near=0.5, sky_top=(0.62, 0.76, 0.92), sky_bot=(0.93, 0.95, 0.98)):
    """Numpy z-buffer renderer: perspective-correct depth, near-plane clipping,
    flat shading, optional distance fog as (start, end) in metres."""
    tris, cols, nrm = [], [], []
    for part in parts:
        tris.append(part.vertices[part.faces])
        nrm.append(part.face_normals)
        cols.append(part.visual.face_colors[:, :3] / 255.0)
    T = np.concatenate(tris)
    N = np.concatenate(nrm)
    C = np.concatenate(cols)

    fwd = target - eye
    fwd = fwd / np.linalg.norm(fwd)
    hint = np.array([0.0, 1.0, 0.0]) if abs(fwd[1]) < 0.99 else np.array([0.0, 0.0, -1.0])
    right = np.cross(fwd, hint)
    right /= np.linalg.norm(right)
    up = np.cross(right, fwd)
    f = W * focal_ratio

    t = np.linspace(0, 1, H)[:, None]
    sky = np.array(sky_top) * (1 - t) + np.array(sky_bot) * t
    img = np.repeat(sky[:, None, :], W, axis=1)
    depth = np.full((H, W), -np.inf)

    light = np.array([0.45, 0.85, 0.35]); light /= np.linalg.norm(light)
    shade = np.clip(np.abs(N @ light), 0.4, 1.0)

    cam_pts = (T.reshape(-1, 3) - eye) @ np.stack([right, up, fwd], axis=1)
    cam_pts = cam_pts.reshape(-1, 3, 3)
    # skip triangles entirely behind the camera
    keep = (cam_pts[:, :, 2] > near).any(axis=1)

    for k in np.where(keep)[0]:
        v = cam_pts[k]
        poly = []
        for a_i in range(3):
            a = v[a_i]; b = v[(a_i + 1) % 3]
            ain = a[2] >= near; bin_ = b[2] >= near
            if ain:
                poly.append(a)
            if ain != bin_:
                tt = (near - a[2]) / (b[2] - a[2])
                poly.append(a + tt * (b - a))
        if len(poly) < 3:
            continue
        col = C[k] * shade[k]
        if fog is not None:
            zmean = float(np.mean([p[2] for p in poly]))
            fa = np.clip((zmean - fog[0]) / (fog[1] - fog[0]), 0, 1)
            col = col * (1 - fa) + np.array(sky_bot) * fa
        for q in range(1, len(poly) - 1):
            tri = np.array([poly[0], poly[q], poly[q + 1]])
            zc = tri[:, 2]
            x = W / 2 + f * tri[:, 0] / zc
            y = H / 2 - f * tri[:, 1] / zc
            iz = 1.0 / zc
            x0 = max(int(np.floor(x.min())), 0); x1 = min(int(np.ceil(x.max())), W - 1)
            y0 = max(int(np.floor(y.min())), 0); y1 = min(int(np.ceil(y.max())), H - 1)
            if x0 > x1 or y0 > y1:
                continue
            d = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
            if abs(d) < 1e-9:
                continue
            gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5)
            b0 = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / d
            b1 = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / d
            b2 = 1 - b0 - b1
            inside = (b0 >= -1e-6) & (b1 >= -1e-6) & (b2 >= -1e-6)
            if not inside.any():
                continue
            dz = b0 * iz[0] + b1 * iz[1] + b2 * iz[2]
            sub_d = depth[y0:y1 + 1, x0:x1 + 1]
            m = inside & (dz > sub_d)
            if not m.any():
                continue
            sub_d[m] = dz[m]
            img[y0:y1 + 1, x0:x1 + 1][m] = col
    return np.clip(img, 0, 1) ** (1 / 1.1)


def render_views(parts, roads, half):
    os.makedirs(PREV_DIR, exist_ok=True)
    W, H = 1100, 760
    all_v = np.concatenate([p.vertices for p in parts])
    lo, hi = all_v.min(0), all_v.max(0)
    center = (lo + hi) / 2
    D = np.linalg.norm(hi - lo)

    top_eye = center + np.array([0.0, D * 0.9, D * 0.02])
    img = _rasterize(parts, top_eye, center, W, H, focal_ratio=0.85)
    plt.imsave(os.path.join(PREV_DIR, "city_top.png"), img)
    print("top done", flush=True)

    # street level: on the first avenue, looking down it toward the centre
    major = [(a, b) for a, b, m in roads if m]
    gc = (major[0][0] + major[0][1]) / 2
    street_eye = np.array([gc + 7.0, 1.8, -half + 30.0])
    street_tgt = np.array([gc - 4.0, 14.0, 60.0])
    img = _rasterize(parts, street_eye, street_tgt, W, H, focal_ratio=0.95,
                     fog=(260.0, 760.0), near=0.3)
    plt.imsave(os.path.join(PREV_DIR, "city_street.png"), img)
    print("street done", flush=True)

    maket_eye = center + np.array([-0.75, 0.62, 0.85]) * D * 0.42
    img = _rasterize(parts, maket_eye, center, W, H, focal_ratio=0.9)
    plt.imsave(os.path.join(PREV_DIR, "city_maket.png"), img)
    print("maket done", flush=True)


def save_glb(parts):
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    scene = trimesh.util.concatenate(parts)
    scene.export(OUT_GLB)
    return scene


if __name__ == "__main__":
    parts, roads, half = build_city()
    scene = save_glb(parts)
    print("wrote", OUT_GLB, "faces:", len(scene.faces), "parts:", len(parts), flush=True)
    render_views(parts, roads, half)
