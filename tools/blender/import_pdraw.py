"""
Import Particle Drawing strokes into Blender as Grease Pencil.

Input: the baked polylines JSON exported by Particle Drawing
(Render workspace > Export > Baked polylines > JSON, or Render > Export baked polylines):

    { "format": "particle-drawing-polylines", "fps": 24, "columns": [...],
      "layers": [{ "id", "name" }], "frames": [{ "frame": 0, "strokes": [{ "id", "layer", "closed", "samples": [[...], ...] }] }] }

Each sample row follows "columns" (u, s, x, y, z, wx, wy, wz, width, opacity, r, g, b, a, ...); world
positions (wx, wy, wz) are used. Particle Drawing is Y-up with 1 unit = 1 project pixel; Blender is
Z-up, so (x, y, z) -> (x, -z, y) * scale (default 0.01: 1 px = 1 cm, as in the USD export).

Usage:
  * Blender > Scripting: open this file, set PATH below (or leave it empty for a file dialog), Run.
  * Command line: blender --python import_pdraw.py -- /path/shot.polylines.json [scale]

Works with the legacy Grease Pencil API (Blender 2.8 - 4.2) and Grease Pencil v3 (Blender 4.3+).
Layers become GP layers, frames become GP keyframes, width becomes pressure / radius, colour becomes a
material per distinct colour (stroke colour) plus per-point vertex colour.
"""

import json
import sys

import bpy

PATH = ""
SCALE = 0.01
MAX_PIXEL_WIDTH = 100.0  # legacy GP: stroke line_width in pixels for the widest stroke


def _args():
    argv = sys.argv
    if "--" in argv:
        rest = argv[argv.index("--") + 1:]
        path = rest[0] if rest else PATH
        scale = float(rest[1]) if len(rest) > 1 else SCALE
        return path, scale
    return PATH, SCALE


def _col(columns, name):
    return columns.index(name)


def _material(obj, rgba, cache):
    key = tuple(round(c, 3) for c in rgba)
    if key in cache:
        return cache[key]
    mat = bpy.data.materials.new(f"PD {key[0]:.2f} {key[1]:.2f} {key[2]:.2f}")
    bpy.data.materials.create_gpencil_data(mat)
    mat.grease_pencil.color = (key[0], key[1], key[2], key[3] if len(key) > 3 else 1.0)
    mat.grease_pencil.show_fill = False
    obj.data.materials.append(mat)
    cache[key] = len(obj.data.materials) - 1
    return cache[key]


def _points(stroke, columns, scale):
    ix, iy, iz = _col(columns, "wx"), _col(columns, "wy"), _col(columns, "wz")
    iw, io = _col(columns, "width"), _col(columns, "opacity")
    ir, ig, ib, ia = (_col(columns, c) for c in ("r", "g", "b", "a"))
    out = []
    for row in stroke["samples"]:
        out.append({
            "co": (row[ix] * scale, -row[iz] * scale, row[iy] * scale),
            "width": row[iw],
            "opacity": row[io],
            "color": (row[ir], row[ig], row[ib], row[ia]),
        })
    return out


def import_polylines(path, scale=SCALE):
    with open(path, "r", encoding="utf-8") as f:
        data = json.load(f)
    if data.get("format") != "particle-drawing-polylines":
        raise ValueError("Not a Particle Drawing polylines JSON (export baked polylines first)")
    columns = data["columns"]
    fps = data.get("fps", 24)
    scene = bpy.context.scene
    scene.render.fps = int(round(fps))
    layer_names = {l["id"]: (l.get("name") or l["id"]) for l in data.get("layers", [])}
    max_w = max((row[_col(columns, "width")] for fr in data["frames"] for s in fr["strokes"] for row in s["samples"]), default=1.0) or 1.0
    name = bpy.path.display_name_from_filepath(path)

    v3 = hasattr(bpy.data, "grease_pencils_v3") or bpy.app.version >= (4, 3, 0)
    if v3:
        gp = (bpy.data.grease_pencils_v3 if hasattr(bpy.data, "grease_pencils_v3") else bpy.data.grease_pencils).new(name)
    else:
        gp = bpy.data.grease_pencils.new(name)
    obj = bpy.data.objects.new(name, gp)
    scene.collection.objects.link(obj)
    mats = {}
    layers = {}
    frames_made = {}

    for fr in data["frames"]:
        t = int(fr["frame"])
        for s in fr["strokes"]:
            lid = s["layer"]
            if lid not in layers:
                layers[lid] = gp.layers.new(layer_names.get(lid, lid))
            layer = layers[lid]
            key = (lid, t)
            if key not in frames_made:
                frames_made[key] = layer.frames.new(t)
            frame = frames_made[key]
            pts = _points(s, columns, scale)
            if len(pts) < 2:
                continue
            mid = pts[len(pts) // 2]["color"]
            mat_index = _material(obj, mid, mats)
            if v3:
                drawing = frame.drawing
                drawing.add_strokes([len(pts)])
                st = drawing.strokes[-1]
                st.material_index = mat_index
                st.cyclic = bool(s.get("closed"))
                for i, p in enumerate(pts):
                    sp = st.points[i]
                    sp.position = p["co"]
                    sp.radius = max(1e-5, p["width"] * scale / 2.0)
                    sp.opacity = p["opacity"]
                    sp.vertex_color = p["color"]
            else:
                st = frame.strokes.new()
                st.material_index = mat_index
                st.line_width = int(MAX_PIXEL_WIDTH)
                st.use_cyclic = bool(s.get("closed"))
                st.display_mode = "3DSPACE"
                st.points.add(len(pts))
                for i, p in enumerate(pts):
                    sp = st.points[i]
                    sp.co = p["co"]
                    sp.pressure = max(0.001, p["width"] / max_w)
                    sp.strength = p["opacity"]
                    sp.vertex_color = p["color"]
    frames = [int(fr["frame"]) for fr in data["frames"]] or [0]
    scene.frame_start, scene.frame_end = min(frames), max(frames)
    return obj


if __name__ == "__main__":
    path, scale = _args()
    if path:
        obj = import_polylines(path, scale)
        print(f"[import_pdraw] imported {obj.name}")
    else:
        class IMPORT_OT_pdraw(bpy.types.Operator):
            bl_idname = "import_scene.pdraw_polylines"
            bl_label = "Import Particle Drawing polylines"
            filepath: bpy.props.StringProperty(subtype="FILE_PATH")
            filter_glob: bpy.props.StringProperty(default="*.json", options={"HIDDEN"})

            def execute(self, context):
                import_polylines(self.filepath, SCALE)
                return {"FINISHED"}

            def invoke(self, context, event):
                context.window_manager.fileselect_add(self)
                return {"RUNNING_MODAL"}

        bpy.utils.register_class(IMPORT_OT_pdraw)
        bpy.ops.import_scene.pdraw_polylines("INVOKE_DEFAULT")
