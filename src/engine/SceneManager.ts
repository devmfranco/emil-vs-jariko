import * as THREE from 'three';
import { FighterState, GameModeDef, HazardState, ProjectileState } from '../shared/types';
import { StageDef, getStage } from '../shared/stages';
import { FighterVisualInstance, ModelManager } from './ModelManager';

interface Particle3D {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  gravity: number;
}

interface Shockwave3D {
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  maxScale: number;
  spin: number;
}

export class SceneManager {
  public renderer: THREE.WebGLRenderer;
  public scene: THREE.Scene;
  public camera: THREE.PerspectiveCamera;

  private arenaGroup = new THREE.Group();
  private fighterVisuals = new Map<string, FighterVisualInstance>();
  private projMeshes = new Map<string, THREE.Object3D>();
  private hazardMeshes = new Map<string, THREE.Object3D>();
  private particles: Particle3D[] = [];
  private shockwaves: Shockwave3D[] = [];
  private palms: THREE.Object3D[] = [];
  private lavaMesh: THREE.Mesh | null = null;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private rimLight: THREE.DirectionalLight;

  // Game-feel trauma shake (decays in real time)
  private trauma = 0;
  private shakeTime = 0;
  public shakeStrength = 1.0; // Accessibility toggle 0..1
  private camPos = new THREE.Vector3(0, 5.2, 16);
  private camLook = new THREE.Vector3(0, 2.2, 0);

  private particleGeo = new THREE.BoxGeometry(0.18, 0.18, 0.18);
  private time = 0;

  constructor(private canvas: HTMLCanvasElement, private models: ModelManager) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x38bdf8);

    this.camera = new THREE.PerspectiveCamera(44, 16 / 9, 0.2, 140);
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);

    this.hemiLight = new THREE.HemisphereLight(0xfffbeb, 0x334155, 1.0);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff7ed, 2.0);
    this.sunLight.position.set(10, 18, 12);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.left = -20;
    this.sunLight.shadow.camera.right = 20;
    this.sunLight.shadow.camera.top = 15;
    this.sunLight.shadow.camera.bottom = -10;
    this.sunLight.shadow.bias = -0.0005;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    this.rimLight.position.set(-12, 8, -10);
    this.scene.add(this.rimLight);

    this.scene.add(this.arenaGroup);
    this.resize();
  }

  public resize() {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  public addTrauma(amount: number) {
    this.trauma = Math.min(1, this.trauma + Math.max(0, amount));
  }

  public buildArena(mode: GameModeDef, stage: StageDef = getStage('patio')) {
    while (this.arenaGroup.children.length > 0) {
      this.arenaGroup.remove(this.arenaGroup.children[0]);
    }
    this.palms = [];
    this.lavaMesh = null;

    const effectiveStage = mode.hasLava ? getStage('volcan') : stage;

    if (effectiveStage.id === 'volcan') {
      this.buildInfernoArena(effectiveStage);
    } else if (effectiveStage.id === 'playa') {
      this.buildBeachArena(effectiveStage, mode.hasWheelchairs);
    } else if (effectiveStage.id === 'ring') {
      this.buildBoxingRingArena(effectiveStage);
    } else if (effectiveStage.id === 'azotea') {
      this.buildRooftopArena(effectiveStage);
    } else {
      this.buildDominicanPatioArena(effectiveStage, mode.hasWheelchairs);
    }

    // Build Smash-style floating pass-through platforms for EVERY stage!
    this.buildStagePlatforms(effectiveStage);
  }

  private buildStagePlatforms(stage: StageDef) {
    const platColor =
      stage.id === 'volcan' ? 0x451a03 :
      stage.id === 'playa' ? 0xb45309 :
      stage.id === 'ring' ? 0x1d4ed8 :
      stage.id === 'azotea' ? 0x4c1d95 : 0x78350f;
    const trimColor =
      stage.id === 'volcan' ? 0xf97316 :
      stage.id === 'playa' ? 0xfde047 :
      stage.id === 'ring' ? 0xef4444 :
      stage.id === 'azotea' ? 0x38bdf8 : 0xfacc15;

    const mainMat = new THREE.MeshStandardMaterial({ color: platColor, roughness: 0.65 });
    const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, emissive: trimColor, emissiveIntensity: 0.25, roughness: 0.4 });

    for (const p of stage.platforms) {
      const plank = new THREE.Mesh(new THREE.BoxGeometry(p.w, 0.28, 2.4), mainMat);
      plank.position.set(p.x, p.y - 0.14, 0);
      plank.receiveShadow = true;
      plank.castShadow = true;
      this.arenaGroup.add(plank);

      const trim = new THREE.Mesh(new THREE.BoxGeometry(p.w + 0.08, 0.08, 2.5), trimMat);
      trim.position.set(p.x, p.y - 0.02, 0);
      this.arenaGroup.add(trim);
    }
  }

  private buildDominicanPatioArena(stage: StageDef, isInvalidos: boolean) {
    this.scene.background = new THREE.Color(isInvalidos ? 0x60a5fa : 0x38bdf8);
    this.scene.fog = new THREE.Fog(isInvalidos ? 0x93c5fd : 0x7dd3fc, 28, 75);
    this.hemiLight.color.setHex(0xfffbeb);
    this.hemiLight.groundColor.setHex(0x475569);
    this.hemiLight.intensity = 1.05;
    this.sunLight.color.setHex(0xfff7ed);
    this.sunLight.intensity = 2.0;
    this.rimLight.color.setHex(0x38bdf8);

    const sun = new THREE.Mesh(new THREE.SphereGeometry(2.4, 16, 16), new THREE.MeshBasicMaterial({ color: 0xfde047 }));
    sun.position.set(16, 15, -24);
    this.arenaGroup.add(sun);

    const floorW = stage.floorHalfW * 2;
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(floorW, 2, 8.5),
      new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.85 })
    );
    floor.position.set(0, -1, 0);
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    const curb = new THREE.Mesh(
      new THREE.BoxGeometry(floorW, 0.25, 2.0),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.7 })
    );
    curb.position.set(0, 0.02, -3.2);
    curb.receiveShadow = true;
    this.arenaGroup.add(curb);

    const dashMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 });
    for (let x = -stage.floorHalfW + 1.5; x <= stage.floorHalfW - 1.5; x += 3.2) {
      const dash = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.04, 0.28), dashMat);
      dash.position.set(x, 0.02, 1.4);
      dash.receiveShadow = true;
      this.arenaGroup.add(dash);
    }

    const houses = [
      { x: -13, w: 5.2, h: 5.5, color: 0xfb7185 },
      { x: -7.2, w: 4.8, h: 4.6, color: 0xfde047 },
      { x: 7.4, w: 5.0, h: 5.0, color: 0x34d399 },
      { x: 13.2, w: 5.2, h: 5.8, color: 0x60a5fa }
    ];
    const zincMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.45 });
    const winMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.2 });

    houses.forEach((h) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(h.w, h.h, 4), new THREE.MeshStandardMaterial({ color: h.color, roughness: 0.65 }));
      wall.position.set(h.x, h.h / 2, -7.8);
      this.arenaGroup.add(wall);
      const roof = new THREE.Mesh(new THREE.BoxGeometry(h.w + 0.5, 0.35, 4.5), zincMat);
      roof.position.set(h.x, h.h + 0.15, -7.8);
      roof.rotation.x = 0.08;
      this.arenaGroup.add(roof);
      const win = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.3, 0.1), winMat);
      win.position.set(h.x, h.h * 0.55, -5.75);
      this.arenaGroup.add(win);
    });

    this.addPalmTrees([-2.6, 2.6], -6.8);

    if (isInvalidos) {
      const coneMat = new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.4 });
      [-10.5, -5.5, 5.5, 10.5].forEach((cx) => {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.85, 10), coneMat);
        cone.position.set(cx, 0.42, -2.5);
        cone.castShadow = true;
        this.arenaGroup.add(cone);
      });
    }
  }

  private addPalmTrees(xs: number[], zPos: number) {
    xs.forEach((px, idx) => {
      const palm = new THREE.Group();
      palm.position.set(px, 0, zPos);
      const trunk = new THREE.Mesh(
        new THREE.CylinderGeometry(0.22, 0.34, 6.8, 8),
        new THREE.MeshStandardMaterial({ color: 0x92400e, roughness: 0.9 })
      );
      trunk.position.y = 3.4;
      trunk.rotation.z = idx % 2 === 0 ? 0.12 : -0.12;
      palm.add(trunk);

      const crown = new THREE.Group();
      crown.position.set(idx % 2 === 0 ? -0.4 : 0.4, 6.7, 0);
      const leafMat = new THREE.MeshStandardMaterial({ color: 0x16a34a, roughness: 0.6 });
      for (let i = 0; i < 6; i++) {
        const ang = (i / 6) * Math.PI * 2;
        const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.45, 2.8, 5), leafMat);
        leaf.rotation.z = Math.PI / 2.4;
        leaf.rotation.y = ang;
        leaf.position.set(Math.cos(ang) * 1.1, -0.1, Math.sin(ang) * 1.1);
        crown.add(leaf);
      }
      palm.add(crown);
      this.arenaGroup.add(palm);
      this.palms.push(crown);
    });
  }

  private buildBeachArena(stage: StageDef, isInvalidos: boolean) {
    this.scene.background = new THREE.Color(0x0ea5e9);
    this.scene.fog = new THREE.Fog(0x7dd3fc, 32, 85);
    this.hemiLight.color.setHex(0xffffff);
    this.hemiLight.groundColor.setHex(0xfde68a);
    this.hemiLight.intensity = 1.15;
    this.sunLight.color.setHex(0xfffbeb);
    this.sunLight.intensity = 2.1;
    this.rimLight.color.setHex(0x22d3ee);

    // Turquoise Caribbean ocean below & behind
    const ocean = new THREE.Mesh(
      new THREE.PlaneGeometry(90, 45),
      new THREE.MeshStandardMaterial({ color: 0x06b6d4, roughness: 0.25, metalness: 0.15 })
    );
    ocean.rotation.x = -Math.PI / 2;
    ocean.position.set(0, -1.2, -10);
    this.arenaGroup.add(ocean);

    // Sandy beach island platform
    const sand = new THREE.Mesh(
      new THREE.BoxGeometry(stage.floorHalfW * 2, 2.0, 8.2),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.9 })
    );
    sand.position.set(0, -1.0, 0);
    sand.receiveShadow = true;
    this.arenaGroup.add(sand);

    // Beach umbrellas in background
    const umbColors = [0xef4444, 0xfacc15, 0x3b82f6];
    [-9.5, 0, 9.5].forEach((ux, i) => {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.6, 8), new THREE.MeshStandardMaterial({ color: 0xf8fafc }));
      pole.position.set(ux, 1.8, -5.2);
      this.arenaGroup.add(pole);
      const top = new THREE.Mesh(new THREE.ConeGeometry(2.1, 1.0, 8), new THREE.MeshStandardMaterial({ color: umbColors[i], roughness: 0.6 }));
      top.position.set(ux, 3.7, -5.2);
      this.arenaGroup.add(top);
    });

    this.addPalmTrees([-12.5, -5.0, 5.0, 12.5], -7.2);
    if (isInvalidos) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.85, 8), new THREE.MeshStandardMaterial({ color: 0xf97316 }));
      cone.position.set(0, 0.42, -2.8);
      this.arenaGroup.add(cone);
    }
  }

  private buildInfernoArena(stage: StageDef) {
    this.scene.background = new THREE.Color(0x2a0808);
    this.scene.fog = new THREE.Fog(0x450a0a, 18, 56);
    this.hemiLight.color.setHex(0xfb923c);
    this.hemiLight.groundColor.setHex(0x7f1d1d);
    this.hemiLight.intensity = 1.1;
    this.sunLight.color.setHex(0xf97316);
    this.sunLight.intensity = 2.2;
    this.rimLight.color.setHex(0xef4444);

    const lava = new THREE.Mesh(
      new THREE.PlaneGeometry(75, 40),
      new THREE.MeshStandardMaterial({ color: 0xf97316, emissive: 0xdc2626, emissiveIntensity: 1.4, roughness: 0.3 })
    );
    lava.rotation.x = -Math.PI / 2;
    lava.position.set(0, -1.1, 0);
    this.arenaGroup.add(lava);
    this.lavaMesh = lava;

    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(stage.floorHalfW * 2, 1.8, 7.6),
      new THREE.MeshStandardMaterial({ color: 0x1c1917, roughness: 0.85 })
    );
    floor.position.set(0, -0.9, 0);
    floor.receiveShadow = true;
    this.arenaGroup.add(floor);

    const glowMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xf97316, emissiveIntensity: 1.6 });
    for (let x = -9; x <= 9; x += 6) {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.05, 7.4), glowMat);
      crack.position.set(x, 0.02, 0);
      this.arenaGroup.add(crack);
    }

    const rockMat = new THREE.MeshStandardMaterial({ color: 0x292524, roughness: 0.9 });
    [-14, -7, 0, 7, 14].forEach((rx, i) => {
      const h = 6 + (i % 3) * 3;
      const pillar = new THREE.Mesh(new THREE.ConeGeometry(2.2, h, 6), rockMat);
      pillar.position.set(rx, h / 2 - 1, -10 - (i % 2) * 3);
      this.arenaGroup.add(pillar);
    });
  }

  private buildBoxingRingArena(stage: StageDef) {
    this.scene.background = new THREE.Color(0x0f172a);
    this.scene.fog = new THREE.Fog(0x1e293b, 26, 72);
    this.hemiLight.color.setHex(0xe0f2fe);
    this.hemiLight.groundColor.setHex(0x1e293b);
    this.hemiLight.intensity = 1.05;
    this.sunLight.color.setHex(0xffffff);
    this.sunLight.intensity = 2.3;
    this.rimLight.color.setHex(0xef4444);

    // Canvas ring floor
    const mat = new THREE.Mesh(
      new THREE.BoxGeometry(stage.floorHalfW * 2, 2.0, 8.0),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.7 })
    );
    mat.position.set(0, -1.0, 0);
    mat.receiveShadow = true;
    this.arenaGroup.add(mat);

    // Blue & Red corner posts + ropes in background
    const postGeo = new THREE.CylinderGeometry(0.24, 0.24, 3.6, 10);
    [[-stage.floorHalfW + 0.4, 0xef4444], [stage.floorHalfW - 0.4, 0x3b82f6]].forEach(([px, col]) => {
      const post = new THREE.Mesh(postGeo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 }));
      post.position.set(px, 1.8, -3.5);
      this.arenaGroup.add(post);
    });
    const ropeColors = [0xef4444, 0xffffff, 0x3b82f6];
    ropeColors.forEach((col, i) => {
      const rope = new THREE.Mesh(
        new THREE.BoxGeometry(stage.floorHalfW * 2 - 0.8, 0.1, 0.1),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.5 })
      );
      rope.position.set(0, 1.0 + i * 0.9, -3.5);
      this.arenaGroup.add(rope);
    });

    // Stadium overhead spotlight beams + Live Jumbotron Screen (inspired by Pokémon Stadium 2!)
    const jumboFrame = new THREE.Mesh(
      new THREE.BoxGeometry(11.5, 5.8, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.5 })
    );
    jumboFrame.position.set(0, 6.2, -10.5);
    this.arenaGroup.add(jumboFrame);
    const jumboScreen = new THREE.Mesh(
      new THREE.PlaneGeometry(10.6, 4.9),
      new THREE.MeshBasicMaterial({ color: 0x0b4da2 })
    );
    jumboScreen.position.set(0, 6.2, -10.2);
    this.arenaGroup.add(jumboScreen);

    [-6, 0, 6].forEach((lx) => {
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.4, 0.8),
        new THREE.MeshBasicMaterial({ color: 0xfef08a })
      );
      lamp.position.set(lx, 11.5, -2);
      this.arenaGroup.add(lamp);
    });
  }

  private buildRooftopArena(stage: StageDef) {
    this.scene.background = new THREE.Color(0x090d24);
    this.scene.fog = new THREE.Fog(0x1e1b4b, 26, 78);
    this.hemiLight.color.setHex(0xc4b5fd);
    this.hemiLight.groundColor.setHex(0x1e1b4b);
    this.hemiLight.intensity = 1.0;
    this.sunLight.color.setHex(0xe0e7ff);
    this.sunLight.intensity = 1.9;
    this.rimLight.color.setHex(0xa855f7);

    // Big glowing moon
    const moon = new THREE.Mesh(new THREE.SphereGeometry(2.8, 18, 18), new THREE.MeshBasicMaterial({ color: 0xfef9c3 }));
    moon.position.set(-14, 13, -28);
    this.arenaGroup.add(moon);

    // Main floating rooftop platform
    const plat = new THREE.Mesh(
      new THREE.BoxGeometry(stage.floorHalfW * 2, 1.8, 7.6),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6 })
    );
    plat.position.set(0, -0.9, 0);
    plat.receiveShadow = true;
    this.arenaGroup.add(plat);

    // Neon edge strips
    const edgeMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x38bdf8, emissiveIntensity: 0.9 });
    for (const sx of [-stage.floorHalfW + 0.3, stage.floorHalfW - 0.3]) {
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 7.6), edgeMat);
      strip.position.set(sx, 0.02, 0);
      this.arenaGroup.add(strip);
    }

    // Distant night skyline buildings
    const bMat = new THREE.MeshStandardMaterial({ color: 0x1e1b4b, roughness: 0.8 });
    const winMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    for (let i = -4; i <= 4; i++) {
      const h = 8 + ((Math.abs(i) * 5 + 3) % 9);
      const b = new THREE.Mesh(new THREE.BoxGeometry(4.2, h, 3), bMat);
      b.position.set(i * 5.2, h / 2 - 9, -18 - (Math.abs(i) % 2) * 4);
      this.arenaGroup.add(b);
      const w = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.1), winMat);
      w.position.set(i * 5.2, h - 11, -16.4 - (Math.abs(i) % 2) * 4);
      this.arenaGroup.add(w);
    }
  }

  public syncFighters(fighters: FighterState[], mode: GameModeDef, dt: number) {
    const activeIds = new Set(fighters.map((f) => f.id));

    // Remove visuals for fighters no longer present
    for (const [id, vis] of this.fighterVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(vis.root);
        this.fighterVisuals.delete(id);
      }
    }

    for (const f of fighters) {
      let vis = this.fighterVisuals.get(f.id);
      if (!vis) {
        vis = this.models.createFighterInstance(f.characterId, mode.hasWheelchairs);
        this.scene.add(vis.root);
        this.fighterVisuals.set(f.id, vis);
      }

      vis.root.position.set(f.x, f.y, f.z);

      // Smooth facing rotation (model built facing +X -> Y=0 is right, Y=PI is left)
      const targetRotY = f.facing === 1 ? 0 : Math.PI;
      vis.root.rotation.y += (targetRotY - vis.root.rotation.y) * Math.min(1, dt * 18);

      // Organic secondary motion: forward lean + double-jump 360° flip!
      const moveLean = f.grounded
        ? -Math.max(-0.22, Math.min(0.22, (f.vx * f.facing) * 0.022))
        : Math.max(-0.28, Math.min(0.28, f.vy * 0.018));
      vis.modelGroup.rotation.z = moveLean + f.flipAngle;

      // Ragdoll spin for Modo Inválidos or heavy knockback
      vis.root.rotation.z = f.ragdollSpin;

      // 3D Smash Shield bubble visibility & scale!
      vis.shieldMesh.visible = f.alive && f.blocking && f.shieldHp > 4;
      if (vis.shieldMesh.visible) {
        const shScale = 0.55 + (f.shieldHp / 100) * 0.55 + Math.sin(this.time * 18) * 0.03;
        vis.shieldMesh.scale.setScalar(shScale);
        const smat = vis.shieldMesh.material as THREE.MeshStandardMaterial;
        smat.color.setHex(f.blockHoldTime <= 0.18 ? 0xfacc15 : (f.shieldHp < 30 ? 0xef4444 : 0x38bdf8));
      }

      // Super-ready aura ring at feet!
      vis.auraMesh.visible = f.alive && (f.sp >= 100 || f.beastTimer > 0);
      if (vis.auraMesh.visible) {
        vis.auraMesh.rotation.z += dt * (f.beastTimer > 0 ? 8 : 4.5);
        const pulse = (f.beastTimer > 0 ? 1.45 : 1.0) + Math.sin(this.time * 10) * 0.16;
        vis.auraMesh.scale.setScalar(pulse);
      }

      // Squash & stretch (Beast GLB is already sculpted 1.32x larger!)
      const baseScale = mode.hasWheelchairs ? 0.88 : 1.0;
      const sy = f.squashY;
      const sxz = 1 / Math.sqrt(Math.max(0.5, sy));
      vis.modelGroup.scale.set(baseScale * sxz, baseScale * sy, baseScale * sxz);

      // Blazing Beast particle trail!
      if (f.alive && f.beastTimer > 0 && Math.random() < 0.45) {
        this.spawnParticles(f.x + (Math.random() - 0.5) * 0.9, f.y + 1.0, f.z, '#facc15', 1, 3.8);
      }

      // Smash Ultimate white billowing launch smoke trail when knocked flying!
      const speedMag = Math.hypot(f.vx, f.vy);
      if (f.alive && f.hurtTimer > 0 && speedMag > 8.5 && Math.random() < 0.78) {
        this.spawnSmokePuff(f.x, f.y + 0.85, f.z - 0.1, 0.36 + Math.min(0.28, speedMag * 0.014));
      }
      // Crisp dash & Down+B slide-kick dust puffs on ground!
      if (f.alive && (f.dashTimer > 0 || f.anim === 'DownB') && Math.random() < 0.72) {
        this.spawnSmokePuff(f.x - f.facing * 0.4, f.y + 0.2, f.z, 0.30);
      }
      // Ground-slam dust & debris eruption when Dominican weapon smashes the floor!
      if (f.alive && f.weaponSwingTimer > 0.14 && f.weaponSwingTimer < 0.23) {
        const gx = f.x + f.facing * 1.45;
        this.spawnSmokePuff(gx, f.y + 0.15, f.z, 0.48);
        this.spawnParticles(gx, f.y + 0.2, f.z, '#facc15', 5, 7.5);
        this.addTrauma(0.28);
      }

      // Spin wheelchair wheels when moving!
      if (vis.wheelchair) {
        vis.wheelchair.traverse((node) => {
          if (node.name.startsWith('BigWheel') || node.name.startsWith('Rim') || node.name.startsWith('FrontWheel')) {
            node.rotation.y -= f.vx * f.facing * dt * 2.2;
          }
        });
      }

      // 60 FPS real-time articulated limb kinematics!
      this.models.animateLimbs(vis, f, dt);

      // Hurt flash
      const flashing = f.hurtTimer > 0 && Math.floor(f.hurtTimer * 24) % 2 === 0;
      this.models.setHurtFlash(vis, flashing);
    }
  }

  /** Smash Ultimate Red-Lightning Kill-Spark on devastating high-% hits (sparks only, no rings) */
  public spawnKillSpark(x: number, y: number, z: number) {
    this.spawnParticles(x, y, z, '#ef4444', 34, 16);
    this.spawnParticles(x, y, z, '#facc15', 20, 14);
    this.spawnParticles(x, y, z, '#111111', 14, 12);
  }

  /** Smash Bros Giant Blast-Zone K.O. Pillar Explosion from stage edge! */
  public spawnBlastZoneBeam(x: number, y: number, colorHex: string) {
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(2.6, 14, 12),
      new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.92 })
    );
    beam.position.set(x, y, 0);
    // Point beam inward toward center of arena!
    const angle = Math.atan2(-y + 2, -x);
    beam.rotation.z = angle - Math.PI / 2;
    this.scene.add(beam);
    this.shockwaves.push({
      mesh: beam,
      life: 0.55,
      maxLife: 0.55,
      maxScale: 2.2,
      spin: 0
    });
    this.spawnShockwave(x, y, 0, '#ffffff', 6.0, 0);
    this.spawnParticles(x, y, 0, colorHex, 36, 18);
  }

  /** Billowing white cartoon smoke puff (Smash launch trail & dash dust!) */
  public spawnSmokePuff(x: number, y: number, z: number, scale = 0.42) {
    const puff = new THREE.Mesh(
      new THREE.IcosahedronGeometry(scale, 1),
      new THREE.MeshBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.88 })
    );
    puff.position.set(x, y, z);
    this.scene.add(puff);
    this.particles.push({
      mesh: puff,
      vx: (Math.random() - 0.5) * 1.4,
      vy: 0.8 + Math.random() * 1.2,
      vz: (Math.random() - 0.5) * 1.0,
      life: 0.42,
      maxLife: 0.42,
      gravity: -0.6
    });
  }

  /** Contact spark burst (clean particles, no floating torus circle!) */
  public spawnShockwave(x: number, y: number, z: number, colorHex: string, maxScale = 3.2, _tiltX = 0) {
    this.spawnParticles(x, y, z, colorHex, Math.round(6 + maxScale * 3), 6 + maxScale * 2);
  }

  /** Dramatic character-specific 3D Special burst VFX right when Special fires! */
  public spawnSpecialBurst(f: FighterState) {
    const x = f.x;
    const y = f.y + 1.0;
    const z = f.z;
    const dir = f.facing;
    switch (f.characterId) {
      case 'emil':
        this.spawnShockwave(x, y, z, '#4ade80', 3.4, 0);
        this.spawnShockwave(x, y, z, '#fde047', 2.4, Math.PI / 2);
        this.spawnParticles(x, y, z, '#4ade80', 22, 10);
        break;
      case 'jariko':
        // Swirling cyan wind cyclone!
        this.spawnShockwave(x, y - 0.4, z, '#38bdf8', 3.6, Math.PI / 2);
        this.spawnShockwave(x, y + 0.3, z, '#fb923c', 2.8, Math.PI / 2);
        this.spawnParticles(x, y, z, '#fb923c', 24, 11);
        break;
      case 'chichi':
        // Stacked fire tornado rings around Chichi!
        this.spawnShockwave(x, y - 0.5, z, '#ef4444', 4.2, Math.PI / 2);
        this.spawnShockwave(x, y + 0.2, z, '#facc15', 3.6, Math.PI / 2);
        this.spawnShockwave(x, y + 0.9, z, '#f97316', 2.8, Math.PI / 2);
        this.spawnParticles(x, y, z, '#f97316', 28, 12);
        break;
      case 'melo':
        // Golden bull-rush shock cone!
        this.spawnShockwave(x + dir * 0.8, y, z, '#facc15', 3.8, 0);
        this.spawnShockwave(x, y, z, '#f97316', 2.8, 0);
        this.spawnParticles(x - dir * 0.5, y - 0.5, z, '#fde047', 26, 11);
        break;
      case 'boby':
        this.spawnShockwave(x + dir * 0.7, y, z, '#38bdf8', 3.2, 0);
        this.spawnParticles(x + dir * 0.5, y, z, '#f8fafc', 20, 10);
        break;
      case 'rana':
        this.spawnShockwave(x + dir * 0.9, y, z, '#f472b6', 3.2, 0);
        this.spawnShockwave(x, y, z, '#a855f7', 2.4, Math.PI / 2);
        this.spawnParticles(x + dir * 0.7, y, z, '#f472b6', 22, 10);
        break;
      case 'lola':
        // Ground-slam seismic rings!
        this.spawnShockwave(x, 0.15, z, '#10b981', 5.0, Math.PI / 2);
        this.spawnShockwave(x, 0.35, z, '#a3e635', 3.8, Math.PI / 2);
        this.spawnParticles(x, 0.3, z, '#10b981', 28, 13);
        break;
      case 'michi':
        // Electric purple/gold lightning dash burst!
        this.spawnShockwave(x, y, z, '#c084fc', 3.8, 0);
        this.spawnShockwave(x + dir * 1.2, y, z, '#facc15', 3.2, 0);
        this.spawnParticles(x, y, z, '#c084fc', 26, 13);
        this.spawnParticles(x, y, z, '#facc15', 14, 14);
        break;
    }
  }

  private buildProjectileVFX(p: ProjectileState): THREE.Object3D {
    const g = new THREE.Group();
    const glow = (hex: string | number, opacity = 0.95) =>
      new THREE.MeshBasicMaterial({ color: hex, transparent: opacity < 1, opacity });
    const shiny = (hex: string | number, emHex: string | number, emInt = 0.85) =>
      new THREE.MeshStandardMaterial({ color: hex, emissive: emHex, emissiveIntensity: emInt, roughness: 0.2 });

    // 8 UNIQUE 3D HOMING ATTACKS (B + Palanca Arriba)!
    if (p.kind === 'homing') {
      switch (p.characterId) {
        case 'emil': {
          // Cheese Missile Wedge with rocket fins!
          const body = new THREE.Mesh(new THREE.ConeGeometry(0.46, 1.15, 3), shiny('#fde047', '#eab308', 0.9));
          body.rotation.z = -Math.PI / 2;
          g.add(body);
          const fin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.75, 0.08), glow('#dc2626'));
          fin.position.x = -0.45;
          g.add(fin);
          break;
        }
        case 'jariko': {
          // Blazing Feathered Sky-Dart!
          const dart = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.35, 6), shiny('#fb923c', '#f97316', 1.2));
          dart.rotation.z = -Math.PI / 2;
          g.add(dart);
          const wing1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.75), glow('#fde047'));
          wing1.position.x = -0.25;
          g.add(wing1);
          break;
        }
        case 'chichi': {
          // Flaming Golden Rooster Spur-Comet!
          const spur = new THREE.Mesh(new THREE.ConeGeometry(0.34, 1.2, 8), shiny('#facc15', '#ef4444', 1.25));
          spur.rotation.z = -Math.PI / 2;
          g.add(spur);
          const flame = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), glow('#ef4444', 0.85));
          flame.position.x = -0.5;
          g.add(flame);
          break;
        }
        case 'melo': {
          // Golden-Purple Twin-Horn Sonic Boomerang!
          const h1 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 7), shiny('#facc15', '#eab308', 1.0));
          h1.position.set(0.1, 0.32, 0);
          h1.rotation.z = -0.9;
          g.add(h1);
          const h2 = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.95, 7), shiny('#facc15', '#eab308', 1.0));
          h2.position.set(0.1, -0.32, 0);
          h2.rotation.z = -2.24;
          g.add(h2);
          const core = new THREE.Mesh(new THREE.SphereGeometry(0.26, 8, 8), glow('#a855f7'));
          g.add(core);
          break;
        }
        case 'boby': {
          // Electric Cyan Plasma Bone!
          const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.95, 8), shiny('#ffffff', '#38bdf8', 1.1));
          shaft.rotation.z = Math.PI / 2;
          g.add(shaft);
          for (const sx of [-0.48, 0.48]) {
            for (const sy of [-0.15, 0.15]) {
              const k = new THREE.Mesh(new THREE.SphereGeometry(0.19, 8, 8), shiny('#ffffff', '#38bdf8', 1.1));
              k.position.set(sx, sy, 0);
              g.add(k);
            }
          }
          break;
        }
        case 'rana': {
          // Toxic Acid Bubble Cluster!
          const mainB = new THREE.Mesh(new THREE.SphereGeometry(0.48, 12, 12), shiny('#4ade80', '#22c55e', 1.15));
          g.add(mainB);
          const sub1 = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 10), glow('#a855f7', 0.9));
          sub1.position.set(-0.35, 0.24, 0.15);
          g.add(sub1);
          const sub2 = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 10), glow('#a3e635', 0.9));
          sub2.position.set(-0.32, -0.22, -0.15);
          g.add(sub2);
          break;
        }
        case 'lola': {
          // Fiery Tropical Mango Bomb!
          const mango = new THREE.Mesh(new THREE.SphereGeometry(0.46, 12, 12), shiny('#f59e0b', '#ec4899', 0.95));
          mango.scale.set(1.25, 0.92, 0.92);
          g.add(mango);
          const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.45, 5), glow('#10b981'));
          leaf.position.set(-0.45, 0.25, 0);
          leaf.rotation.z = 0.8;
          g.add(leaf);
          break;
        }
        case 'michi': {
          // 4-Bladed Spinning Street Ninja Shuriken!
          for (let i = 0; i < 4; i++) {
            const blade = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.65, 4), shiny('#e2e8f0', '#c084fc', 1.1));
            const a = (i * Math.PI) / 2;
            blade.position.set(Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0);
            blade.rotation.z = a - Math.PI / 2;
            g.add(blade);
          }
          const hub = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), glow('#facc15'));
          g.add(hub);
          break;
        }
      }
      return g;
    }

    if (p.characterId === 'emil' || p.kind === 'cheese') {
      // Giant glowing radioactive cheese wedge + orbiting toxic rings!
      const wedge = new THREE.Mesh(new THREE.ConeGeometry(0.75, 1.05, 3), shiny('#fde047', '#eab308', 0.7));
      wedge.rotation.z = -Math.PI / 2;
      g.add(wedge);
      const aura = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.1, 8, 18), glow('#4ade80', 0.85));
      aura.name = 'spinRing';
      g.add(aura);
      const aura2 = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.08, 8, 16), glow('#a3e635', 0.75));
      aura2.rotation.x = Math.PI / 2;
      aura2.name = 'spinRing2';
      g.add(aura2);
    } else if (p.characterId === 'jariko' || p.kind === 'feather') {
      // Blazing razor feather + energy trail streak!
      const blade = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), shiny('#fb923c', '#f97316', 1.2));
      blade.scale.set(2.1, 0.55, 0.55);
      g.add(blade);
      const trail = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.8, 8), glow('#fde047', 0.7));
      trail.rotation.z = p.vx >= 0 ? Math.PI / 2 : -Math.PI / 2;
      trail.position.x = p.vx >= 0 ? -0.9 : 0.9;
      g.add(trail);
    } else if (p.characterId === 'chichi') {
      // Fire Tornado Vortex column!
      const colors = ['#ef4444', '#f97316', '#facc15'];
      colors.forEach((col, i) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.65 + i * 0.32, 0.14, 8, 18), glow(col, 0.85));
        ring.rotation.x = Math.PI / 2;
        ring.position.y = (i - 1) * 0.55;
        ring.name = i === 0 ? 'spinRing' : 'spinRing2';
        g.add(ring);
      });
      const core = new THREE.Mesh(new THREE.ConeGeometry(0.85, 2.0, 10), glow('#f97316', 0.55));
      core.rotation.x = Math.PI;
      g.add(core);
    } else if (p.characterId === 'melo') {
      // Golden Bull-Rush Energy Drill Cone!
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.05, 2.3, 12), glow('#facc15', 0.78));
      cone.rotation.z = p.vx >= 0 ? -Math.PI / 2 : Math.PI / 2;
      g.add(cone);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.14, 8, 18), glow('#f97316', 0.9));
      ring.rotation.y = Math.PI / 2;
      ring.name = 'spinRing';
      g.add(ring);
    } else if (p.characterId === 'boby' || p.kind === 'bone') {
      // Giant Spinning Plasma Boomerang Bone!
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 1.3, 10), shiny('#ffffff', '#38bdf8', 0.9));
      shaft.rotation.z = Math.PI / 2;
      g.add(shaft);
      for (const sx of [-0.65, 0.65]) {
        for (const sy of [-0.2, 0.2]) {
          const knob = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), shiny('#ffffff', '#38bdf8', 0.9));
          knob.position.set(sx, sy, 0);
          g.add(knob);
        }
      }
      const halo = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.1, 8, 20), glow('#38bdf8', 0.8));
      halo.name = 'spinRing';
      g.add(halo);
    } else if (p.characterId === 'rana' || p.kind === 'tongue') {
      // Glowing Stretched Pink Frog Tongue Beam + Sticky Tip!
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.6, 10), shiny('#f472b6', '#ec4899', 1.1));
      beam.rotation.z = Math.PI / 2;
      beam.position.x = p.vx >= 0 ? -1.1 : 1.1;
      g.add(beam);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.55, 12, 12), shiny('#f472b6', '#f472b6', 1.2));
      g.add(tip);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.1, 8, 16), glow('#c084fc', 0.85));
      ring.rotation.y = Math.PI / 2;
      g.add(ring);
    } else if (p.characterId === 'lola') {
      // Erupting Emerald Seismic Ground Spikes + Wave!
      for (let i = -1; i <= 1; i++) {
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.45, 1.8 - Math.abs(i) * 0.4, 6), shiny('#10b981', '#34d399', 1.1));
        spike.position.set(i * 0.55, 0.1, 0);
        g.add(spike);
      }
      const wave = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.14, 8, 18), glow('#a3e635', 0.85));
      wave.rotation.x = Math.PI / 2;
      wave.position.y = -0.5;
      g.add(wave);
    } else {
      // Michi: Triple Neon Purple & Electric Gold Claw Slash Wave!
      for (let i = -1; i <= 1; i++) {
        const arc = new THREE.Mesh(
          new THREE.TorusGeometry(1.05, 0.13, 8, 18, Math.PI * 0.85),
          glow(i === 0 ? '#facc15' : '#c084fc', 0.95)
        );
        arc.position.set(i * 0.22, i * 0.28, 0);
        arc.rotation.z = p.vx >= 0 ? -Math.PI * 0.42 : Math.PI * 0.58;
        g.add(arc);
      }
    }
    return g;
  }

  public syncProjectiles(projectiles: ProjectileState[], dt: number) {
    const activeIds = new Set(projectiles.map((p) => p.id));
    for (const [id, mesh] of this.projMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.projMeshes.delete(id);
      }
    }

    for (const p of projectiles) {
      let obj = this.projMeshes.get(p.id);
      if (!obj) {
        obj = this.buildProjectileVFX(p);
        this.scene.add(obj);
        this.projMeshes.set(p.id, obj);
      }
      obj.position.set(p.x, p.y, p.z);

      // Continuous MUGEN energy trail particles!
      if (Math.random() < 0.72) {
        this.spawnParticles(p.x, p.y, p.z, p.color, 2, 3.5);
      }

      if (p.kind === 'homing') {
        if (p.characterId === 'michi' || p.characterId === 'boby' || p.characterId === 'melo' || p.characterId === 'lola') {
          obj.rotation.z += dt * 18;
        } else {
          obj.rotation.z = Math.atan2(p.vy, p.vx);
        }
      } else if (p.characterId === 'boby' || p.characterId === 'emil') {
        obj.rotation.z += dt * 14;
      } else if (p.characterId === 'chichi') {
        obj.rotation.y += dt * 18;
      } else {
        const r1 = obj.getObjectByName('spinRing');
        if (r1) r1.rotation.z += dt * 14;
      }
    }
  }

  public syncHazards(hazards: HazardState[], dt: number) {
    const activeIds = new Set(hazards.map((h) => h.id));
    for (const [id, mesh] of this.hazardMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(mesh);
        this.hazardMeshes.delete(id);
      }
    }

    for (const h of hazards) {
      let obj = this.hazardMeshes.get(h.id);
      if (!obj) {
        const g = new THREE.Group();
        if (h.kind === 'mythic_orb') {
          // Glowing Smash-Ball style Mythological Beast Evolution Orb!
          const core = new THREE.Mesh(
            new THREE.OctahedronGeometry(0.62, 1),
            new THREE.MeshBasicMaterial({ color: 0xfacc15 })
          );
          g.add(core);
          const r1 = new THREE.Mesh(
            new THREE.TorusGeometry(0.95, 0.1, 8, 22),
            new THREE.MeshBasicMaterial({ color: 0xef4444 })
          );
          r1.name = 'orbR1';
          g.add(r1);
          const r2 = new THREE.Mesh(
            new THREE.TorusGeometry(0.95, 0.1, 8, 22),
            new THREE.MeshBasicMaterial({ color: 0x38bdf8 })
          );
          r2.rotation.x = Math.PI / 2;
          r2.name = 'orbR2';
          g.add(r2);
        } else {
          const rock = new THREE.Mesh(
            new THREE.DodecahedronGeometry(h.radius * 0.85, 0),
            new THREE.MeshStandardMaterial({
              color: 0x450a0a,
              emissive: 0xf97316,
              emissiveIntensity: 1.2,
              roughness: 0.6
            })
          );
          g.add(rock);
          const warn = new THREE.Mesh(
            new THREE.CylinderGeometry(0.55, 0.55, 0.08, 12),
            new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.55 })
          );
          warn.name = 'warn';
          g.add(warn);
        }
        this.scene.add(g);
        this.hazardMeshes.set(h.id, g);
        obj = g;
      }
      obj.position.set(h.x, h.y, 0);
      if (h.kind === 'mythic_orb') {
        obj.rotation.y += dt * 3.5;
        const r1 = obj.getObjectByName('orbR1');
        const r2 = obj.getObjectByName('orbR2');
        if (r1) r1.rotation.x += dt * 5;
        if (r2) r2.rotation.z += dt * 6;
        if (Math.random() < 0.45) this.spawnParticles(h.x, h.y, 0, '#facc15', 1, 2.5);
      } else {
        obj.children[0].rotation.x += dt * 5;
        obj.children[0].rotation.z += dt * 4;
        const warn = obj.getObjectByName('warn');
        if (warn) {
          warn.position.y = -h.y + 0.06;
        }
      }
    }
  }

  public spawnParticles(x: number, y: number, z: number, colorHex: string, count = 12, speed = 7) {
    const mat = new THREE.MeshBasicMaterial({ color: colorHex });
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(x, y, z);
      const ang = Math.random() * Math.PI * 2;
      const sp = speed * (0.4 + Math.random() * 0.9);
      this.scene.add(mesh);
      this.particles.push({
        mesh,
        vx: Math.cos(ang) * sp,
        vy: Math.abs(Math.sin(ang)) * sp + 2.2,
        vz: (Math.random() - 0.5) * sp * 0.6,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
        gravity: 16
      });
    }
  }

  public projectToScreen(x: number, y: number, z: number): { sx: number; sy: number; visible: boolean } {
    const v = new THREE.Vector3(x, y, z);
    v.project(this.camera);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    return {
      sx: (v.x * 0.5 + 0.5) * w,
      sy: (-v.y * 0.5 + 0.5) * h,
      visible: v.z < 1
    };
  }

  public clearDynamicVisuals() {
    for (const vis of this.fighterVisuals.values()) this.scene.remove(vis.root);
    this.fighterVisuals.clear();
    for (const m of this.projMeshes.values()) this.scene.remove(m);
    this.projMeshes.clear();
    for (const m of this.hazardMeshes.values()) this.scene.remove(m);
    this.hazardMeshes.clear();
    for (const pt of this.particles) this.scene.remove(pt.mesh);
    this.particles = [];
    for (const sw of this.shockwaves) this.scene.remove(sw.mesh);
    this.shockwaves = [];
  }

  public updateAndRender(fighters: FighterState[], dt: number, realDt: number) {
    this.time += realDt;

    // Sway palm trees
    for (let i = 0; i < this.palms.length; i++) {
      this.palms[i].rotation.z = Math.sin(this.time * 1.6 + i) * 0.08;
    }
    // Pulse lava
    if (this.lavaMesh) {
      const mat = this.lavaMesh.material as THREE.MeshStandardMaterial;
      mat.emissiveIntensity = 1.2 + Math.sin(this.time * 3.5) * 0.35;
    }

    // Update 3D particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.scene.remove(pt.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += dt * 8;
      pt.mesh.rotation.y += dt * 6;
      const sc = Math.max(0.05, pt.life / pt.maxLife);
      pt.mesh.scale.setScalar(sc);
    }

    // Update expanding MUGEN 3D shockwave rings
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= realDt;
      if (sw.life <= 0) {
        this.scene.remove(sw.mesh);
        this.shockwaves.splice(i, 1);
        continue;
      }
      const prog = 1 - sw.life / sw.maxLife;
      const scale = 0.4 + prog * sw.maxScale;
      sw.mesh.scale.setScalar(scale);
      sw.mesh.rotation.z += sw.spin * realDt;
      (sw.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, (1 - prog) * 0.9);
    }

    // Dynamic multiplayer camera framing all living fighters
    const alive = fighters.filter((f) => f.alive);
    const list = alive.length > 0 ? alive : fighters;
    let minX = -4, maxX = 4, minY = 0, maxY = 2.5;
    if (list.length > 0) {
      minX = Infinity; maxX = -Infinity; minY = Infinity; maxY = -Infinity;
      for (const f of list) {
        if (f.x < minX) minX = f.x;
        if (f.x > maxX) maxX = f.x;
        if (f.y < minY) minY = f.y;
        if (f.y > maxY) maxY = f.y;
      }
    }
    const centerX = Math.max(-7.5, Math.min(7.5, (minX + maxX) * 0.5));
    const centerY = Math.max(1.1, Math.min(4.8, (minY + maxY) * 0.5 + 1.15));
    const isMobileViewport = window.innerWidth <= 940 || window.innerHeight <= 540;
    const isPortrait = this.camera.aspect < 1.0;

    // Tighter, punchier Smash-style framing on phones so fighters fill the screen!
    const spanX = Math.max(isMobileViewport ? 4.8 : 6.8, maxX - minX + (isMobileViewport ? 3.2 : 4.8));
    const aspect = Math.max(0.75, this.camera.aspect);
    const zoomFactor = isMobileViewport ? (isPortrait ? 0.52 : 0.62) : 0.84;
    const minZ = isMobileViewport ? 6.6 : 11.2;
    const maxZ = isMobileViewport ? 14.2 : 23.5;
    const targetZ = Math.max(minZ, Math.min(maxZ, (spanX / aspect) * zoomFactor + (isMobileViewport ? 2.4 : 4.6)));

    const lerp = Math.min(1, realDt * 6.0);
    this.camPos.x += (centerX - this.camPos.x) * lerp;
    this.camPos.y += (centerY + (isMobileViewport ? 1.75 : 2.3) - this.camPos.y) * lerp;
    this.camPos.z += (targetZ - this.camPos.z) * lerp;
    this.camLook.x += (centerX - this.camLook.x) * lerp;
    this.camLook.y += (centerY - (isMobileViewport ? 0.05 : 0.1) - this.camLook.y) * lerp;

    // Trauma-based camera shake (decays in real time even during hit-stop)
    let shakeX = 0, shakeY = 0;
    if (this.trauma > 0) {
      this.trauma = Math.max(0, this.trauma - 2.2 * realDt);
      this.shakeTime += realDt * 38;
      const sh = this.trauma * this.trauma * this.shakeStrength * 0.55;
      shakeX = Math.sin(this.shakeTime * 1.7) * sh;
      shakeY = Math.cos(this.shakeTime * 2.3) * sh;
    }

    this.camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    this.camera.lookAt(this.camLook);

    this.renderer.render(this.scene, this.camera);
  }
}
