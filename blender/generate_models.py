"""
Blender headless generator v4 for Emil vs Jariko 3D (.glb) models.
Generates:
1. 8 improved, cleaner, more stylized articulated fighters (no clunky waist rings,
   better proportions, eye specular catchlights, shoulder sleeves & outfits)
2. 4 FULL SEPARATE ARTICULATED MYTHOLOGICAL BEAST 3D MODELS for Beast Evolution:
   - beast_wolf.glb     (Cerbero / Fenrir)
   - beast_phoenix.glb  (Fénix Solar / Basilisco de Oro)
   - beast_minotaur.glb (Minotauro Titán)
   - beast_dragon.glb   (Dragón Quetzal / Quimera / Kraken)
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


def make_mat(name, rgba, roughness=0.38, metallic=0.05, emission=None, emission_strength=0.8):
    mat = bpy.data.materials.new(name=name)
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Roughness"].default_value = roughness
        bsdf.inputs["Metallic"].default_value = metallic
        if "Coat Weight" in bsdf.inputs:
            bsdf.inputs["Coat Weight"].default_value = 0.2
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


def add_prim(kind, name, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), mat=None, segs=18):
    if kind == "sphere":
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=max(12, segs // 2), radius=1.0, location=loc)
    elif kind == "box":
        bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    elif kind == "cyl":
        bpy.ops.mesh.primitive_cylinder_add(vertices=segs, radius=1.0, depth=1.0, location=loc)
    elif kind == "cone":
        bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=1.0, radius2=0.0, depth=1.0, location=loc)
    elif kind == "torus":
        bpy.ops.mesh.primitive_torus_add(major_segments=segs, minor_segments=10, major_radius=1.0, minor_radius=0.14, location=loc)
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


def make_joints(s=1.0):
    j_root = add_empty("Joint_Root", (0, 0, 0))
    j_torso = add_empty("Joint_Torso", (0, 0, 0.48 * s), j_root)
    j_head = add_empty("Joint_Head", (0.02 * s, 0, 0.62 * s), j_torso)
    j_armL = add_empty("Joint_ArmL", (0.04 * s, 0.36 * s, 0.40 * s), j_torso)
    j_armR = add_empty("Joint_ArmR", (0.04 * s, -0.36 * s, 0.40 * s), j_torso)
    j_legL = add_empty("Joint_LegL", (0, 0.18 * s, 0.46 * s), j_root)
    j_legR = add_empty("Joint_LegR", (0, -0.18 * s, 0.46 * s), j_root)
    j_tail = add_empty("Joint_Tail", (-0.28 * s, 0, 0.14 * s), j_torso)
    bpy.context.view_layer.update()
    return {
        "Root": j_root, "Torso": j_torso, "Head": j_head,
        "ArmL": j_armL, "ArmR": j_armR, "LegL": j_legL, "LegR": j_legR, "Tail": j_tail
    }


def build_character(char_id):
    clear_scene()
    s = 1.14 if char_id == "melo" else (0.96 if char_id == "michi" else 1.0)
    joints = make_joints(s)

    palettes = {
        "emil":   ("#94a3b8", "#e2e8f0", "#d62828", "#f472b6", "#1e293b"),
        "jariko": ("#8b6944", "#ebd8b7", "#f7b500", "#111111", "#0b4da2"),
        "chichi": ("#fffdf7", "#f7b500", "#d62828", "#eab308", "#1e293b"),
        "melo":   ("#f1f5f9", "#cbd5e1", "#f7b500", "#6b3e1b", "#334155"),
        "boby":   ("#d97706", "#fef3c7", "#0b4da2", "#451a03", "#1d4ed8"),
        "rana":   ("#16a34a", "#bbf7d0", "#7c3aed", "#f7b500", "#312e81"),
        "lola":   ("#059669", "#a7f3d0", "#ec4899", "#065f46", "#0f172a"),
        "michi":  ("#27272a", "#a1a1aa", "#9333ea", "#facc15", "#581c87"),
    }
    main_hex, belly_hex, acc_hex, det_hex, outfit_hex = palettes[char_id]
    m_main = make_mat("Main", hex_to_rgba(main_hex), roughness=0.42)
    m_belly = make_mat("Belly", hex_to_rgba(belly_hex), roughness=0.48)
    m_acc = make_mat("Accent", hex_to_rgba(acc_hex), roughness=0.28)
    m_det = make_mat("Detail", hex_to_rgba(det_hex), roughness=0.35)
    m_outfit = make_mat("Outfit", hex_to_rgba(outfit_hex), roughness=0.55)
    m_white = make_mat("White", hex_to_rgba("#ffffff"), roughness=0.18)
    m_black = make_mat("Black", hex_to_rgba("#111111"), roughness=0.18)
    m_gold = make_mat("Gold", hex_to_rgba("#facc15"), roughness=0.2, metallic=0.8)

    def p(joint_key, kind, name, world_loc, rot=(0, 0, 0), scale=(1, 1, 1), mat=m_main, segs=18):
        parent = joints[joint_key]
        wpos = Vector(world_loc) * s
        local_pos = parent.matrix_world.inverted() @ wpos
        obj = add_prim(kind, name, local_pos, rot, tuple(v * s for v in scale), mat, segs)
        obj.parent = parent
        return obj

    # Sculpted athletic torso (upper chest + tapered waist + fighter shorts)
    chest_rx = 0.36 if char_id == "melo" else 0.30
    p("Torso", "sphere", "Chest", (0.02, 0, 0.80), scale=(chest_rx, chest_rx * 0.96, 0.32), mat=m_main)
    p("Torso", "sphere", "Belly", (0.15, 0, 0.76), scale=(0.19, 0.21, 0.22), mat=m_belly)
    p("Torso", "cyl", "Shorts", (0, 0, 0.54), scale=(chest_rx * 0.88, chest_rx * 0.85, 0.22), mat=m_outfit)

    # Expressive stylized head
    head_r = 0.34 if char_id in ("emil", "rana") else 0.31
    p("Head", "sphere", "HeadMesh", (0.04, 0, 1.32), scale=(head_r * 1.06, head_r, head_r * 0.95), mat=m_main)

    # Expressive eyes with anime/arcade white glint + determined eyebrows!
    if char_id not in ("jariko", "lola"):
        eye_z = 1.50 if char_id == "rana" else 1.36
        eye_x = 0.26 if char_id != "rana" else 0.19
        eye_y = 0.15 if char_id == "rana" else 0.12
        eye_m = m_gold if char_id == "michi" else m_white
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "sphere", f"Eye{side}", (eye_x, sign * eye_y, eye_z), scale=(0.085, 0.085, 0.098), mat=eye_m, segs=12)
            p("Head", "sphere", f"Pupil{side}", (eye_x + 0.068, sign * eye_y, eye_z), scale=(0.042, 0.042, 0.052), mat=m_black, segs=10)
            p("Head", "sphere", f"Glint{side}", (eye_x + 0.095, sign * (eye_y + 0.02), eye_z + 0.025), scale=(0.018, 0.018, 0.018), mat=m_white, segs=8)
            p("Head", "box", f"Brow{side}", (eye_x + 0.04, sign * eye_y, eye_z + 0.105), rot=(sign * -0.28, 0, sign * 0.22), scale=(0.045, 0.145, 0.036), mat=m_black)

    # Stylized arms with shoulder pads/sleeves + chunky boxing gloves/paws
    glove_mat = m_acc if char_id in ("emil", "chichi", "michi") else m_main
    glove_r = 0.175 if char_id == "emil" else 0.145
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Arm{side}", "sphere", f"Shoulder{side}", (0.04, sign * 0.36, 0.88), scale=(0.13, 0.13, 0.13), mat=m_outfit)
        p(f"Arm{side}", "cyl", f"UpperArm{side}", (0.20, sign * 0.39, 0.84), rot=(0, 1.25, sign * 0.18), scale=(0.095, 0.095, 0.36), mat=m_main)
        p(f"Arm{side}", "sphere", f"Fist{side}", (0.42, sign * 0.44, 0.77), scale=(glove_r, glove_r, glove_r), mat=glove_mat)

    # Stylized sneakers & legs
    shoe_mat = m_acc
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Leg{side}", "cyl", f"Thigh{side}", (0, sign * 0.18, 0.27), scale=(0.105, 0.105, 0.36), mat=m_main)
        p(f"Leg{side}", "sphere", f"Shoe{side}", (0.11, sign * 0.19, 0.09), scale=(0.22, 0.135, 0.095), mat=shoe_mat)
        p(f"Leg{side}", "box", f"Sole{side}", (0.11, sign * 0.19, 0.03), scale=(0.36, 0.22, 0.045), mat=m_white)

    # Iconic features per character
    if char_id == "emil":
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "sphere", f"Ear{side}", (-0.02, sign * 0.26, 1.63), scale=(0.085, 0.185, 0.185), mat=m_main)
            p("Head", "sphere", f"EarIn{side}", (0.04, sign * 0.26, 1.63), scale=(0.05, 0.115, 0.115), mat=m_det)
        p("Head", "cyl", "Headband", (0.04, 0, 1.44), scale=(0.34, 0.32, 0.085), mat=m_acc)
        p("Head", "box", "BandTail1", (-0.36, 0.06, 1.42), rot=(0, 0.32, 0.18), scale=(0.38, 0.05, 0.095), mat=m_acc)
        p("Head", "box", "BandTail2", (-0.34, -0.06, 1.36), rot=(0, 0.55, -0.18), scale=(0.32, 0.05, 0.085), mat=m_acc)
        p("Head", "cone", "Snout", (0.38, 0, 1.28), rot=(0, math.pi / 2, 0), scale=(0.135, 0.135, 0.23), mat=m_main)
        p("Head", "sphere", "Nose", (0.49, 0, 1.29), scale=(0.072, 0.072, 0.072), mat=m_det)
        p("Head", "box", "Tooth1", (0.37, 0.04, 1.20), scale=(0.045, 0.05, 0.095), mat=m_white)
        p("Head", "box", "Tooth2", (0.37, -0.04, 1.20), scale=(0.045, 0.05, 0.095), mat=m_white)
        p("Tail", "cyl", "RatTail", (-0.54, 0, 0.68), rot=(0, 1.05, 0), scale=(0.045, 0.045, 0.72), mat=m_det)

    elif char_id == "jariko":
        for i, ang in enumerate((-0.42, 0.0, 0.45)):
            p("Head", "cone", f"Crest{i}", (-0.04 - i * 0.06, 0, 1.65), rot=(0, ang, 0), scale=(0.08, 0.07, 0.27), mat=m_det)
        p("Head", "box", "Glasses", (0.32, 0, 1.36), scale=(0.085, 0.48, 0.135), mat=m_black)
        glint = make_mat("CyanGlint", hex_to_rgba("#38bdf8"), 0.08, 0.6, hex_to_rgba("#38bdf8"), 0.5)
        p("Head", "box", "LensL", (0.365, 0.12, 1.36), scale=(0.03, 0.18, 0.095), mat=glint)
        p("Head", "box", "LensR", (0.365, -0.12, 1.36), scale=(0.03, 0.18, 0.095), mat=glint)
        p("Head", "cone", "Beak", (0.44, 0, 1.25), rot=(0, math.pi / 2, 0), scale=(0.115, 0.115, 0.35), mat=m_acc)
        for side, sign in (("L", 1), ("R", -1)):
            p(f"Arm{side}", "sphere", f"Wing{side}", (0.14, sign * 0.44, 0.80), scale=(0.30, 0.09, 0.16), mat=m_main)
        p("Tail", "cone", "BirdTail", (-0.54, 0, 0.70), rot=(0, -1.1, 0), scale=(0.16, 0.18, 0.54), mat=m_main)

    elif char_id == "chichi":
        for i in range(3):
            p("Head", "sphere", f"Comb{i}", (0.09 - i * 0.11, 0, 1.65 + (0.05 if i == 1 else 0)), scale=(0.10, 0.055, 0.16), mat=m_acc)
        p("Head", "sphere", "Wattle", (0.31, 0, 1.15), scale=(0.065, 0.085, 0.10), mat=m_acc)
        p("Head", "cone", "Beak", (0.40, 0, 1.25), rot=(0, math.pi / 2, 0), scale=(0.10, 0.10, 0.28), mat=m_gold)
        p("Torso", "cyl", "Scarf", (0.02, 0, 1.01), scale=(0.24, 0.24, 0.09), mat=m_belly)
        p("Tail", "cone", "RoosterTail1", (-0.56, 0, 0.86), rot=(0, -0.7, 0), scale=(0.16, 0.13, 0.64), mat=m_acc)
        p("Tail", "cone", "RoosterTail2", (-0.60, 0, 0.68), rot=(0, -1.0, 0), scale=(0.13, 0.11, 0.54), mat=m_gold)

    elif char_id == "melo":
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"Horn{side}", (0.03, sign * 0.20, 1.70), rot=(sign * 0.45, -0.35, 0), scale=(0.095, 0.095, 0.48), mat=m_det)
            p("Head", "sphere", f"Ear{side}", (-0.06, sign * 0.31, 1.42), scale=(0.08, 0.17, 0.065), mat=m_main)
        p("Head", "cone", "Beard", (0.29, 0, 1.06), rot=(0, math.pi, 0), scale=(0.09, 0.09, 0.26), mat=m_main)
        p("Torso", "torus", "GoldChain", (0.08, 0, 0.96), rot=(0, 0.4, 0), scale=(0.28, 0.28, 0.22), mat=m_gold)
        p("Tail", "sphere", "GoatTail", (-0.38, 0, 0.66), scale=(0.11, 0.09, 0.15), mat=m_main)

    elif char_id == "boby":
        p("Head", "box", "EarL", (-0.02, 0.31, 1.40), rot=(0.35, 0, 0), scale=(0.13, 0.08, 0.30), mat=m_det)
        p("Head", "cone", "EarR", (-0.02, -0.24, 1.63), rot=(-0.2, 0, 0), scale=(0.09, 0.09, 0.26), mat=m_det)
        p("Head", "box", "Snout", (0.34, 0, 1.25), scale=(0.26, 0.22, 0.17), mat=m_belly)
        p("Head", "sphere", "Nose", (0.47, 0, 1.30), scale=(0.075, 0.085, 0.06), mat=m_black)
        p("Head", "cyl", "Bone", (0.40, 0, 1.16), rot=(math.pi / 2, 0, 0), scale=(0.045, 0.045, 0.40), mat=m_white)
        p("Torso", "cyl", "Collar", (0.03, 0, 1.01), scale=(0.24, 0.24, 0.085), mat=m_acc)
        p("Tail", "cyl", "DogTail", (-0.50, 0, 0.74), rot=(0, 0.75, 0), scale=(0.07, 0.07, 0.48), mat=m_main)

    elif char_id == "rana":
        p("Head", "sphere", "Cap", (0.02, 0, 1.50), scale=(0.29, 0.28, 0.16), mat=m_acc)
        p("Head", "box", "CapBrim", (-0.25, 0, 1.48), scale=(0.25, 0.26, 0.045), mat=m_acc)
        p("Head", "box", "Mouth", (0.32, 0, 1.21), scale=(0.13, 0.38, 0.065), mat=m_det)
        p("Torso", "torus", "Chain", (0.06, 0, 0.96), rot=(0, 0.35, 0), scale=(0.27, 0.27, 0.20), mat=m_gold)

    elif char_id == "lola":
        p("Head", "box", "PinkShades", (0.32, 0, 1.36), scale=(0.09, 0.46, 0.13), mat=m_acc)
        for i in range(5):
            p("Torso", "cone", f"Spike{i}", (-0.20 - i * 0.05, 0, 1.08 - i * 0.11), rot=(0, -0.7, 0), scale=(0.06, 0.05, 0.19), mat=m_det)
        p("Head", "cone", "HeadSpike", (-0.09, 0, 1.63), rot=(0, -0.3, 0), scale=(0.07, 0.06, 0.24), mat=m_det)
        p("Tail", "cone", "IguanaTail", (-0.70, 0, 0.64), rot=(0, -1.35, 0), scale=(0.12, 0.12, 0.94), mat=m_main)

    elif char_id == "michi":
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"CatEar{side}", (0.02, sign * 0.20, 1.63), scale=(0.10, 0.10, 0.26), mat=m_main)
        p("Torso", "cyl", "JacketCollar", (0.02, 0, 1.01), scale=(0.26, 0.26, 0.11), mat=m_acc)
        p("Head", "sphere", "CatNose", (0.35, 0, 1.28), scale=(0.05, 0.06, 0.045), mat=make_mat("PinkNose", hex_to_rgba("#f472b6")))
        p("Tail", "cyl", "CatTail", (-0.56, 0, 0.80), rot=(0, 0.65, 0), scale=(0.06, 0.06, 0.68), mat=m_main)

    out_path = os.path.join(OUT_DIR, f"{char_id}.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=False, export_animations=False)
    print(f"Exported stylized fighter {out_path}")


def build_mythic_beast(beast_id):
    """Builds a completely separate, badass articulated 3D Mythological Beast model!"""
    clear_scene()
    s = 1.32
    joints = make_joints(s)

    cfg = {
        "beast_wolf":     ("#18181b", "#ef4444", "#facc15", "#38bdf8"),  # Cerbero / Fenrir
        "beast_phoenix":  ("#dc2626", "#facc15", "#f97316", "#fffbeb"),  # Fénix / Basilisco
        "beast_minotaur": ("#451a03", "#dc2626", "#facc15", "#1c1917"),  # Minotauro Titán
        "beast_dragon":   ("#064e3b", "#10b981", "#facc15", "#a855f7"),  # Dragón Quetzal / Quimera
    }[beast_id]
    body_h, glow_h, gold_h, accent_h = cfg

    m_body = make_mat("BeastBody", hex_to_rgba(body_h), roughness=0.35, metallic=0.15)
    m_glow = make_mat("BeastGlow", hex_to_rgba(glow_h), roughness=0.2, emission=hex_to_rgba(glow_h), emission_strength=1.4)
    m_gold = make_mat("BeastGold", hex_to_rgba(gold_h), roughness=0.18, metallic=0.82)
    m_acc = make_mat("BeastAcc", hex_to_rgba(accent_h), roughness=0.3, emission=hex_to_rgba(accent_h), emission_strength=0.45)

    def p(joint_key, kind, name, world_loc, rot=(0, 0, 0), scale=(1, 1, 1), mat=m_body, segs=16):
        parent = joints[joint_key]
        wpos = Vector(world_loc) * s
        local_pos = parent.matrix_world.inverted() @ wpos
        obj = add_prim(kind, name, local_pos, rot, tuple(v * s for v in scale), mat, segs)
        obj.parent = parent
        return obj

    # Broad heroic muscular beast chest + glowing core armor!
    p("Torso", "sphere", "BeastChest", (0.04, 0, 0.84), scale=(0.44, 0.42, 0.38), mat=m_body)
    p("Torso", "box", "ArmorPlate", (0.28, 0, 0.82), scale=(0.24, 0.46, 0.34), mat=m_gold)
    p("Torso", "sphere", "CoreGem", (0.41, 0, 0.84), scale=(0.11, 0.11, 0.11), mat=m_glow)
    # Armored spiked shoulder pauldrons & clawed arms
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Arm{side}", "sphere", f"Pauldron{side}", (0.05, sign * 0.46, 0.94), scale=(0.22, 0.22, 0.20), mat=m_gold)
        p(f"Arm{side}", "cone", f"PauldronSpike{side}", (0.05, sign * 0.56, 1.12), rot=(sign * 0.4, 0, 0), scale=(0.08, 0.08, 0.28), mat=m_glow)
        p(f"Arm{side}", "cyl", f"BeastArm{side}", (0.24, sign * 0.46, 0.82), rot=(0, 1.2, sign * 0.15), scale=(0.13, 0.13, 0.42), mat=m_body)
        p(f"Arm{side}", "sphere", f"BeastClaw{side}", (0.48, sign * 0.50, 0.76), scale=(0.20, 0.18, 0.18), mat=m_glow)

    # Strong beast legs & armored greaves
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Leg{side}", "cyl", f"BeastLeg{side}", (0, sign * 0.22, 0.28), scale=(0.14, 0.14, 0.40), mat=m_body)
        p(f"Leg{side}", "box", f"BeastFoot{side}", (0.12, sign * 0.22, 0.09), scale=(0.36, 0.22, 0.14), mat=m_gold)

    # Distinct Mythic Head + Wings + Tail per Beast Archetype!
    p("Head", "sphere", "BeastHead", (0.06, 0, 1.36), scale=(0.36, 0.33, 0.32), mat=m_body)
    # Blazing glowing eyes!
    for side, sign in (("L", 1), ("R", -1)):
        p("Head", "box", f"GlowEye{side}", (0.34, sign * 0.13, 1.40), rot=(0, 0, sign * 0.25), scale=(0.06, 0.12, 0.055), mat=m_glow)

    if beast_id == "beast_wolf":
        # Fierce Mythic Wolf Snout + Fangs + Spiked Mane + Blazing Tail
        p("Head", "box", "WolfSnout", (0.40, 0, 1.28), scale=(0.34, 0.24, 0.18), mat=m_body)
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"WolfEar{side}", (-0.04, sign * 0.22, 1.72), scale=(0.11, 0.11, 0.34), mat=m_body)
            p("Head", "cone", f"Fang{side}", (0.52, sign * 0.07, 1.17), rot=(0, math.pi, 0), scale=(0.035, 0.035, 0.12), mat=m_gold)
        for i in range(4):
            p("Torso", "cone", f"Mane{i}", (-0.18 - i * 0.08, 0, 1.22 - i * 0.14), rot=(0, -0.8, 0), scale=(0.12, 0.10, 0.34), mat=m_glow)
        p("Tail", "cone", "WolfTail", (-0.64, 0, 0.80), rot=(0, -0.9, 0), scale=(0.18, 0.18, 0.88), mat=m_glow)

    elif beast_id == "beast_phoenix":
        # Majestic Golden Beak + Fire Crown + Huge Multi-Feathered Blazing Wings!
        p("Head", "cone", "PhoenixBeak", (0.48, 0, 1.30), rot=(0, math.pi / 2, 0), scale=(0.14, 0.14, 0.42), mat=m_gold)
        for i, ang in enumerate((-0.45, 0, 0.45)):
            p("Head", "cone", f"FireCrown{i}", (-0.04 - i * 0.08, 0, 1.76), rot=(0, ang, 0), scale=(0.09, 0.07, 0.42), mat=m_glow)
        for side, sign in (("L", 1), ("R", -1)):
            for f_idx in range(3):
                p("Torso", "cone", f"WingFeather_{side}_{f_idx}",
                  (-0.42 - f_idx * 0.12, sign * (0.58 + f_idx * 0.16), 1.15 - f_idx * 0.22),
                  rot=(sign * (0.55 + f_idx * 0.15), -0.9, 0),
                  scale=(0.18, 0.12, 1.15 - f_idx * 0.18), mat=m_glow if f_idx % 2 == 0 else m_gold)
        p("Tail", "cone", "PhoenixTail", (-0.72, 0, 0.74), rot=(0, -1.2, 0), scale=(0.24, 0.22, 1.05), mat=m_glow)

    elif beast_id == "beast_minotaur":
        # Massive Curved Titan Bull Horns + Nose Ring + Armored Back Spikes!
        p("Head", "box", "BullSnout", (0.38, 0, 1.24), scale=(0.30, 0.32, 0.24), mat=m_acc)
        p("Head", "torus", "NoseRing", (0.53, 0, 1.18), rot=(0, math.pi / 2, 0), scale=(0.10, 0.10, 0.10), mat=m_gold)
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"TitanHorn{side}", (0.08, sign * 0.36, 1.76), rot=(sign * 0.75, -0.3, 0), scale=(0.14, 0.14, 0.78), mat=m_gold)
        p("Tail", "cyl", "BullTail", (-0.54, 0, 0.66), rot=(0, 1.1, 0), scale=(0.06, 0.06, 0.68), mat=m_body)

    else:
        # Winged Dragon Quetzal / Chimera: Horned Dragon Snout + Wings + Long Spiked Tail!
        p("Head", "box", "DragonSnout", (0.44, 0, 1.28), scale=(0.42, 0.26, 0.20), mat=m_body)
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "cone", f"DragonHorn{side}", (-0.12, sign * 0.22, 1.74), rot=(sign * 0.35, -0.65, 0), scale=(0.10, 0.10, 0.62), mat=m_gold)
            p("Torso", "cone", f"DragonWing{side}", (-0.48, sign * 0.64, 1.12), rot=(sign * 0.65, -0.85, 0), scale=(0.26, 0.10, 1.25), mat=m_glow)
        for i in range(4):
            p("Torso", "cone", f"DragonSpike{i}", (-0.26 - i * 0.08, 0, 1.16 - i * 0.14), rot=(0, -0.8, 0), scale=(0.09, 0.07, 0.30), mat=m_gold)
        p("Tail", "cone", "DragonTail", (-0.82, 0, 0.68), rot=(0, -1.35, 0), scale=(0.18, 0.18, 1.25), mat=m_body)

    out_path = os.path.join(OUT_DIR, f"{beast_id}.glb")
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", use_selection=False, export_animations=False)
    print(f"Exported Mythic Beast {out_path}")


if __name__ == "__main__":
    for cid in ("emil", "jariko", "chichi", "melo", "boby", "rana", "lola", "michi"):
        build_character(cid)
    for bid in ("beast_wolf", "beast_phoenix", "beast_minotaur", "beast_dragon"):
        build_mythic_beast(bid)
    print("ALL STYLIZED FIGHTERS + 4 MYTHIC BEASTS GENERATED!")
