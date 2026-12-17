import * as THREE from 'three';
import { GLTFLoader, GLTF } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { AnimState, CharacterId } from '../shared/types';
import { getCharacter } from '../shared/characters';

export interface FighterVisualInstance {
  root: THREE.Group;
  modelGroup: THREE.Group;
  wheelchair: THREE.Object3D | null;
  shieldMesh: THREE.Mesh;
  auraMesh: THREE.Mesh;
  mixer: THREE.AnimationMixer | null;
  actions: Partial<Record<AnimState, THREE.AnimationAction>>;
  currentAnim: AnimState | null;
  flashMeshes: THREE.Mesh[];
  originalEmissive: Map<THREE.Material, THREE.Color>;
}

/**
 * Loads Blender-exported .glb models with GLTFLoader + SkeletonUtils.clone
 * (following `threejs-gltf-loading` skill best practices).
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
      .loadAsync(`/models/${key}.glb`)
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
    let mixer: THREE.AnimationMixer | null = null;
    const actions: Partial<Record<AnimState, THREE.AnimationAction>> = {};

    const gltf = this.cache.get(charId);
    if (gltf) {
      const cloned = SkeletonUtils.clone(gltf.scene);
      cloned.traverse((node) => {
        if ((node as THREE.Mesh).isMesh) {
          const mesh = node as THREE.Mesh;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          // Clone material so hurt-flash doesn't flash other players with same character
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
      modelGroup.add(cloned);

      if (gltf.animations && gltf.animations.length > 0) {
        mixer = new THREE.AnimationMixer(cloned);
        for (const clip of gltf.animations) {
          const name = clip.name as AnimState;
          const act = mixer.clipAction(clip);
          if (name === 'AttackFast' || name === 'AttackHeavy' || name === 'Special' || name === 'Hurt' || name === 'KO') {
            act.setLoop(THREE.LoopOnce, 1);
            act.clampWhenFinished = name === 'KO';
          }
          actions[name] = act;
        }
      }
    } else {
      // Fallback stylized capsule if GLB wasn't loaded
      const def = getCharacter(charId);
      const mat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.45 });
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.35, 0.8, 6, 12), mat);
      body.position.y = 0.8;
      body.castShadow = true;
      modelGroup.add(body);
      flashMeshes.push(body);
      originalEmissive.set(mat, mat.emissive.clone());
    }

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
      } else {
        // Simple fallback wheelchair
        const g = new THREE.Group();
        const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.7 });
        for (const z of [-0.38, 0.38]) {
          const w = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.06, 8, 16), wheelMat);
          w.position.set(-0.05, 0.35, z);
          g.add(w);
        }
        wheelchair = g;
      }
      root.add(wheelchair);
      // Lift character slightly so they sit in the wheelchair
      modelGroup.position.set(-0.04, 0.36, 0);
      modelGroup.scale.set(0.88, 0.88, 0.88);
    }

    // Translucent 3D Smash Shield bubble!
    const shieldMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.15, 18, 14),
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

    // Super-Ready glowing ground aura ring!
    const def = getCharacter(charId);
    const auraMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.88, 20),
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

    const inst: FighterVisualInstance = {
      root,
      modelGroup,
      wheelchair,
      shieldMesh,
      auraMesh,
      mixer,
      actions,
      currentAnim: null,
      flashMeshes,
      originalEmissive
    };
    this.playAnimation(inst, 'Idle', 0);
    return inst;
  }

  public playAnimation(inst: FighterVisualInstance, anim: AnimState, fadeSeconds = 0.1) {
    if (!inst.mixer) return;
    if (inst.currentAnim === anim && anim !== 'AttackFast' && anim !== 'AttackHeavy' && anim !== 'Hurt') {
      return;
    }
    const next = inst.actions[anim] || inst.actions['Idle'];
    if (!next) return;

    const prev = inst.currentAnim ? inst.actions[inst.currentAnim] : null;
    if (prev && prev !== next) {
      next.reset().play();
      prev.crossFadeTo(next, fadeSeconds, false);
    } else {
      next.reset().play();
    }
    inst.currentAnim = anim;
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
