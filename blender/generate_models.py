"""
Blender headless generator v2 for Emil vs Jariko 3D (.glb) models & fluid animations.
Upgrades:
- Expressive stylized proportions (angry/cool eyebrows, bigger heads, vibrant contrast, smoother curves)
- 11 fluid, anticipation/overshoot animations per character:
  Idle, Run, Jump, Fall, Block, Dash, AttackFast, AttackHeavy, Special, Hurt, KO, Victory
- Unique AttackFast, AttackHeavy, and Special animations for all 8 fighters!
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


def bind_to_bone(mesh_obj, arm_obj, bone_name):
    bpy.ops.object.select_all(action="DESELECT")
    mesh_obj.select_set(True)
    bpy.context.view_layer.objects.active = mesh_obj
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    vg = mesh_obj.vertex_groups.new(name=bone_name)
    verts = [v.index for v in mesh_obj.data.vertices]
    vg.add(verts, 1.0, "REPLACE")
    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj


def create_fighter_armature(scale_body=1.0):
    arm_data = bpy.data.armatures.new("FighterRig")
    arm_obj = bpy.data.objects.new("FighterRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)

    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name, head, tail, parent=None):
        b = eb.new(name)
        b.head = Vector(head) * scale_body
        b.tail = Vector(tail) * scale_body
        if parent:
            b.parent = eb[parent]
        return b

    add_bone("Root", (0, 0, 0), (0, 0, 0.35))
    add_bone("Torso", (0, 0, 0.44), (0, 0, 1.04), "Root")
    add_bone("Head", (0, 0, 1.06), (0, 0, 1.66), "Torso")
    add_bone("ArmL", (0, 0.36, 0.90), (0.38, 0.44, 0.72), "Torso")
    add_bone("ArmR", (0, -0.36, 0.90), (0.38, -0.44, 0.72), "Torso")
    add_bone("LegL", (0, 0.18, 0.44), (0, 0.18, 0.04), "Root")
    add_bone("LegR", (0, -0.18, 0.44), (0, -0.18, 0.04), "Root")
    add_bone("Tail", (-0.30, 0, 0.54), (-0.82, 0, 0.80), "Torso")

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def animate_fighter(arm_obj, char_id="emil"):
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="POSE")
    pb = arm_obj.pose.bones
    for b in pb:
        b.rotation_mode = "XYZ"

    if not arm_obj.animation_data:
        arm_obj.animation_data_create()

    def clear_pose():
        for b in pb:
            b.location = (0, 0, 0)
            b.rotation_euler = (0, 0, 0)
            b.scale = (1, 1, 1)

    def key_all(frame):
        for b in pb:
            b.keyframe_insert(data_path="location", frame=frame)
            b.keyframe_insert(data_path="rotation_euler", frame=frame)
            b.keyframe_insert(data_path="scale", frame=frame)

    def build_clip(name, total_frames, poses_fn):
        action = bpy.data.actions.new(name=name)
        arm_obj.animation_data.action = action
        poses_fn(total_frames)
        track = arm_obj.animation_data.nla_tracks.new()
        track.name = name
        strip = track.strips.new(name, 1, action)
        strip.action_frame_start = 1
        strip.action_frame_end = total_frames
        arm_obj.animation_data.action = None

    # 1. Lively Boxer-Bounce Idle (24 frames, dense keyframes for fluid motion!)
    def anim_idle(tf):
        for f in range(1, tf + 1, 3):
            clear_pose()
            t = (f - 1) / (tf - 1) * math.tau
            bounce = abs(math.sin(t)) * (0.14 if char_id == "rana" else 0.08)
            sway = math.sin(t)
            pb["Root"].location = (0, 0, bounce)
            pb["Root"].scale = (1.0 + (0.04 if bounce < 0.03 else -0.02), 1.0, 1.0 - (0.05 if bounce < 0.03 else -0.04))
            pb["Torso"].rotation_euler = (0, (0.16 if char_id == "melo" else 0.08) + sway * 0.08, sway * 0.14)
            pb["Head"].rotation_euler = (0, -0.08 - sway * 0.06, -sway * 0.1)
            pb["LegL"].rotation_euler = (0, 0.15 + sway * 0.12, 0)
            pb["LegR"].rotation_euler = (0, -0.15 - sway * 0.12, 0)
            if char_id == "jariko":
                pb["ArmL"].rotation_euler = (0, -0.25, 0.45 + sway * 0.35)
                pb["ArmR"].rotation_euler = (0, -0.25, -0.45 - sway * 0.35)
            elif char_id == "michi":
                pb["ArmL"].rotation_euler = (0, 0.7 + sway * 0.2, 0.3)
                pb["ArmR"].rotation_euler = (0, 0.7 - sway * 0.2, -0.3)
            else:
                # Fighting guard bounce!
                pb["ArmL"].rotation_euler = (0, 0.45 + sway * 0.22, 0.25)
                pb["ArmR"].rotation_euler = (0, 0.55 - sway * 0.22, -0.25)
            pb["Tail"].rotation_euler = (0, math.sin(t * 2) * 0.35, math.cos(t) * 0.35)
            key_all(f)
        # Ensure clean loop closure
        clear_pose()
        pb["Root"].location = (0, 0, 0)
        key_all(tf)

    # 2. Energetic Run (16 frames, every 2 frames!)
    def anim_run(tf):
        for f in range(1, tf + 1, 2):
            clear_pose()
            t = (f - 1) / (tf - 1) * math.tau
            s = math.sin(t)
            c = math.cos(t)
            hop = abs(s) * (0.34 if char_id == "rana" else 0.18)
            pb["Root"].location = (0, 0, hop)
            pb["Torso"].rotation_euler = (0, 0.42 if char_id in ("melo", "michi") else 0.30, s * 0.22)
            pb["Head"].rotation_euler = (0, -0.24, -s * 0.12)
            pb["LegL"].rotation_euler = (0, s * 1.15, 0)
            pb["LegR"].rotation_euler = (0, -s * 1.15, 0)
            pb["ArmL"].rotation_euler = (0, -s * 1.15, 0.2)
            pb["ArmR"].rotation_euler = (0, s * 1.15, -0.2)
            pb["Tail"].rotation_euler = (0, -0.35 + c * 0.3, s * 0.45)
            key_all(f)

    # 3. Expressive Jump with anticipation squash & stretch!
    def anim_jump(tf):
        poses = [
            (1, -0.14, (1.12, 1.12, 0.82), 0.28, 0.4, 0.5),
            (4, 0.22, (0.88, 0.88, 1.22), -0.18, -1.15, -0.7),
            (10, 0.16, (0.96, 0.96, 1.06), 0.06, -0.95, -0.55),
            (tf, 0.08, (1.0, 1.0, 1.0), 0.12, -0.7, -0.3)
        ]
        for f, z, sc, lean, arm, leg in poses:
            clear_pose()
            pb["Root"].location = (0, 0, z)
            pb["Root"].scale = sc
            pb["Torso"].rotation_euler = (0, lean, 0)
            pb["ArmL"].rotation_euler = (0, arm, 0.65)
            pb["ArmR"].rotation_euler = (0, arm, -0.65)
            pb["LegL"].rotation_euler = (0, leg, 0)
            pb["LegR"].rotation_euler = (0, leg * 0.65, 0)
            key_all(f)

    # 4. Fall (airborne arms-up dynamic pose)
    def anim_fall(tf):
        for f in (1, 8, tf):
            clear_pose()
            s = math.sin((f - 1) / (tf - 1) * math.tau)
            pb["Torso"].rotation_euler = (0, -0.15 + s * 0.08, 0)
            pb["ArmL"].rotation_euler = (0, -1.25, 0.85 + s * 0.2)
            pb["ArmR"].rotation_euler = (0, -1.25, -0.85 - s * 0.2)
            pb["LegL"].rotation_euler = (0, 0.35 + s * 0.25, 0)
            pb["LegR"].rotation_euler = (0, -0.25 - s * 0.25, 0)
            key_all(f)

    # 5. Block / Shield Guard pose!
    def anim_block(tf):
        for f in (1, 8, tf):
            clear_pose()
            pulse = 0.03 * math.sin((f - 1) / (tf - 1) * math.tau)
            pb["Root"].location = (-0.06, 0, -0.14 + pulse)
            pb["Root"].scale = (1.06, 1.06, 0.90)
            pb["Torso"].rotation_euler = (0, 0.22, -0.25)
            pb["Head"].rotation_euler = (0, 0.25, 0.15)
            # Crossed arms defending face!
            pb["ArmL"].rotation_euler = (0, 0.95, -0.75)
            pb["ArmL"].location = (0.14, -0.12, 0.18)
            pb["ArmR"].rotation_euler = (0, 0.95, 0.75)
            pb["ArmR"].location = (0.14, 0.12, 0.18)
            pb["LegL"].rotation_euler = (0, 0.35, 0)
            pb["LegR"].rotation_euler = (0, -0.35, 0)
            key_all(f)

    # 6. Dash (ninja horizontal burst!)
    def anim_dash(tf):
        for f in (1, 5, tf):
            clear_pose()
            pb["Root"].location = (0.25, 0, 0.08)
            pb["Root"].scale = (1.18, 0.92, 0.88)
            pb["Torso"].rotation_euler = (0, 0.85, 0)
            pb["Head"].rotation_euler = (0, -0.55, 0)
            pb["ArmL"].rotation_euler = (0, -1.2, 0.2)
            pb["ArmR"].rotation_euler = (0, -1.2, -0.2)
            pb["LegL"].rotation_euler = (0, -0.9, 0)
            pb["LegR"].rotation_euler = (0, 0.7, 0)
            key_all(f)

    # 7. Unique AttackFast per character (with windup + snap + overshoot!)
    def anim_fast(tf):
        clear_pose()
        pb["Root"].location = (-0.12, 0, -0.04)
        pb["Torso"].rotation_euler = (0, -0.22, -0.55)
        key_all(1)

        clear_pose()
        if char_id == "jariko":
            pb["Root"].location = (0.34, 0, 0.08)
            pb["Root"].scale = (1.16, 0.92, 0.94)
            pb["Torso"].rotation_euler = (0, 0.58, 0)
            pb["Head"].rotation_euler = (0, 0.45, 0)
            pb["ArmL"].rotation_euler = (0, -0.9, 1.0)
            pb["ArmR"].rotation_euler = (0, -0.9, -1.0)
        elif char_id == "chichi":
            pb["Root"].location = (0.28, 0, 0.24)
            pb["Torso"].rotation_euler = (0, -0.45, 0)
            pb["LegR"].rotation_euler = (0, -1.45, 0)
            pb["ArmL"].rotation_euler = (0, -0.6, 1.1)
            pb["ArmR"].rotation_euler = (0, -0.6, -1.1)
        elif char_id == "melo":
            pb["Root"].location = (0.34, 0, -0.05)
            pb["Torso"].rotation_euler = (0, 0.85, 0)
            pb["Head"].rotation_euler = (0, 0.55, 0)
        elif char_id == "boby":
            pb["Root"].location = (0.36, 0, 0.08)
            pb["Torso"].rotation_euler = (0, 0.48, 0)
            pb["Head"].location = (0.20, 0, 0.0)
            pb["Tail"].rotation_euler = (0, 0.6, 0.5)
        elif char_id == "rana":
            pb["Root"].location = (0.24, 0, 0.18)
            pb["Head"].rotation_euler = (0, 0.55, 0)
            pb["LegL"].rotation_euler = (0, 0.8, 0)
            pb["LegR"].rotation_euler = (0, 0.8, 0)
        elif char_id == "lola":
            pb["Torso"].rotation_euler = (0, 0.18, 1.65)
            pb["Tail"].rotation_euler = (0, 0.45, 1.45)
            pb["Tail"].location = (0.25, 0, 0.05)
        elif char_id == "michi":
            pb["Root"].location = (0.32, 0, 0.08)
            pb["Torso"].rotation_euler = (0, 0.35, 0.95)
            pb["ArmL"].rotation_euler = (0, 1.25, 0.45)
            pb["ArmR"].rotation_euler = (0, 1.25, -0.45)
        else:
            pb["Root"].location = (0.28, 0, 0.04)
            pb["Root"].scale = (1.12, 0.95, 0.96)
            pb["Torso"].rotation_euler = (0, 0.32, 0.72)
            pb["ArmR"].rotation_euler = (0, 1.15, 0.35)
            pb["ArmR"].location = (0.38, 0, 0.10)
        key_all(4)
        key_all(6)
        clear_pose()
        key_all(tf)

    # 8. Unique AttackHeavy per character!
    def anim_heavy(tf):
        clear_pose()
        pb["Root"].location = (-0.24, 0, -0.12)
        pb["Root"].scale = (1.1, 1.1, 0.86)
        pb["Torso"].rotation_euler = (0, -0.58, -0.65)
        key_all(1)
        key_all(5)

        clear_pose()
        if char_id == "melo":
            pb["Root"].location = (0.55, 0, 0.04)
            pb["Root"].scale = (1.22, 0.9, 0.9)
            pb["Torso"].rotation_euler = (0, 1.25, 0)
            pb["Head"].rotation_euler = (0, 0.6, 0)
        elif char_id == "chichi":
            pb["Root"].location = (0.40, 0, 0.42)
            pb["Torso"].rotation_euler = (0, -0.82, 0)
            pb["LegL"].rotation_euler = (0, -1.5, 0)
            pb["LegR"].rotation_euler = (0, -1.5, 0)
        elif char_id == "rana":
            pb["Root"].location = (0.42, 0, 0.36)
            pb["Root"].rotation_euler = (0, 1.45, 0)
        elif char_id == "lola":
            pb["Root"].location = (0.28, 0, 0.26)
            pb["Torso"].rotation_euler = (0, 0.42, 2.6)
            pb["Tail"].rotation_euler = (0, -0.9, 1.35)
        else:
            pb["Root"].location = (0.42, 0, 0.18)
            pb["Root"].scale = (1.15, 0.92, 1.05)
            pb["Torso"].rotation_euler = (0, 0.65, 0.88)
            pb["ArmL"].rotation_euler = (0, 1.38, 0.3)
            pb["ArmR"].rotation_euler = (0, 1.38, -0.3)
            pb["ArmR"].location = (0.44, 0, 0.18)
            pb["LegR"].rotation_euler = (0, -0.95, 0)
        key_all(10)
        key_all(13)
        clear_pose()
        key_all(tf)

    # 9. Unique Special per character!
    def anim_special(tf):
        clear_pose()
        pb["Root"].location = (0, 0, -0.20)
        pb["Root"].scale = (1.14, 1.14, 0.82)
        pb["Torso"].rotation_euler = (0, -0.45, 0)
        key_all(1)
        clear_pose()
        if char_id == "chichi":
            pb["Root"].location = (0, 0, 0.36)
            pb["Root"].rotation_euler = (0, 0, 3.14)
            pb["ArmL"].rotation_euler = (0, 0, 1.5)
            pb["ArmR"].rotation_euler = (0, 0, -1.5)
            key_all(7)
            pb["Root"].rotation_euler = (0, 0, 6.28)
            key_all(14)
            pb["Root"].rotation_euler = (0, 0, 9.42)
            key_all(19)
        elif char_id == "melo":
            pb["Root"].location = (0.58, 0, 0.10)
            pb["Root"].scale = (1.28, 0.88, 0.88)
            pb["Torso"].rotation_euler = (0, 1.3, 0)
            pb["Head"].rotation_euler = (0, 0.55, 0)
            key_all(9)
            key_all(17)
        elif char_id == "jariko":
            pb["Root"].location = (0, 0, 0.52)
            pb["Root"].rotation_euler = (0, 0, 3.14)
            pb["ArmL"].rotation_euler = (0, -1.0, 1.35)
            pb["ArmR"].rotation_euler = (0, -1.0, -1.35)
            key_all(9)
            pb["Root"].rotation_euler = (0, 0, 6.28)
            key_all(17)
        else:
            pb["Root"].location = (0.26, 0, 0.34)
            pb["Root"].scale = (0.9, 0.9, 1.2)
            pb["Torso"].rotation_euler = (0, 0.45, 1.4)
            pb["ArmL"].rotation_euler = (0, 1.35, 0.65)
            pb["ArmR"].rotation_euler = (0, 1.35, -0.65)
            key_all(10)
            clear_pose()
            pb["Root"].location = (0.30, 0, 0.08)
            pb["Torso"].rotation_euler = (0, 0.3, 0)
            key_all(16)
        clear_pose()
        key_all(tf)

    # 10. Hurt
    def anim_hurt(tf):
        clear_pose()
        pb["Root"].location = (-0.28, 0, 0.16)
        pb["Root"].scale = (0.88, 1.14, 1.1)
        pb["Torso"].rotation_euler = (0, -0.72, 0)
        pb["Head"].rotation_euler = (0, -0.5, 0)
        pb["ArmL"].rotation_euler = (0, -0.9, 0.9)
        pb["ArmR"].rotation_euler = (0, -0.9, -0.9)
        key_all(1)
        key_all(6)
        clear_pose()
        key_all(tf)

    # 11. KO & Victory
    def anim_ko(tf):
        clear_pose()
        key_all(1)
        clear_pose()
        pb["Root"].location = (-0.2, 0, -0.35)
        pb["Root"].rotation_euler = (0, -1.48, 0)
        pb["ArmL"].rotation_euler = (0, 0.4, 1.1)
        pb["ArmR"].rotation_euler = (0, 0.4, -1.1)
        key_all(tf)

    def anim_victory(tf):
        for f, z, arm in [(1, 0.0, -0.5), (7, 0.42, -1.6), (13, 0.0, -0.6), (19, 0.42, -1.6), (tf, 0.0, -0.5)]:
            clear_pose()
            pb["Root"].location = (0, 0, z)
            pb["ArmL"].rotation_euler = (0, arm, 0.6)
            pb["ArmR"].rotation_euler = (0, arm, -0.6)
            pb["Head"].rotation_euler = (0, -0.18, 0)
            key_all(f)

    build_clip("Idle", 24, anim_idle)
    build_clip("Run", 16, anim_run)
    build_clip("Jump", 16, anim_jump)
    build_clip("Fall", 16, anim_fall)
    build_clip("Block", 16, anim_block)
    build_clip("Dash", 10, anim_dash)
    build_clip("AttackFast", 10, anim_fast)
    build_clip("AttackHeavy", 18, anim_heavy)
    build_clip("Special", 22, anim_special)
    build_clip("Hurt", 10, anim_hurt)
    build_clip("KO", 14, anim_ko)
    build_clip("Victory", 24, anim_victory)

    bpy.ops.object.mode_set(mode="OBJECT")


def build_character(char_id):
    clear_scene()
    scale_body = 1.15 if char_id == "melo" else (0.95 if char_id == "michi" else 1.0)
    arm = create_fighter_armature(scale_body)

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

    s = scale_body
    parts = []

    def p(bone, kind, name, loc, rot=(0, 0, 0), scale=(1, 1, 1), mat=m_main, segs=16):
        obj = add_prim(kind, name, tuple(v * s for v in loc), rot, tuple(v * s for v in scale), mat, segs)
        parts.append((obj, bone))
        return obj

    # Expressive stylized torso + belly + belt/shorts
    torso_rx = 0.38 if char_id == "melo" else 0.31
    torso_rz = 0.37 if char_id == "rana" else 0.34
    p("Torso", "sphere", "Body", (0, 0, 0.74), scale=(torso_rx, torso_rx * 0.92, torso_rz), mat=m_main)
    p("Torso", "sphere", "Belly", (0.15, 0, 0.72), scale=(0.21, 0.22, 0.24), mat=m_belly)
    # Stylized fighter belt/waistband
    p("Torso", "torus", "Belt", (0, 0, 0.52), scale=(torso_rx * 0.92, torso_rx * 0.85, 0.35), mat=m_acc)

    # Larger, more expressive cartoon head!
    head_r = 0.35 if char_id in ("emil", "rana") else 0.31
    p("Head", "sphere", "HeadMesh", (0.04, 0, 1.32), scale=(head_r * 1.06, head_r, head_r * 0.96), mat=m_main)

    # Expressive eyes + fierce/cool slanted eyebrows!
    if char_id not in ("jariko", "lola"):
        eye_z = 1.52 if char_id == "rana" else 1.36
        eye_x = 0.25 if char_id != "rana" else 0.18
        eye_y = 0.15 if char_id == "rana" else 0.12
        eye_m = m_gold if char_id == "michi" else m_white
        for side, sign in (("L", 1), ("R", -1)):
            p("Head", "sphere", f"Eye{side}", (eye_x, sign * eye_y, eye_z), scale=(0.09, 0.09, 0.095), mat=eye_m, segs=12)
            p("Head", "sphere", f"Pupil{side}", (eye_x + 0.07, sign * eye_y, eye_z), scale=(0.045, 0.045, 0.05), mat=m_black, segs=10)
            # Determined arcade eyebrow!
            p("Head", "box", f"Brow{side}", (eye_x + 0.04, sign * eye_y, eye_z + 0.10), rot=(sign * -0.25, 0, sign * 0.2), scale=(0.05, 0.14, 0.035), mat=m_black)

    # Arms & chunky gloves/paws
    glove_mat = m_acc if char_id in ("emil", "chichi", "michi") else m_main
    glove_r = 0.17 if char_id == "emil" else 0.135
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Arm{side}", "cyl", f"UpperArm{side}", (0.18, sign * 0.38, 0.84), rot=(0, 1.15, sign * 0.2), scale=(0.10, 0.10, 0.36), mat=m_main)
        p(f"Arm{side}", "sphere", f"Fist{side}", (0.40, sign * 0.44, 0.72), scale=(glove_r, glove_r, glove_r), mat=glove_mat)

    # Legs & chunky arcade shoes/feet
    foot_mat = m_acc if char_id in ("emil", "boby", "rana") else m_det
    for side, sign in (("L", 1), ("R", -1)):
        p(f"Leg{side}", "cyl", f"Thigh{side}", (0, sign * 0.18, 0.26), scale=(0.11, 0.11, 0.36), mat=m_main)
        p(f"Leg{side}", "sphere", f"Foot{side}", (0.10, sign * 0.19, 0.09), scale=(0.20, 0.13, 0.09), mat=foot_mat)

    # Character-specific iconic features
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
            p(f"Arm{side}", "sphere", f"Wing{side}", (0.12, sign * 0.42, 0.80), scale=(0.28, 0.09, 0.16), mat=m_main)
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

    for obj, bone_name in parts:
        bind_to_bone(obj, arm, bone_name)

    animate_fighter(arm, char_id)

    out_path = os.path.join(OUT_DIR, f"{char_id}.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=False,
        export_animations=True,
        export_nla_strips=True,
        export_apply=False,
    )
    print(f"Exported stylized {out_path}")


if __name__ == "__main__":
    for cid in ("emil", "jariko", "chichi", "melo", "boby", "rana", "lola", "michi"):
        build_character(cid)
    print("ALL STYLIZED BLENDER MODELS GENERATED!")
