"""Procedural sedan model generator (original design, no external assets).

Usage:  python make_car.py  -> assets/models/sedan.glb + previews/sedan.png
Requires: trimesh, numpy, matplotlib (see tools/requirements.txt)
"""
import os
import numpy as np
import trimesh
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT_GLB = os.path.join(ROOT, "assets", "models", "sedan.glb")
OUT_PNG = os.path.join(ROOT, "previews", "sedan.png")


def rounded_rect_profile(x0, x1, y0, y1, r, n=6):
    """Side profile (x along length, y height) with rounded corners."""
    pts = []
    def arc(cx, cy, a0, a1):
        for t in np.linspace(a0, a1, n):
            pts.append((cx + r * np.cos(t), cy + r * np.sin(t)))
    arc(x1 - r, y0 + r, -np.pi / 2, 0)
    arc(x1 - r, y1 - r, 0, np.pi / 2)
    arc(x0 + r, y1 - r, np.pi / 2, np.pi)
    arc(x0 + r, y0 + r, np.pi, 1.5 * np.pi)
    return np.array(pts)


def extrude_profile(profile2d, width):
    """Extrude a 2D profile (x, y) across z in [-width/2, width/2]."""
    n = len(profile2d)
    left = np.c_[profile2d, np.full(n, -width / 2)]
    right = np.c_[profile2d, np.full(n, width / 2)]
    verts = np.vstack([left, right])
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces.append([i, j, n + j])
        faces.append([i, n + j, n + i])
    # caps (fan triangulation; profiles are convex)
    for i in range(1, n - 1):
        faces.append([0, i, i + 1])
        faces.append([n, n + i + 1, n + i])
    m = trimesh.Trimesh(verts, np.array(faces), process=True)
    m.fix_normals()
    return m


def wheel(cx, cy, cz, radius=0.34, width=0.24):
    w = trimesh.creation.cylinder(radius=radius, height=width, sections=24)
    w.apply_transform(trimesh.transformations.rotation_matrix(np.pi / 2, [0, 1, 0]))
    w.apply_translation([cx, cy, cz])
    return w


def build_sedan():
    parts = []
    # Units: meters. Length along X, width along Z, up is Y.
    # Kuzov yon profili: past kapot, tekis tom, orqa bagaj (sedan shakli)
    body_profile = np.array([
        [-2.2, 0.32], [-2.2, 0.78], [-1.9, 0.86], [-1.2, 0.92],
        [1.4, 0.92], [1.9, 0.84], [2.2, 0.70], [2.2, 0.32],
    ])
    body = extrude_profile(body_profile, 1.85)
    body.visual.face_colors = [40, 90, 200, 255]
    parts.append(body)

    cabin_profile = np.array([
        [-1.15, 0.90], [-0.80, 1.36], [-0.15, 1.52], [0.70, 1.48], [1.10, 0.90],
    ])
    cabin = extrude_profile(cabin_profile, 1.60)
    cabin.visual.face_colors = [25, 30, 40, 255]
    parts.append(cabin)

    for x in (-1.35, 1.35):
        for z in (-0.98, 0.98):
            w = wheel(x, 0.34, z)
            w.visual.face_colors = [25, 25, 25, 255]
            parts.append(w)

    scene = trimesh.util.concatenate(parts)
    # Stand on ground, nose toward +X
    dy = -scene.bounds[0][1]
    scene.apply_translation([0, dy, 0])
    for part in parts:
        part.apply_translation([0, dy, 0])
    build_sedan.parts = parts  # preview uses per-part drawing order
    return scene


def save_glb(mesh):
    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    mesh.export(OUT_GLB)


def preview(mesh):
    os.makedirs(os.path.dirname(OUT_PNG), exist_ok=True)
    fig = plt.figure(figsize=(8, 5), dpi=110)
    ax = fig.add_subplot(111, projection="3d")
    light = np.array([0.4, 0.8, 0.5])
    light = light / np.linalg.norm(light)
    # Har bir qism alohida chiziladi: kuzov, kabina, g'ildiraklar (tartib bilan)
    for z, part in enumerate(build_sedan.parts):
        tris = part.vertices[part.faces]
        shade = np.clip(np.abs(part.face_normals @ light), 0.3, 1.0)
        fc = part.visual.face_colors[:, :3] / 255.0
        colors = np.c_[fc * shade[:, None], np.ones(len(shade))]
        coll = Poly3DCollection(tris, facecolors=colors, edgecolor="none")
        coll.set_zorder(z)
        ax.add_collection3d(coll)
    b = mesh.bounds
    c = (b[0] + b[1]) / 2
    r = (b[1] - b[0]).max() / 2
    ax.set_xlim(c[0] - r, c[0] + r)
    ax.set_ylim(c[1] - r, c[1] + r)
    ax.set_zlim(c[2] - r, c[2] + r)
    ax.set_box_aspect((1, 1, 1))
    ax.view_init(elev=22, azim=-55)
    ax.set_axis_off()
    fig.savefig(OUT_PNG, bbox_inches="tight", facecolor="white")
    plt.close(fig)


if __name__ == "__main__":
    m = build_sedan()
    save_glb(m)
    preview(m)  # uses build_sedan.parts
    print("wrote", OUT_GLB, "faces:", len(m.faces))
