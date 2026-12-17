import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { CharacterId, FighterState } from '../shared/types';
import { getCharacter } from '../shared/characters';

export interface FighterJoints {
  root?: THREE.Object3D;
  torso?: THREE.Object3D;
  head?: THREE.Object3D;
  armL?: THREE.Object3D;
  armR?: THREE.Object3D;
  legL?: THREE.Object3D;
  legR?: THREE.Object3D;
  tail?: THREE.Object3D;
}

export interface FighterVisualInstance {
  root: THREE.Group;
  modelGroup: THREE.Group;
  joints: FighterJoints;
  baseY: Map<THREE.Object3D, number>;
  wheelchair: THREE.Object3D | null;
  shieldMesh: THREE.Mesh;
  auraMesh: THREE.Mesh;
  slashMesh: THREE.Mesh;
  beastWings: THREE.Group;
  beastHorns: THREE.Group;
  beastAura: THREE.Mesh;
  flashMeshes: THREE.Mesh[];
  originalEmissive: Map<THREE.Material, THREE.Color>;
}

/**
 * Loads Blender-exported articulated .glb models and animates every joint
 * (Torso, Head, ArmL, ArmR, LegL, LegR, Tail) at 60 FPS with Smash-style
 * full-body kinematics, melee slash arcs, and Mythological Beast 3D forms!
 */
export class ModelManager {
  private loader = new GLTFLoader();
  private cache = new Map<string, GLTF>();
  private loadingPromises = new Map<string, Promise<GLTF | null>>();

  public async preloadAll(onProgress?: (loaded: number, total: number) => void): Promise<void> {
    const keys: string[] = [
      'emil', 'jariko', 'chichi', 'melo', 'boby', 'rana', 'lola', 'michi', 'wheelchair'
    ];
    let done = 0;
    await Promise.all(
      keys.map(async (key) => {
        await this.loadRaw(key);
        done++;
        onProgress?.(done, keys.length);
      })
    );
  }

  private async loadRaw(key: string): Promise<GLTF | null> {
    if (this.cache.has(key)) return this.cache.get(key)!;
    if (this.loadingPromises.has(key)) return this.loadingPromises.get(key)!;

    const p = this.loader
      .loadAsync(`/models/${key}.glb?v=3`)
      .then((gltf) => {
        this.cache.set(key, gltf);
        return gltf;
      })
      .catch((err) => {
        console.warn(`Could not load /models/${key}.glb, using fallback:`, err);
        return null;
      });

    this.loadingPromises.set(key, p);
    return p;
  }

  public createFighterInstance(charId: CharacterId, withWheelchair: boolean): FighterVisualInstance {
    const root = new THREE.Group();
    const modelGroup = new THREE.Group();
    root.add(modelGroup);

    const flashMeshes: THREE.Mesh[] = [];
    const originalEmissive = new Map<THREE.Material, THREE.Color>();
    const joints: FighterJoints = {};
    const baseY = new Map<THREE.Object3D, number>();
    const def = getCharacter(charId);

    const gltf = this.cache.get(charId);
    if (gltf) {
      const cloned = gltf.scene.clone(true);
      cloned.traverse((node) => {
        if (node.name === 'Joint_Root') joints.root = node;
        else if (node.name === 'Joint_Torso') joints.torso = node;
        else if (node.name === 'Joint_Head') joints.head = node;
        else if (node.name === 'Joint_ArmL') joints.armL = node;
        else if (node.name === 'Joint_ArmR') joints.armR = node;
        else if (node.name === 'Joint_LegL') joints.legL = node;
        else if (node.name === 'Joint_LegR') joints.legR = node;
        else if (node.name === 'Joint_Tail') joints.tail = node;

        if ((node as THREE.Mesh).isMesh) {
          const mesh = node as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          if (Array.isArray(mesh.material)) {
            mesh.material = mesh.material.map((m) => m.clone());
          } else if (mesh.material) {
            mesh.material = mesh.material.clone();
          }
          flashMeshes.push(mesh);
          const mat = mesh.material as THREE.MeshStandardMaterial;
          if (mat && mat.emissive) {
            originalEmissive.set(mat, mat.emissive.clone());
          }
        }
      });
      if (joints.root) baseY.set(joints.root, joints.root.position.y);
      if (joints.torso) baseY.set(joints.torso, joints.torso.position.y);
      modelGroup.add(cloned);
    } else {
      const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.8, 6, 12), mat);
      body.position.y = 0.8;
      body.castShadow = true;
      modelGroup.add(body);
      flashMeshes.push(body);
      originalEmissive.set(mat, mat.emissive.clone());
    }

    // 1. Mythological Beast 3D Wings (attached to Torso!)
    const beastWings = new THREE.Group();
    const wingMat = new THREE.MeshStandardMaterial({
      color: def.beastColor,
      emissive: def.beastColor,
      emissiveIntensity: 0.9,
      roughness: 0.2
    });
    for (const side of [-1, 1]) {
      const wing = new THREE.Group();
      wing.name = side === 1 ? 'WingL' : 'WingR';
      wing.position.set(-0.26, 0.35, side * 0.24);
      const mainBlade = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.55, 5), wingMat);
      mainBlade.rotation.z = 1.05;
      mainBlade.rotation.x = side * 0.55;
      mainBlade.position.set(-0.45, 0.35, side * 0.45);
      wing.add(mainBlade);
      const subBlade = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.05, 5), wingMat);
      subBlade.rotation.z = 1.45;
      subBlade.rotation.x = side * 0.7;
      subBlade.position.set(-0.35, 0.0, side * 0.38);
      wing.add(subBlade);
      beastWings.add(wing);
    }
    beastWings.visible = false;
    (joints.torso || modelGroup).add(beastWings);

    // 2. Mythological Beast Glowing Crown / Demon-Dragon Horns (attached to Head!)
    const beastHorns = new THREE.Group();
    const hornMat = new THREE.MeshStandardMaterial({
      color: '#fde047',
      emissive: def.beastColor,
      emissiveIntensity: 1.1,
      roughness: 0.15,
      metalness: 0.5
    });
    for (const side of [-1, 1]) {
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.68, 8), hornMat);
      horn.position.set(0.05, 0.45, side * 0.22);
      horn.rotation.x = side * 0.45;
      horn.rotation.z = 0.28;
      beastHorns.add(horn);
    }
    beastHorns.visible = false;
    (joints.head || modelGroup).add(beastHorns);

    // 3. Blazing Beast Flame Aura shell
    const beastAura = new THREE.Mesh(
      new THREE.SphereGeometry(1.35, 14, 12),
      new THREE.MeshBasicMaterial({
        color: def.beastColor,
        transparent: true,
        opacity: 0.24,
        wireframe: true
      })
    );
    beastAura.position.set(0, 0.95, 0);
    beastAura.visible = false;
    root.add(beastAura);

    // 4. Glowing 3D Melee Slash Arc (flashes on every Fast & Heavy hit!)
    const slashMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.95, 0.14, 8, 18, Math.PI * 0.9),
      new THREE.MeshBasicMaterial({
        color: '#fde047',
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide
      })
    );
    slashMesh.position.set(0.75, 0.95, 0);
    slashMesh.rotation.z = -Math.PI * 0.45;
    slashMesh.visible = false;
    modelGroup.add(slashMesh);

    // 5. Wheelchair prop for Modo Pelea de Inválidos
    let wheelchair: THREE.Object3D | null = null;
    if (withWheelchair) {
      const wcGltf = this.cache.get('wheelchair');
      if (wcGltf) {
        wheelchair = wcGltf.scene.clone(true);
        wheelchair.traverse((n) => {
          if ((n as THREE.Mesh).isMesh) {
            (n as THREE.Mesh).castShadow = true;
            (n as THREE.Mesh).receiveShadow = true;
          }
        });
      }
      if (wheelchair) {
        root.add(wheelchair);
        modelGroup.position.set(-0.04, 0.36, 0);
      }
    }

    // 6. Translucent 3D Smash Shield bubble
    const shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.18, 18, 14),
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0ea5e9,
        emissiveIntensity: 0.7,
        transparent: true,
        opacity: 0.34,
        roughness: 0.1,
        depthWrite: false
      })
    );
    shieldMesh.position.set(0, 0.95, 0);
    shieldMesh.visible = false;
    root.add(shieldMesh);

    // 7. Super-Ready glowing ground aura ring
    const auraMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.9, 20),
      new THREE.MeshBasicMaterial({
        color: def.accentColor,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide
      })
    );
    auraMesh.rotation.x = -Math.PI / 2;
    auraMesh.position.y = 0.05;
    auraMesh.visible = false;
    root.add(auraMesh);

    return {
      root,
      modelGroup,
      joints,
      baseY,
      wheelchair,
      shieldMesh,
      auraMesh,
      slashMesh,
      beastWings,
      beastHorns,
      beastAura,
      flashMeshes,
      originalEmissive
    };
  }

  /**
   * 60 FPS Real-Time Smash Bros Limb Kinematics!
   * Directly rotates Joint_Torso, Joint_Head, Joint_ArmL/R, Joint_LegL/R, Joint_Tail
   * so EVERY punch, kick, run stride, jump flip, block, and special skill looks alive!
   */
  public animateLimbs(inst: FighterVisualInstance, f: FighterState, dt: number) {
    const j = inst.joints;
    const t = f.animTime;
    const lerp = Math.min(1, dt * 22);

    const setRot = (obj: THREE.Object3D | undefined, rx: number, ry: number, rz: number) => {
      if (!obj) return;
      obj.rotation.x += (rx - obj.rotation.x) * lerp;
      obj.rotation.y += (ry - obj.rotation.y) * lerp;
      obj.rotation.z += (rz - obj.rotation.z) * lerp;
    };

    const setY = (obj: THREE.Object3D | undefined, offsetY: number) => {
      if (!obj) return;
      const base = inst.baseY.get(obj) ?? 0;
      obj.position.y += (base + offsetY - obj.position.y) * lerp;
    };

    let torsoX = 0, torsoY = 0, torsoZ = 0, rootY = 0;
    let headZ = 0, headY = 0;
    let armLX = 0, armLY = 0, armLZ = 0;
    let armRX = 0, armRY = 0, armRZ = 0;
    let legLZ = 0, legRZ = 0;
    let tailZ = Math.sin(t * 7) * 0.35;
    let tailY = Math.cos(t * 5) * 0.3;

    // Show melee slash arc during active punch/kick!
    inst.slashMesh.visible = false;

    if (f.anim === 'KO') {
      torsoZ = 1.45;
      rootY = -0.35;
      armLZ = 0.8; armRZ = -0.8;
      legLZ = 0.3; legRZ = -0.3;
    } else if (f.anim === 'Hurt') {
      torsoZ = 0.55;
      headZ = 0.45;
      armLZ = 1.1; armRZ = 1.1;
      legLZ = -0.5; legRZ = 0.4;
    } else if (f.anim === 'Block') {
      // Deep defensive Smash guard: arms crossed in front of face!
      rootY = -0.18;
      torsoZ = -0.22;
      headZ = -0.25;
      armLZ = 0.95; armLY = -0.75; armLX = 0.4;
      armRZ = 0.95; armRY = 0.75; armRX = -0.4;
      legLZ = 0.35; legRZ = -0.35;
    } else if (f.anim === 'Dash') {
      torsoZ = -0.65;
      headZ = 0.45;
      armLZ = -1.25; armRZ = -1.25;
      legLZ = -0.9; legRZ = 0.8;
    } else if (f.anim === 'AttackFast') {
      // Snappy fighting jab / kick!
      const prog = Math.min(1, 1 - f.atkTimer / 0.17);
      const snap = Math.sin(prog * Math.PI);
      torsoY = snap * 0.85;
      torsoZ = -snap * 0.25;
      if (f.characterId === 'chichi') {
        // High rooster spur kick!
        legRZ = snap * 1.65;
        torsoZ = snap * 0.35;
        armLZ = -0.7; armRZ = -0.7;
      } else if (f.characterId === 'lola') {
        // Spinning tail whip!
        torsoY = prog * Math.PI * 2;
        tailZ = snap * 1.2;
      } else if (f.characterId === 'melo') {
        // Quick horn thrust!
        torsoZ = -snap * 0.85;
        headZ = -snap * 0.5;
      } else {
        // Big extended punch!
        armRZ = snap * 0.35;
        armRY = snap * 0.65;
        armLZ = -snap * 0.85;
        if (j.armR) j.armR.position.x = 0.04 + snap * 0.45;
      }
      inst.slashMesh.visible = snap > 0.35;
      inst.slashMesh.scale.setScalar(0.85 + snap * 0.35);
      (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set(f.beastTimer > 0 ? '#ef4444' : '#ffffff');
    } else if (f.anim === 'AttackHeavy') {
      // HUGE Smash Bros heavy kick / uppercut / slam!
      const prog = Math.min(1, 1 - f.atkTimer / 0.30);
      const strike = prog < 0.3 ? -prog * 2.5 : Math.sin(((prog - 0.3) / 0.7) * Math.PI);
      torsoZ = -strike * 0.52;
      torsoY = strike * 1.1;
      if (f.characterId === 'chichi' || f.characterId === 'emil' || f.characterId === 'michi') {
        // Dramatic flying Smash kick!
        legRZ = strike * 1.85;
        legLZ = -strike * 0.6;
        armLZ = -strike * 0.9;
        armRZ = strike * 1.1;
      } else if (f.characterId === 'melo') {
        // Ramming bull headbutt!
        torsoZ = -strike * 1.15;
        headZ = -strike * 0.6;
      } else {
        // Massive double-arm Smash uppercut!
        armLZ = strike * 1.65;
        armRZ = strike * 1.65;
        legRZ = strike * 0.7;
      }
      inst.slashMesh.visible = prog > 0.25 && strike > 0.2;
      inst.slashMesh.scale.setScalar(1.25 + strike * 0.55);
      (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set(f.beastTimer > 0 ? '#ef4444' : '#facc15');
    } else if (f.anim === 'Special') {
      // Full-body Smash Bros Special Choreography!
      const prog = Math.min(1, 1 - f.atkTimer / 0.36);
      if (f.characterId === 'chichi' || f.characterId === 'jariko' || f.characterId === 'lola') {
        // 720° Whirlwind Tornado Spin!
        torsoY = prog * Math.PI * 4;
        armLZ = 1.1; armRZ = 1.1;
        armLX = 0.9; armRX = -0.9;
        legLZ = 0.6; legRZ = -0.6;
      } else if (f.characterId === 'melo' || f.characterId === 'michi') {
        // Blazing horizontal bull/lightning lunge!
        torsoZ = -1.15;
        headZ = -0.35;
        armLZ = 1.3; armRZ = 1.3;
        legLZ = -1.1; legRZ = -0.9;
      } else {
        // Heroic Hadouken / Power Throw!
        const thrust = Math.sin(prog * Math.PI);
        torsoZ = -thrust * 0.45;
        armLZ = thrust * 0.6; armLY = -thrust * 0.4;
        armRZ = thrust * 0.6; armRY = thrust * 0.4;
        legLZ = -0.45; legRZ = 0.45;
      }
    } else if (f.anim === 'Jump') {
      // Dynamic airborne jump pose!
      torsoZ = -0.18;
      armLZ = 1.35; armRZ = 1.35;
      legLZ = 0.85; legRZ = -0.45;
    } else if (f.anim === 'Fall') {
      torsoZ = 0.14;
      armLZ = 1.55 + Math.sin(t * 14) * 0.25;
      armRZ = 1.55 - Math.sin(t * 14) * 0.25;
      legLZ = -0.35 + Math.sin(t * 12) * 0.3;
      legRZ = 0.35 - Math.sin(t * 12) * 0.3;
    } else if (f.anim === 'Run') {
      // BIG, unmistakable Smash Bros sprint stride!
      const stride = t * 18;
      const s = Math.sin(stride);
      rootY = Math.abs(s) * 0.22;
      torsoZ = -0.32;
      torsoY = s * 0.28;
      headZ = 0.22;
      legLZ = s * 1.15;
      legRZ = -s * 1.15;
      armLZ = -s * 1.2;
      armRZ = s * 1.2;
      tailZ = -0.3 + Math.cos(stride) * 0.4;
    } else if (f.anim === 'Victory') {
      const hop = Math.abs(Math.sin(t * 10));
      rootY = hop * 0.4;
      armLZ = 1.7; armRZ = 1.7;
      legLZ = hop * 0.4; legRZ = -hop * 0.4;
    } else {
      // Lively Boxer-Bounce Idle (NEVER static!)
      const b = Math.sin(t * 6.5);
      const b2 = Math.abs(Math.sin(t * 6.5));
      rootY = b2 * 0.11;
      torsoZ = -0.08 + b * 0.08;
      torsoY = b * 0.18;
      headZ = 0.06 - b * 0.06;
      armLZ = 0.35 + b * 0.32;
      armRZ = 0.45 - b * 0.32;
      legLZ = 0.15 + b * 0.12;
      legRZ = -0.15 - b * 0.12;
    }

    // Reset armR extension when not fast-attacking
    if (f.anim !== 'AttackFast' && j.armR) {
      j.armR.position.x += (0.04 - j.armR.position.x) * lerp;
    }

    setY(j.root, rootY);
    setRot(j.torso, torsoX, torsoY, torsoZ);
    setRot(j.head, 0, headY, headZ);
    setRot(j.armL, armLX, armLY, armLZ);
    setRot(j.armR, armRX, armRY, armRZ);
    setRot(j.legL, 0, 0, legLZ);
    setRot(j.legR, 0, 0, legRZ);
    setRot(j.tail, 0, tailY, tailZ);

    // Mythological Beast 3D Transformation visuals!
    const isBeast = f.alive && f.beastTimer > 0;
    inst.beastWings.visible = isBeast;
    inst.beastHorns.visible = isBeast;
    inst.beastAura.visible = isBeast;
    if (isBeast) {
      // Flap dragon/phoenix wings!
      const flap = Math.sin(t * 12) * 0.55;
      const wl = inst.beastWings.getObjectByName('WingL');
      const wr = inst.beastWings.getObjectByName('WingR');
      if (wl) wl.rotation.y = flap;
      if (wr) wr.rotation.y = -flap;
      inst.beastAura.rotation.y += dt * 4;
      inst.beastAura.rotation.x += dt * 2.5;
    }
  }

  public setHurtFlash(inst: FighterVisualInstance, flashing: boolean) {
    for (const mesh of inst.flashMeshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat || !mat.emissive) continue;
      if (flashing) {
        mat.emissive.setHex(0xffffff);
        mat.emissiveIntensity = 0.75;
      } else {
        const orig = inst.originalEmissive.get(mat);
        if (orig) mat.emissive.copy(orig);
        else mat.emissive.setHex(0x000000);
        mat.emissiveIntensity = 0.0;
      }
    }
  }
}
