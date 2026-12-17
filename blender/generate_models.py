"""
Blender headless generator v3 for Emil vs Jariko 3D (.glb) models.
Exports all 8 stylized characters with REAL articulated Empty joint pivots:
  Joint_Torso -> Joint_Head, Joint_ArmL, Joint_ArmR, Joint_Tail
  Joint_Root  -> Joint_Torso, Joint_LegL, Joint_LegR
So Three.js can animate every single arm, leg, head, torso, and tail at 60 FPS
with zero frozen-skinning glitches!
"""
import math
import os
import bpy
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.normpath(os.path.join(SCRIPT_DIR, "..", "public", "models"))
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def hex_to_rgba(h, alpha=1.0):
    h = h.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), alpha)


def make_mat(name, rgba, roughness=0.32, metallic=0.04, emission=None, emission_strength=0.6):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.25
        if emission is not None and "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = emission_strength
    return mat


def add_empty(name, loc=(0, 0, 0), parent=None):
    obj = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    if parent:
        obj.parent = parent
    return obj


def add_prim(kind, name, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), mat=None, segs=16):
    if kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=max(10, segs // 2), radius=1.0, location=loc)
    elif kind == "box":
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    elif kind == "cyl":
        bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=1.0, depth=1.0, location=loc)
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=1.0, radius2=0.0, depth=1.0, location=loc)
    elif kind == "torus":
        bpy.ops.mesh.primitive_torus_add(major_segments=segs, minor_segments=10, major_radius=1.0, minor_radius=0.18, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.rotation_euler = rot
    obj.scale = scale
    if mat:
        obj.data.materials.append(mat)
    if kind in ("sphere", "cyl", "cone", "torus"):
        for poly in obj.data.polygons:
            poly.use_smooth = True
    return obj


def build_character(char_id):
    clear_scene()
    s = 1.15 if char_id == "melo" else (0.95 if char_id == "michi" else 1.0)

    # Create clean hierarchical joint pivots (in Blender Z-up; glTF converts to Y-up automatically!)
    # Joint origins placed right at the anatomical pivot (hip, shoulder, neck, tail root)!
    j_root = add_empty("Joint_Root", (0, 0, 0))
    j_torso = add_empty("Joint_Torso", (0, 0, 0.48 * s), j_root)
    j_head = add_empty("Joint_Head", (0.02 * s, 0, 0.62 * s), j_torso)
    j_armL = add_empty("Joint_ArmL", (0.04 * s, 0.34 * s, 0.40 * s), j_torso)
    j_armR = add_empty("Joint_ArmR", (0.04 * s, -0.34 * s, 0.40 * s), j_torso)
    j_legL = add_empty("Joint_LegL", (0, 0.18 * s, 0.46 * s), j_root)
    j_legR = add_empty("Joint_LegR", (0, -0.18 * s, 0.46 * s), j_root)
    j_tail = add_empty("Joint_Tail", (-0.28 * s, 0, 0.12 * s), j_torso)

    joints = {
        "Root": j_root,
        "Torso": j_torso,
        "Head": j_head,
        "ArmL": j_armL,
        "ArmR": j_armR,
        "LegL": j_legL,
        "LegR": j_legR,
        "Tail": j_tail,
    }
    bpy.context.view_layer.update()

    palettes = {
        "emil":   ("#9ca3af", "#e5e7eb", "#d62828", "#f472b6"),
        "jariko": ("#8b6944", "#e6d5b8", "#f7b500", "#111111"),
        "chichi": ("#fffdf7", "#f7b500", "#d62828", "#eab308"),
        "melo":   ("#f3f4f6", "#d1d5db", "#f7b500", "#6b3e1b"),
        "boby":   ("#d97706", "#fef3c7", "#0b4da2", "#451a03"),
        "rana":   ("#16a34a", "#bbf7d0", "#7c3aed", "#f7b500"),
        "lola":   ("#059669", "#a7f3d0", "#ec4899", "#065f46"),
        "michi":  ("#27272a", "#a1a1aa", "#9333ea", "#facc15"),
    }
    main_hex, belly_hex, acc_hex, det_hex = palettes[char_id]
    m_main = make_mat("Main", hex_to_rgba(main_hex), roughness=0.35)
    m_belly = make_mat("Belly", hex_to_rgba(belly_hex), roughness=0.4)
    m_acc = make_mat("Accent", hex_to_rgba(acc_hex), roughness=0.25)
    m_det = make_mat("Detail", hex_to_rgba(det_hex), roughness=0.3)
    m_white = make_mat("White", hex_to_rgba("#ffffff"), roughness=0.22)
    m_black = make_mat("Black", hex_to_rgba("#111111"), roughness=0.2)
    m_gold = make_mat("Gold", hex_to_rgba("#facc15"), roughness=0.18, metallic=0.75)

    def p(joint_key, kind, name, world_loc, rot=(0, 0, 0), scale=(1, 1, 1), mat=m_main, segs=16):
        parent = joints[joint_key]
        wpos = Vector(world_loc) * s
        # Convert world position to local relative to joint's world matrix
        local_pos = parent.matrix_world.inverted() @ wpos
        obj = add_prim(kind, name, local_pos, rot, tuple(v * s for v in scale), mat, segs)
        obj.parent = parent
        return obj

    # Torso & belly & belt
    torso_rx = 0.38 if char_id == "melo" else 0.31
    torso_rz = 0.37 if char_id == "rana" else 0.34
    p("Torso", "sphere", "Body", (0, 0, 0.74), scale=(torso_rx, torso_rx * 0.92, torso_rz), mat=m_main)
    p("Torso", "sphere", "Belly", (0.15, 0, 0.72), scale=(0.21, 0.22, 0.24), mat=m_belly)
    p("Torso", "torus", "Belt", (0, 0, 0.52), scale=(torso_rx * 0.92, torso_rx * 0.85, 0.35), mat=m_acc)

    # Head
    head_r = 0.35 if char_id in ("emil", "rana") else 0.31
    p("Head", "sphere", "HeadMesh", (0.04, 0, 1.32), scale=(head_r * 1.06, head_r, head_r * 0.96), mat=m_main)

    # Eyes + fierce eyebrows
    if char_id not in ("jariko", "lola"):
        eye_z = 1.52 if char_id == "rana" else 1.36
        eye_x = 0.25 if char_id != "rana" else 0.18
        eye_y = 0.15 if char_id == "rana" else 0.12
        eye_m = m_gold if char_id == "michi" else m_white
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "sphere", f"Eye{side}", (eye_x, sign * eye_y, eye_z), scale=(0.09, 0.09, 0.095), mat=eye_m, segs=12)
            p("Head", "sphere", f"Pupil{side}", (eye_x + 0.07, sign * eye_y, eye_z), scale=(0.045, 0.045, 0.05), mat=m_black, segs=10)
            p("Head", "box", f"Brow{side}", (eye_x + 0.04, sign * eye_y, eye_z + 0.10), rot=(sign * -0.25, 0, sign * 0.2), scale=(0.05, 0.14, 0.035), mat=m_black)

    # Arms & chunky gloves/paws
    glove_mat = m_acc if char_id in ("emil", "chichi", "michi") else m_main
    glove_r = 0.17 if char_id == "emil" else 0.14
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Arm{side}", "cyl", f"UpperArm{side}", (0.20, sign * 0.38, 0.84), rot=(0, 1.25, sign * 0.2), scale=(0.10, 0.10, 0.38), mat=m_main)
        p(f"Arm{side}", "sphere", f"Fist{side}", (0.42, sign * 0.44, 0.76), scale=(glove_r, glove_r, glove_r), mat=glove_mat)

    # Legs & chunky arcade shoes
    foot_mat = m_acc if char_id in ("emil", "boby", "rana") else m_det
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Leg{side}", "cyl", f"Thigh{side}", (0, sign * 0.18, 0.26), scale=(0.11, 0.11, 0.38), mat=m_main)
        p(f"Leg{side}", "sphere", f"Foot{side}", (0.10, sign * 0.19, 0.09), scale=(0.20, 0.13, 0.09), mat=foot_mat)

    # Iconic features per character
    if char_id == "emil":
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "sphere", f"Ear{side}", (-0.02, sign * 0.26, 1.64), scale=(0.09, 0.19, 0.19), mat=m_main)
            p("Head", "sphere", f"EarIn{side}", (0.04, sign * 0.26, 1.64), scale=(0.055, 0.12, 0.12), mat=m_det)
        p("Head", "torus", "Headband", (0.04, 0, 1.44), scale=(0.35, 0.35, 0.38), mat=m_acc)
        p("Head", "box", "BandTail1", (-0.38, 0.06, 1.40), rot=(0, 0.35, 0.2), scale=(0.38, 0.055, 0.10), mat=m_acc)
        p("Head", "box", "BandTail2", (-0.36, -0.06, 1.34), rot=(0, 0.6, -0.2), scale=(0.32, 0.055, 0.09), mat=m_acc)
        p("Head", "cone", "Snout", (0.38, 0, 1.28), rot=(0, math.pi / 2, 0), scale=(0.14, 0.14, 0.24), mat=m_main)
        p("Head", "sphere", "Nose", (0.50, 0, 1.29), scale=(0.075, 0.075, 0.075), mat=m_det)
        p("Head", "box", "Tooth1", (0.37, 0.04, 1.20), scale=(0.045, 0.055, 0.10), mat=m_white)
        p("Head", "box", "Tooth2", (0.37, -0.04, 1.20), scale=(0.045, 0.055, 0.10), mat=m_white)
        p("Tail", "cyl", "RatTail", (-0.56, 0, 0.70), rot=(0, 1.05, 0), scale=(0.05, 0.05, 0.76), mat=m_det)

    elif char_id == "jariko":
        for i, ang in enumerate((-0.42, 0.0, 0.45)):
            p("Head", "cone", f"Crest{i}", (-0.04 - i * 0.06, 0, 1.66), rot=(0, ang, 0), scale=(0.08, 0.07, 0.28), mat=m_det)
        p("Head", "box", "Glasses", (0.32, 0, 1.36), scale=(0.09, 0.48, 0.14), mat=m_black)
        glint = make_mat("CyanGlint", hex_to_rgba("#38bdf8"), 0.08, 0.6, hex_to_rgba("#38bdf8"), 0.4)
        p("Head", "box", "LensL", (0.37, 0.12, 1.36), scale=(0.03, 0.18, 0.10), mat=glint)
        p("Head", "box", "LensR", (0.37, -0.12, 1.36), scale=(0.03, 0.18, 0.10), mat=glint)
        p("Head", "cone", "Beak", (0.44, 0, 1.25), rot=(0, math.pi / 2, 0), scale=(0.12, 0.12, 0.36), mat=m_acc)
        for side, sign in (("L", 1), ("R", -1)):
            p(f"Arm{side}", "sphere", f"Wing{side}", (0.14, sign * 0.44, 0.80), scale=(0.30, 0.09, 0.16), mat=m_main)
        p("Tail", "cone", "BirdTail", (-0.54, 0, 0.70), rot=(0, -1.1, 0), scale=(0.16, 0.18, 0.54), mat=m_main)

    elif char_id == "chichi":
        for i in range(3):
            p("Head", "sphere", f"Comb{i}", (0.09 - i * 0.11, 0, 1.66 + (0.05 if i == 1 else 0)), scale=(0.10, 0.055, 0.16), mat=m_acc)
        p("Head", "sphere", "Wattle", (0.31, 0, 1.15), scale=(0.065, 0.085, 0.10), mat=m_acc)
        p("Head", "cone", "Beak", (0.40, 0, 1.25), rot=(0, math.pi / 2, 0), scale=(0.10, 0.10, 0.28), mat=m_gold)
        p("Torso", "torus", "Scarf", (0.02, 0, 1.03), scale=(0.29, 0.29, 0.30), mat=m_belly)
        p("Tail", "cone", "RoosterTail1", (-0.56, 0, 0.86), rot=(0, -0.7, 0), scale=(0.16, 0.13, 0.64), mat=m_acc)
        p("Tail", "cone", "RoosterTail2", (-0.60, 0, 0.68), rot=(0, -1.0, 0), scale=(0.13, 0.11, 0.54), mat=m_gold)

    elif char_id == "melo":
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"Horn{side}", (0.03, sign * 0.20, 1.70), rot=(sign * 0.45, -0.35, 0), scale=(0.095, 0.095, 0.48), mat=m_det)
            p("Head", "sphere", f"Ear{side}", (-0.06, sign * 0.31, 1.42), scale=(0.08, 0.17, 0.065), mat=m_main)
        p("Head", "cone", "Beard", (0.29, 0, 1.06), rot=(0, math.pi, 0), scale=(0.09, 0.09, 0.26), mat=m_main)
        p("Torso", "torus", "GoldChain", (0.07, 0, 0.99), rot=(0, 0.35, 0), scale=(0.33, 0.33, 0.28), mat=m_gold)
        p("Tail", "sphere", "GoatTail", (-0.38, 0, 0.66), scale=(0.11, 0.09, 0.15), mat=m_main)

    elif char_id == "boby":
        p("Head", "box", "EarL", (-0.02, 0.31, 1.40), rot=(0.35, 0, 0), scale=(0.13, 0.08, 0.30), mat=m_det)
        p("Head", "cone", "EarR", (-0.02, -0.24, 1.64), rot=(-0.2, 0, 0), scale=(0.09, 0.09, 0.26), mat=m_det)
        p("Head", "box", "Snout", (0.34, 0, 1.25), scale=(0.26, 0.22, 0.17), mat=m_belly)
        p("Head", "sphere", "Nose", (0.47, 0, 1.30), scale=(0.075, 0.085, 0.06), mat=m_black)
        p("Head", "cyl", "Bone", (0.40, 0, 1.16), rot=(math.pi / 2, 0, 0), scale=(0.045, 0.045, 0.40), mat=m_white)
        p("Torso", "torus", "Collar", (0.03, 0, 1.03), scale=(0.28, 0.28, 0.32), mat=m_acc)
        p("Tail", "cyl", "DogTail", (-0.50, 0, 0.74), rot=(0, 0.75, 0), scale=(0.07, 0.07, 0.48), mat=m_main)

    elif char_id == "rana":
        p("Head", "sphere", "Cap", (0.02, 0, 1.50), scale=(0.29, 0.28, 0.16), mat=m_acc)
        p("Head", "box", "CapBrim", (-0.25, 0, 1.48), scale=(0.25, 0.26, 0.045), mat=m_acc)
        p("Head", "box", "Mouth", (0.32, 0, 1.21), scale=(0.13, 0.38, 0.065), mat=m_det)
        p("Torso", "torus", "Chain", (0.05, 0, 0.99), rot=(0, 0.3, 0), scale=(0.31, 0.31, 0.24), mat=m_gold)

    elif char_id == "lola":
        p("Head", "box", "PinkShades", (0.32, 0, 1.36), scale=(0.09, 0.46, 0.13), mat=m_acc)
        for i in range(5):
            p("Torso", "cone", f"Spike{i}", (-0.20 - i * 0.05, 0, 1.08 - i * 0.11), rot=(0, -0.7, 0), scale=(0.06, 0.05, 0.19), mat=m_det)
        p("Head", "cone", "HeadSpike", (-0.09, 0, 1.64), rot=(0, -0.3, 0), scale=(0.07, 0.06, 0.24), mat=m_det)
        p("Tail", "cone", "IguanaTail", (-0.70, 0, 0.64), rot=(0, -1.35, 0), scale=(0.12, 0.12, 0.94), mat=m_main)

    elif char_id == "michi":
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"CatEar{side}", (0.02, sign * 0.20, 1.64), scale=(0.10, 0.10, 0.26), mat=m_main)
        p("Torso", "torus", "JacketCollar", (0.02, 0, 1.02), scale=(0.31, 0.31, 0.38), mat=m_acc)
        p("Head", "sphere", "CatNose", (0.35, 0, 1.28), scale=(0.05, 0.06, 0.045), mat=make_mat("PinkNose", hex_to_rgba("#f472b6")))
        p("Tail", "cyl", "CatTail", (-0.56, 0, 0.80), rot=(0, 0.65, 0), scale=(0.06, 0.06, 0.68), mat=m_main)

    out_path = os.path.join(OUT_DIR, f"{char_id}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=False,
        export_animations=False,
    )
    print(f"Exported articulated {out_path}")


if __name__ == "__main__":
    for cid in ("emil", "jariko", "chichi", "melo", "boby", "rana", "lola", "michi"):
        build_character(cid)
    print("ALL ARTICULATED BLENDER MODELS GENERATED!")
