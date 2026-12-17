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
  normalRoot: THREE.Object3D;
  beastRoot: THREE.Object3D;
  joints: FighterJoints;
  beastJoints: FighterJoints;
  baseY: Map<THREE.Object3D, number>;
  wheelchair: THREE.Object3D | null;
  shieldMesh: THREE.Mesh;
  auraMesh: THREE.Mesh;
  slashMesh: THREE.Mesh;
  weaponPropNormal: THREE.Group;
  weaponPropBeast: THREE.Group;
  flashMeshes: THREE.Mesh[];
  originalEmissive: Map<THREE.Material, THREE.Color>;
}

const CHAR_TO_BEAST_MODEL: Record<CharacterId, string> = {
  emil: 'beast_wolf',
  boby: 'beast_wolf',
  jariko: 'beast_phoenix',
  chichi: 'beast_phoenix',
  melo: 'beast_minotaur',
  rana: 'beast_dragon',
  lola: 'beast_dragon',
  michi: 'beast_dragon'
};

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
      'emil', 'jariko', 'chichi', 'melo', 'boby', 'rana', 'lola', 'michi', 'wheelchair',
      'beast_wolf', 'beast_phoenix', 'beast_minotaur', 'beast_dragon'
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
      .loadAsync(`/models/${key}.glb?v=4`)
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
    const beastJoints: FighterJoints = {};
    const baseY = new Map<THREE.Object3D, number>();
    const def = getCharacter(charId);

    const setupModelHierarchy = (gltf: GLTF | undefined, targetJoints: FighterJoints): THREE.Object3D => {
      if (!gltf) {
        const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45 });
        const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.8, 6, 12), mat);
        body.position.y = 0.8;
        body.castShadow = true;
        flashMeshes.push(body);
        originalEmissive.set(mat, mat.emissive.clone());
        return body;
      }
      const cloned = gltf.scene.clone(true);
      cloned.traverse((node) => {
        if (node.name === 'Joint_Root') targetJoints.root = node;
        else if (node.name === 'Joint_Torso') targetJoints.torso = node;
        else if (node.name === 'Joint_Head') targetJoints.head = node;
        else if (node.name === 'Joint_ArmL') targetJoints.armL = node;
        else if (node.name === 'Joint_ArmR') targetJoints.armR = node;
        else if (node.name === 'Joint_LegL') targetJoints.legL = node;
        else if (node.name === 'Joint_LegR') targetJoints.legR = node;
        else if (node.name === 'Joint_Tail') targetJoints.tail = node;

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
      if (targetJoints.root) baseY.set(targetJoints.root, targetJoints.root.position.y);
      if (targetJoints.torso) baseY.set(targetJoints.torso, targetJoints.torso.position.y);
      return cloned;
    };

    const normalRoot = setupModelHierarchy(this.cache.get(charId), joints);
    modelGroup.add(normalRoot);

    // REAL SEPARATE ARTICULATED MYTHOLOGICAL BEAST 3D BODY (swaps in on evolution!)
    const beastKey = CHAR_TO_BEAST_MODEL[charId] || 'beast_dragon';
    const beastRoot = setupModelHierarchy(this.cache.get(beastKey), beastJoints);
    beastRoot.visible = false;
    modelGroup.add(beastRoot);

    // Keep slashMesh hidden — user prefers clean physical contact without floating rings
    const slashMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    slashMesh.visible = false;
    modelGroup.add(slashMesh);

    // Wheelchair prop for Modo Pelea de Inválidos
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

    // Translucent 3D Smash Shield bubble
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

    // Super-Ready / Beast glowing ground aura ring
    const auraMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.95, 24),
      new THREE.MeshBasicMaterial({
        color: def.accentColor,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide
      })
    );
    auraMesh.rotation.x = -Math.PI / 2;
    auraMesh.position.y = 0.05;
    auraMesh.visible = false;
    root.add(auraMesh);

    // Build unique 3D Dominican weapon prop attached RIGHT IN THE RIGHT HAND (Joint_ArmR)!
    const buildDominicanProp = (): THREE.Group => {
      const g = new THREE.Group();
      // Position at the fist end of Joint_ArmR
      g.position.set(0.45, -0.04, 0.08);
      const m = (hex: number, rough = 0.4, metal = 0.05) =>
        new THREE.MeshStandardMaterial({ color: hex, roughness: rough, metalness: metal });

      switch (charId) {
        case 'emil': {
          // 🩴 La Chancleta de Mamá (blue sole + red strap!)
          const sole = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.78, 0.09), m(0x2563eb));
          sole.position.y = 0.35;
          g.add(sole);
          const strap = new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.035, 8, 12, Math.PI), m(0xdc2626));
          strap.position.set(0, 0.46, 0.04);
          g.add(strap);
          break;
        }
        case 'jariko': {
          // 🧹 La Escoba de Patio (wooden handle + red broom head!)
          const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.45, 8), m(0xb45309));
          pole.position.y = 0.65;
          g.add(pole);
          const brush = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.32, 0.14), m(0xdc2626));
          brush.position.y = 1.38;
          g.add(brush);
          break;
        }
        case 'chichi': {
          // 🍌 Plátano Verde Gigante!
          const platano = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.78, 8, 12), m(0x65a30d));
          platano.position.y = 0.48;
          platano.rotation.z = -0.22;
          g.add(platano);
          const tip = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.16, 8), m(0x365314));
          tip.position.set(0.11, 0.94, 0);
          g.add(tip);
          break;
        }
        case 'melo': {
          // 🪵 El Pilón de Madera Dominicano!
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.16, 0.62, 12), m(0x92400e));
          cup.position.y = 0.48;
          g.add(cup);
          const base = new THREE.Mesh(new THREE.CylinderGeometry(0.20, 0.22, 0.18, 12), m(0x78350f));
          base.position.y = 0.12;
          g.add(base);
          break;
        }
        case 'boby': {
          // 💧 El Botellón de Agua Azul!
          const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.74, 12), m(0x38bdf8, 0.15));
          jug.position.y = 0.48;
          g.add(jug);
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.18, 10), m(0x0284c7, 0.2));
          neck.position.y = 0.92;
          g.add(neck);
          break;
        }
        case 'rana': {
          // ⚾ Bate de Pelota (Béisbol RD)!
          const bat = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.045, 1.32, 10), m(0xd97706));
          bat.position.y = 0.62;
          g.add(bat);
          const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.34, 8), m(0x111111));
          grip.position.y = 0.14;
          g.add(grip);
          break;
        }
        case 'lola': {
          // 🍳 El Caldero de Arroz Metálico!
          const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.32, 0.42, 14), m(0xcbd5e1, 0.25, 0.8));
          pot.position.y = 0.42;
          g.add(pot);
          const lid = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), m(0xe2e8f0, 0.2, 0.85));
          lid.position.y = 0.62;
          g.add(lid);
          break;
        }
        case 'michi': {
          // 🍾 La Botella de Fría Verde!
          const body = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.15, 0.56, 10), m(0x15803d, 0.12));
          body.position.y = 0.36;
          g.add(body);
          const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.12, 0.38, 10), m(0x166534, 0.12));
          neck.position.y = 0.82;
          g.add(neck);
          const label = new THREE.Mesh(new THREE.CylinderGeometry(0.156, 0.156, 0.18, 10), m(0xfacc15));
          label.position.y = 0.38;
          g.add(label);
          break;
        }
      }
      g.visible = false;
      return g;
    };

    const weaponPropNormal = buildDominicanProp();
    (joints.armR || modelGroup).add(weaponPropNormal);
    const weaponPropBeast = buildDominicanProp();
    weaponPropBeast.scale.setScalar(1.3);
    (beastJoints.armR || modelGroup).add(weaponPropBeast);

    return {
      root,
      modelGroup,
      normalRoot,
      beastRoot,
      joints,
      beastJoints,
      baseY,
      wheelchair,
      shieldMesh,
      auraMesh,
      slashMesh,
      weaponPropNormal,
      weaponPropBeast,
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
    // LITERAL MODEL SWAP when evolved into Mythological Beast!
    const isBeast = f.alive && f.beastTimer > 0;
    inst.normalRoot.visible = !isBeast;
    inst.beastRoot.visible = isBeast;

    const j = isBeast ? inst.beastJoints : inst.joints;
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

    // Show unique Dominican weapon prop in hand when charging or swinging R!
    const hasWeaponOut = f.alive && (f.weaponCharge > 0 || f.weaponSwingTimer > 0);
    inst.weaponPropNormal.visible = hasWeaponOut && !isBeast;
    inst.weaponPropBeast.visible = hasWeaponOut && isBeast;

    if (f.anim === 'KO') {
      torsoZ = 1.45;
      rootY = -0.35;
      armLZ = 0.8; armRZ = -0.8;
      legLZ = 0.3; legRZ = -0.3;
    } else if (f.grabTargetId) {
      // HOLDING RIVAL WITH BOTH HANDS (LB Grab Hold!)
      const strain = Math.sin(t * 22) * 0.05;
      rootY = -0.14;
      torsoZ = 0.16 + strain;
      headZ = -0.12;
      armLZ = 0.45 + strain; armLY = -0.35;
      armRZ = 0.45 - strain; armRY = 0.35;
      if (j.armL) j.armL.position.x = 0.32;
      if (j.armR) j.armR.position.x = 0.32;
      legLZ = 0.42; legRZ = -0.42;
    } else if (f.grabbedById) {
      // BEING HELD BY RIVAL — Flailing arms & kicking legs wildly!
      const flail = Math.sin(t * 30);
      torsoZ = flail * 0.22;
      headZ = -flail * 0.28;
      armLZ = 1.3 + flail * 0.65;
      armRZ = 1.3 - flail * 0.65;
      legLZ = flail * 0.85;
      legRZ = -flail * 0.85;
    } else if (f.weaponSwingTimer > 0) {
      // VIOLENT OVERHEAD GROUND-SLAM! Smashes the Dominican weapon straight down onto the floor!
      const prog = Math.min(1, Math.max(0, 1 - f.weaponSwingTimer / 0.38));
      if (prog < 0.42) {
        // Fast downward overhead slam onto the ground
        const p = prog / 0.42;
        const ease = p * p;
        rootY = -0.14 - 0.18 * ease;
        torsoZ = 0.25 - 1.20 * ease;  // Bends forward sharply toward the floor
        torsoY = 0.15 * ease;
        headZ = -0.35 * ease;
        armRZ = 2.45 - 3.60 * ease;   // From high overhead (+2.45) straight down to floor (-1.15)!
        armLZ = 0.5 - 1.4 * ease;
        legLZ = -0.45 * ease;
        legRZ = 0.65 * ease;
      } else if (prog < 0.78) {
        // Planted into the ground with impact tremor!
        const shake = Math.sin(t * 70) * 0.06;
        rootY = -0.32;
        torsoZ = -0.95 + shake;
        torsoY = 0.15;
        headZ = -0.35;
        armRZ = -1.15 + shake;
        armLZ = -0.9;
        legLZ = -0.45;
        legRZ = 0.65;
      } else {
        // Recovery back up from the floor
        const p = (prog - 0.78) / 0.22;
        rootY = -0.32 * (1 - p);
        torsoZ = -0.95 * (1 - p);
        headZ = -0.35 * (1 - p);
        armRZ = -1.15 * (1 - p);
        armLZ = -0.9 * (1 - p);
        legLZ = -0.45 * (1 - p);
        legRZ = 0.65 * (1 - p);
      }
    } else if (f.weaponCharge > 0) {
      // CHARGING OVERHEAD GROUND-SLAM! Lift Dominican weapon HIGH above head & tremble!
      const pct = Math.min(1, f.weaponCharge / 1.1);
      const shake = Math.sin(t * 48) * 0.07 * pct;
      rootY = -0.14 * pct;
      torsoZ = 0.25 * pct + shake;
      torsoY = 0;
      headZ = 0.22 * pct;
      armRZ = 2.45 * Math.min(1, 0.35 + pct * 0.65) + shake;
      armRY = 0;
      armLZ = 0.65 * pct;
      legLZ = 0.35 * pct;
      legRZ = -0.35 * pct;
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
    } else if (f.anim === 'UpB') {
      // B + PALANCA ARRIBA: Real 2-phase coil & skyward homing-attack launch animation!
      const prog = Math.min(1, Math.max(0, 1 - f.atkTimer / 0.44));
      if (prog < 0.34) {
        const p = prog / 0.34;
        rootY = -0.22 * p;
        torsoZ = 0.38 * p;
        torsoY = -0.75 * p;
        headZ = 0.35 * p;
        armLZ = 1.9 * p;
        armRZ = 2.15 * p;
        legLZ = 0.45 * p;
        legRZ = -0.45 * p;
      } else {
        const p = (prog - 0.34) / 0.66;
        const burst = Math.sin(p * Math.PI);
        rootY = 0.26 * burst;
        torsoZ = -0.35 * burst;
        torsoY = 0.95 * burst;
        headZ = -0.22 * burst;
        armRZ = 2.15 - p * 0.65;
        armRY = 0.55 * burst;
        armLZ = -0.95 * burst;
        legRZ = 0.95 * burst;
        legLZ = -0.55 * burst;
      }
    } else if (f.anim === 'DownB') {
      // B + PALANCA ABAJO: Real low martial-arts baseball-slide kick animation!
      const prog = Math.min(1, Math.max(0, 1 - f.atkTimer / 0.38));
      const slide = prog < 0.15 ? prog / 0.15 : prog > 0.8 ? (1 - prog) / 0.2 : 1.0;
      rootY = -0.46 * slide;
      torsoZ = 1.12 * slide;   // Lean way back into low slide
      torsoY = -0.52 * slide;  // Hip twist into sweep kick
      headZ = -0.68 * slide;   // Chin tucked watching target
      legRZ = 1.72 * slide;    // Front leg extended straight forward kicking low!
      legLZ = -0.95 * slide;   // Back leg tucked underneath
      armLZ = -1.25 * slide;   // Back arm bracing near floor
      armRZ = 0.95 * slide;    // Front arm raised for balance
      tailZ = 0.75 * slide;
    } else if (f.anim === 'Special') {
      // 8 COMPLETELY DISTINCT, UNMISTAKABLE SPECIAL SKILL BODY ANIMATIONS!
      const prog = Math.min(1, Math.max(0, 1 - f.atkTimer / 0.52));
      const def = getCharacter(f.characterId);

      switch (f.characterId) {
        case 'emil': {
          // 1. EMIL: Overhead Baseball Pitcher Windup + High Leg Kick Lob!
          if (prog < 0.35) {
            const p = prog / 0.35;
            rootY = -0.22 * p;
            torsoZ = 0.45 * p;
            torsoY = -1.1 * p;
            armLZ = 2.0 * p;
            armRZ = 2.2 * p;
            legLZ = 1.25 * p;
          } else {
            const p = (prog - 0.35) / 0.65;
            const whip = Math.sin(p * Math.PI);
            rootY = 0.14 * whip;
            torsoZ = -0.55 * whip;
            torsoY = 1.3 * whip;
            armRZ = 2.2 - p * 2.8;
            armLZ = -0.9 * whip;
            legLZ = 1.25 * (1 - p);
            legRZ = -0.8 * whip;
            inst.slashMesh.visible = p < 0.55;
            inst.slashMesh.scale.setScalar(1.3);
            (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set('#4ade80');
          }
          break;
        }
        case 'jariko': {
          // 2. JARIKO: Soaring Mid-Air Hover + Rapid 4-Beat Wing-Flap Barrage!
          const lift = Math.sin(prog * Math.PI);
          const flap = Math.sin(prog * Math.PI * 8);
          rootY = 0.55 * lift;
          torsoZ = 0.35 * lift;
          headZ = -0.25;
          armLX = 1.45; armRX = -1.45;
          armLZ = 0.8 + flap * 1.1;
          armRZ = 0.8 + flap * 1.1;
          legLZ = -0.75; legRZ = -0.95;
          tailZ = -0.6 + flap * 0.5;
          break;
        }
        case 'chichi': {
          // 3. CHICHI: 720° Diagonal Helicopter Spur-Kick Tornado!
          rootY = 0.42 * Math.sin(prog * Math.PI);
          torsoZ = 0.72;
          torsoY = prog * Math.PI * 4;
          armLX = 1.2; armRX = -1.2;
          armLZ = 0.6; armRZ = 0.6;
          legLZ = 1.45; legRZ = -1.45;
          inst.slashMesh.visible = true;
          inst.slashMesh.scale.setScalar(1.55);
          (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set('#ef4444');
          break;
        }
        case 'melo': {
          // 4. MELO: Stampeding Bull-Charge Head-Down Locomotive Ram!
          const gallop = Math.sin(prog * Math.PI * 10);
          rootY = Math.abs(gallop) * 0.14;
          torsoZ = -1.22;
          headZ = -0.58;
          armLZ = -1.35; armRZ = -1.35;
          legLZ = gallop * 1.4;
          legRZ = -gallop * 1.4;
          inst.slashMesh.visible = true;
          inst.slashMesh.scale.setScalar(1.45);
          (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set('#facc15');
          break;
        }
        case 'boby': {
          // 5. BOBY: Full 360° Side-Arm Discus Boomerang Throw!
          torsoY = -1.8 + prog * (Math.PI * 2 + 1.8);
          torsoZ = -0.28;
          armRX = -1.4;
          armRZ = 0.35;
          armLZ = -0.75;
          legLZ = 0.55; legRZ = -0.65;
          tailY = Math.sin(prog * Math.PI * 6) * 0.8;
          inst.slashMesh.visible = prog > 0.2 && prog < 0.75;
          inst.slashMesh.scale.setScalar(1.4);
          (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set('#38bdf8');
          break;
        }
        case 'rana': {
          // 6. RANA: Deep Frog-Squat Anticipation -> Violent Head/Neck Tongue Snap!
          if (prog < 0.32) {
            const p = prog / 0.32;
            rootY = -0.34 * p;
            torsoZ = 0.35 * p;
            headZ = 0.85 * p;
            legLZ = 1.05 * p; legRZ = -1.05 * p;
            armLZ = -0.8 * p; armRZ = -0.8 * p;
          } else {
            const p = (prog - 0.32) / 0.68;
            const snap = Math.sin(p * Math.PI);
            rootY = -0.22 + snap * 0.25;
            torsoZ = -0.65 * snap;
            headZ = -0.85 * snap;
            armLZ = 1.1 * snap; armRZ = 1.1 * snap;
            legLZ = 0.8; legRZ = -0.8;
          }
          break;
        }
        case 'lola': {
          // 7. LOLA: High Somersault Leap -> Overhead Tail Ground-Pound Slam!
          const arc = Math.sin(prog * Math.PI);
          rootY = arc * 0.82;
          torsoZ = -prog * Math.PI * 2;
          tailZ = prog < 0.5 ? 1.6 : -1.5;
          armLZ = 1.4; armRZ = 1.4;
          legLZ = 0.9; legRZ = 0.9;
          inst.slashMesh.visible = prog > 0.45 && prog < 0.9;
          inst.slashMesh.scale.setScalar(1.6);
          (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set('#10b981');
          break;
        }
        case 'michi': {
          // 8. MICHI: Anime Iaijutsu Stealth Crouch -> Instant Double-Claw X-Cross Slash!
          if (prog < 0.32) {
            const p = prog / 0.32;
            rootY = -0.36 * p;
            torsoZ = -0.82 * p;
            armLZ = -1.1 * p; armLY = 0.8 * p;
            armRZ = -1.1 * p; armRY = -0.8 * p;
            legLZ = 0.8 * p; legRZ = -0.8 * p;
          } else {
            const p = (prog - 0.32) / 0.68;
            const slash = Math.sin(p * Math.PI);
            rootY = 0.22 * slash;
            torsoZ = -0.45 * slash;
            torsoY = (p - 0.5) * 2.2;
            armLZ = 1.85 - p * 2.9; armLX = 0.9;
            armRZ = -1.2 + p * 3.0; armRX = -0.9;
            legLZ = -0.9 * slash; legRZ = 0.9 * slash;
            inst.slashMesh.visible = p < 0.7;
            inst.slashMesh.scale.setScalar(1.65);
            (inst.slashMesh.material as THREE.MeshBasicMaterial).color.set(def.accentColor);
          }
          break;
        }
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
