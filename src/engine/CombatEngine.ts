import { getCharacter } from '../shared/characters';
import { getGameMode } from '../shared/modes';
import { StageDef, StageId, getStage } from '../shared/stages';
import {
  CharacterId,
  FighterInput,
  FighterState,
  GameModeDef,
  GameModeId,
  HazardState,
  ProjectileState,
  RoomPlayerInfo
} from '../shared/types';
import { AudioManager } from './AudioManager';

export interface CombatEventHooks {
  onHit: (attacker: FighterState, target: FighterState, dmg: number, heavy: boolean, word: string) => void;
  onSpecial: (fighter: FighterState) => void;
  onBeastEvolve: (fighter: FighterState) => void;
  onIntroStep: (label: string) => void;
  onKO: (victim: FighterState, killer: FighterState | null) => void;
  onTaunt: (fighter: FighterState, phrase: string) => void;
  onLavaPulse: (active: boolean) => void;
  onMatchEnd: (winnerTitle: string, winnerPhrase: string, fighters: FighterState[]) => void;
}

const COMIC_WORDS = ['¡TOMA!', '¡ZAS!', '¡FUA!', '¡AY MI MADRE!', '¡PUM!', '¡DURO!', '¡TAW!', '¡PA’ TU CASA!'];
const INVALIDOS_WORDS = ['¡RUEDA LOCA!', '¡CHOCÓ LA SILLA!', '¡CON MULETA!', '¡FRENA ESE CARRITO!', '¡AY MI ESPALDA!'];
const TAUNTS = ['¡VEN PA’CÁ!', '¡NO AGUANTAS!', '¡PURO FLOW!', '¡SE PRENDIÓ!', '¡PA’L SUELO!'];

const BASE_GRAVITY = 34;
const ARENA_HALF_W = 13.5;
const RINGOUT_HALF_W = 12.1;

export class CombatEngine {
  public fighters: FighterState[] = [];
  public projectiles: ProjectileState[] = [];
  public hazards: HazardState[] = [];
  public mode: GameModeDef = getGameMode('smash');
  public stage: StageDef = getStage('patio');
  public roundTimer = 90;
  public lavaWarning = false;
  public lavaActive = false;
  public running = false;

  // Local visual hit-stop & entrance cutscene
  public hitStopTimer = 0;
  public introTimer = 0;
  public trainingDummyMode: 'stand' | 'walk' | 'attack' | 'block' = 'stand';

  private lastIntroStep = -1;
  private beastMusicActive = false;
  private timerAccum = 0;
  private meteorCooldown = 3.0;
  private orbCooldown = 14.0;
  private lavaCycle = 0;
  private idSeq = 1;
  private aiMemory = new Map<string, { timer: number; input: FighterInput }>();
  private lastHitBy = new Map<string, string>();

  constructor(private audio: AudioManager, private hooks: CombatEventHooks) {}

  public startMatch(
    modeId: GameModeId,
    players: RoomPlayerInfo[],
    botCount: number,
    localPlayerId: string,
    stageId: StageId = 'patio'
  ) {
    this.mode = getGameMode(modeId);
    this.stage = this.mode.hasLava ? getStage('volcan') : getStage(stageId);
    this.roundTimer = this.mode.roundSeconds;
    this.timerAccum = 0;
    this.meteorCooldown = 2.6;
    this.lavaCycle = 0;
    this.lavaWarning = false;
    this.lavaActive = false;
    this.projectiles = [];
    this.hazards = [];
    this.fighters = [];
    this.aiMemory.clear();
    this.lastHitBy.clear();
    this.hitStopTimer = 0;
    this.introTimer = 2.4;
    this.lastIntroStep = -1;
    this.beastMusicActive = false;

    const allCharIds: CharacterId[] = ['emil', 'jariko', 'chichi', 'melo', 'boby', 'rana', 'lola', 'michi'];
    const totalList: RoomPlayerInfo[] = [...players];

    // Add bots up to botCount (max 8 total)
    const usedChars = new Set(totalList.map((p) => p.characterId));
    for (let i = 0; i < botCount && totalList.length < 8; i++) {
      const charId = allCharIds.find((c) => !usedChars.has(c)) || allCharIds[totalList.length % allCharIds.length];
      usedChars.add(charId);
      const def = getCharacter(charId);
      const slotIndex = totalList.length;
      totalList.push({
        id: `bot_${i + 1}`,
        name: `${def.name} (CPU)`,
        characterId: charId,
        team: this.mode.hasTeams ? (slotIndex % 2 === 0 ? 1 : 2) : 0,
        ready: true,
        isHost: false,
        isBot: true,
        slotIndex
      });
    }

    const count = totalList.length;
    const span = Math.min(20, count * 2.8);

    totalList.forEach((p, idx) => {
      const def = getCharacter(p.characterId);
      const x = count === 1 ? 0 : -span / 2 + (idx / Math.max(1, count - 1)) * span;
      const z = ((idx % 3) - 1) * 0.45;
      const fighter: FighterState = {
        id: p.id,
        name: p.name,
        characterId: p.characterId,
        isBot: p.isBot,
        isLocal: p.id === localPlayerId,
        team: this.mode.hasTeams ? (p.team || (idx % 2 === 0 ? 1 : 2)) : 0,
        slotIndex: idx,
        x,
        y: 7.5 + idx * 1.4, // Dramatic entrance drop-in from the sky!
        z,
        vx: 0,
        vy: -2,
        facing: x <= 0 ? 1 : -1,
        grounded: false,
        jumpsLeft: p.characterId === 'jariko' ? 3 : 2,
        hp: def.stats.hp,
        maxHp: def.stats.hp,
        damagePercent: 0,
        stocks: this.mode.stocks,
        sp: 25,
        alive: true,
        koCount: 0,
        deaths: 0,
        damageDealt: 0,
        maxCombo: 0,
        comboCount: 0,
        comboTimer: 0,
        atkType: null,
        atkTimer: 0,
        atkCooldown: 0,
        atkDidHit: false,
        hurtTimer: 0,
        dashTimer: 0,
        dashCooldown: 0,
        tauntTimer: 0,
        invulnTimer: 0.6,
        ragdollSpin: 0,
        blocking: false,
        shieldHp: 100,
        blockHoldTime: 0,
        specialCooldown: 0,
        weaponCharge: 0,
        weaponSwingTimer: 0,
        weaponDidHit: false,
        grabTargetId: null,
        grabTimer: 0,
        grabbedById: null,
        beastTimer: 0,
        flipAngle: 0,
        anim: 'Idle',
        animTime: 0,
        squashY: 1
      };
      this.fighters.push(fighter);
    });

    this.running = true;
  }

  public getFighter(id: string): FighterState | undefined {
    return this.fighters.find((f) => f.id === id);
  }

  public update(
    dt: number,
    localInput: FighterInput,
    localP2Input: FighterInput | null,
    isOnline: boolean,
    isHost: boolean
  ) {
    if (!this.running) return;

    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      return;
    }

    // Dramatic Fighter Entrance Cutscene before combat unlocks!
    if (this.introTimer > 0) {
      this.introTimer = Math.max(0, this.introTimer - dt);
      const step = this.introTimer > 1.8 ? 3 : this.introTimer > 1.15 ? 2 : this.introTimer > 0.5 ? 1 : 0;
      if (step !== this.lastIntroStep) {
        this.lastIntroStep = step;
        if (step === 3) { this.audio.uiClick(); this.hooks.onIntroStep('¡LISTOS! 3...'); }
        else if (step === 2) { this.audio.uiClick(); this.hooks.onIntroStep('2...'); }
        else if (step === 1) { this.audio.uiClick(); this.hooks.onIntroStep('1...'); }
        else { this.audio.ko(); this.hooks.onIntroStep(this.mode.isSmash ? '¡SMASH! 💥' : '¡A PELEAR! 🥊'); }
      }
      for (const f of this.fighters) {
        f.animTime += dt;
        f.squashY += (1 - f.squashY) * Math.min(1, dt * 14);
        if (f.y > 0) {
          f.vy -= BASE_GRAVITY * dt;
          f.y += f.vy * dt;
          f.anim = 'Fall';
          if (f.y <= 0) {
            f.y = 0;
            f.vy = 0;
            f.grounded = true;
            f.squashY = 0.72;
            f.anim = 'Victory';
            this.audio.land(f.x);
          }
        } else {
          f.anim = 'Victory';
        }
      }
      return;
    }

    // Dynamic Beast Boss Music switch!
    const anyBeast = this.fighters.some((f) => f.alive && f.beastTimer > 0);
    if (anyBeast && !this.beastMusicActive) {
      this.beastMusicActive = true;
      this.audio.startMusic('beast');
    } else if (!anyBeast && this.beastMusicActive) {
      this.beastMusicActive = false;
      this.audio.startMusic(this.mode.id);
    }

    // Round timer (infinite in Training mode!)
    if ((!isOnline || isHost) && !this.mode.isTraining) {
      this.timerAccum += dt;
      if (this.timerAccum >= 1) {
        this.timerAccum -= 1;
        this.roundTimer = Math.max(0, this.roundTimer - 1);
        if (this.roundTimer <= 0) {
          this.finishMatch();
          return;
        }
      }
    }

    // Periodic Mythological Beast Orb spawn (like Smash Ball!)
    if (!isOnline || isHost) {
      const hasOrb = this.hazards.some((h) => h.kind === 'mythic_orb');
      if (!hasOrb && !this.mode.isTraining) {
        this.orbCooldown -= dt;
        if (this.orbCooldown <= 0) {
          this.orbCooldown = 18 + Math.random() * 6;
          this.spawnMythicOrb();
        }
      }
    }

    // Mode hazards: Inferno lava pulse & meteors (host or offline)
    if ((!isOnline || isHost) && this.mode.hasLava) {
      this.updateInfernoHazards(dt);
    }

    // Update fighters
    for (const f of this.fighters) {
      f.animTime += dt;
      f.squashY += (1 - f.squashY) * Math.min(1, dt * 14);
      if (f.invulnTimer > 0) f.invulnTimer = Math.max(0, f.invulnTimer - dt);
      if (f.hurtTimer > 0) f.hurtTimer = Math.max(0, f.hurtTimer - dt);
      if (f.atkCooldown > 0) f.atkCooldown = Math.max(0, f.atkCooldown - dt);
      if (f.dashCooldown > 0) f.dashCooldown = Math.max(0, f.dashCooldown - dt);
      if (f.dashTimer > 0) f.dashTimer = Math.max(0, f.dashTimer - dt);
      if (f.tauntTimer > 0) f.tauntTimer = Math.max(0, f.tauntTimer - dt);
      if (f.specialCooldown > 0) f.specialCooldown = Math.max(0, f.specialCooldown - dt);
      if (f.beastTimer > 0) f.beastTimer = Math.max(0, f.beastTimer - dt);
      if (f.flipAngle !== 0) {
        f.flipAngle -= Math.sign(f.flipAngle) * Math.min(Math.abs(f.flipAngle), dt * 15);
      }

      if (f.comboTimer > 0) {
        f.comboTimer -= dt;
        if (f.comboTimer <= 0) f.comboCount = 0;
      }

      if (!f.alive) {
        f.anim = 'KO';
        f.ragdollSpin += (0 - f.ragdollSpin) * Math.min(1, dt * 5);
        // Keep gravity on KO'd fighters so they never freeze floating in mid-air!
        if (f.y > 0) {
          f.vy -= BASE_GRAVITY * dt;
          f.y = Math.max(0, f.y + f.vy * dt);
          if (f.y <= 0) f.vy = 0;
        }
        continue;
      }

      // Passive SP gain so specials flow nicely
      f.sp = Math.min(100, f.sp + dt * 2.2);

      // Determine who simulates this fighter
      const simulateHere =
        f.isLocal ||
        (!isOnline && f.id === 'local_p2') ||
        (f.isBot && (!isOnline || isHost));

      if (simulateHere) {
        let inp: FighterInput;
        if (f.isLocal) inp = localInput;
        else if (!isOnline && f.id === 'local_p2' && localP2Input) inp = localP2Input;
        else inp = this.computeBotInput(f, dt);

        this.stepFighterPhysics(f, inp, dt);
      } else {
        // Remote human fighter: smooth spin decay
        f.ragdollSpin *= Math.max(0, 1 - dt * 5);
      }
    }

    // Update projectiles
    this.updateProjectiles(dt, isOnline, isHost);

    // Update hazards
    this.updateHazards(dt, isOnline, isHost);

    // Check last-standing victory condition (host or offline)
    if (!isOnline || isHost) {
      this.checkVictoryCondition();
    }
  }

  private stepFighterPhysics(f: FighterState, inp: FighterInput, dt: number) {
    const def = getCharacter(f.characterId);
    const m = this.mode;
    const beastSpeed = f.beastTimer > 0 ? 1.22 : 1.0;
    const speed = def.stats.speed * m.speedMultiplier * beastSpeed;
    const jumpPower = def.stats.jump * m.jumpMultiplier * (f.beastTimer > 0 ? 1.08 : 1.0);

    // If this fighter is currently being held by another fighter's LB Grab
    if (f.grabbedById) {
      const holder = this.getFighter(f.grabbedById);
      if (!holder || !holder.alive || holder.hurtTimer > 0 || holder.grabTargetId !== f.id) {
        f.grabbedById = null;
      } else {
        f.x = holder.x + holder.facing * 1.05;
        f.y = holder.y + 0.55;
        f.vx = 0;
        f.vy = 0;
        f.blocking = false;
        f.grounded = false;
        f.anim = 'Hurt';
        return;
      }
    }

    // If this fighter is currently holding an opponent with LB!
    if (f.grabTargetId) {
      const victim = this.getFighter(f.grabTargetId);
      if (!victim || !victim.alive || f.hurtTimer > 0) {
        if (victim) victim.grabbedById = null;
        f.grabTargetId = null;
        f.grabTimer = 0;
      } else {
        f.grabTimer -= dt;
        f.vx *= Math.pow(0.65, dt * 60);
        f.vy -= BASE_GRAVITY * m.gravityMultiplier * dt;
        f.x += f.vx * dt;
        f.y = Math.max(0, f.y + f.vy * dt);
        if (f.y <= 0) { f.y = 0; f.vy = 0; f.grounded = true; }
        victim.x = f.x + f.facing * 1.05;
        victim.y = f.y + 0.55;
        victim.vx = 0;
        victim.vy = 0;
        f.anim = 'Idle';

        // 1) Holding LB + tilting stick LEFT or RIGHT -> SIDE THROW far in that direction!
        if (inp.grab && Math.abs(inp.moveX) > 0.45 && f.grabTimer < 2.26) {
          this.executeGrabThrow(f, victim, true, inp.moveX > 0 ? 1 : -1);
          return;
        }
        // 2) Releasing LB (or max hold time expired) -> UP THROW straight into the sky!
        if (!inp.grab || f.grabTimer <= 0) {
          this.executeGrabThrow(f, victim, false, f.facing);
          return;
        }
        return;
      }
    }

    // Blocking / Shield mechanic (Smash Bros style!)
    // Allow Down + B (Slide-Kick) to break out of block cleanly on keyboard (S + G) or stick!
    const wantsDownB = inp.attackHeavy && inp.moveY < -0.38 && f.atkCooldown <= 0;
    if (f.hurtTimer <= 0 && f.atkTimer <= 0 && f.dashTimer <= 0 && inp.block && !wantsDownB && f.shieldHp > 8) {
      f.blocking = true;
      f.blockHoldTime += dt;
      f.shieldHp = Math.max(0, f.shieldHp - dt * 16);
      f.vx *= Math.pow(0.68, dt * 60);
    } else {
      f.blocking = false;
      f.blockHoldTime = 0;
      f.shieldHp = Math.min(100, f.shieldHp + dt * 18);
    }

    // Charged Dominican Weapon Smash (Hold R / RB / E to charge, release or max to SMASH!)
    if (f.hurtTimer <= 0 && !f.blocking && f.weaponSwingTimer <= 0) {
      if (inp.weapon && f.atkCooldown <= 0) {
        f.weaponCharge = Math.min(1.1, f.weaponCharge + dt);
        f.vx *= Math.pow(0.7, dt * 60);
        if (Math.abs(inp.moveX) > 0.25) f.facing = inp.moveX > 0 ? 1 : -1;
        // Auto-unleash at full 1.1s charge!
        if (f.weaponCharge >= 1.1) {
          f.weaponSwingTimer = 0.38;
          f.weaponDidHit = false;
          f.atkCooldown = 0.58;
          f.vx = f.facing * 4.5;
          this.audio.swing(f.x);
        }
      } else if (f.weaponCharge > 0) {
        // Released early -> unleash proportional ground-slam smash!
        f.weaponSwingTimer = 0.38;
        f.weaponDidHit = false;
        f.atkCooldown = 0.52;
        f.vx = f.facing * 3.8;
        this.audio.swing(f.x);
      }
    } else if (f.hurtTimer > 0) {
      f.weaponCharge = 0;
      f.weaponSwingTimer = 0;
    }

    if (f.weaponSwingTimer > 0) {
      const prevSwing = f.weaponSwingTimer;
      f.weaponSwingTimer = Math.max(0, f.weaponSwingTimer - dt);
      // Exact moment the Dominican weapon SLAMS the ground (prog ~ 0.42 -> timer crosses 0.22)!
      if (prevSwing > 0.22 && f.weaponSwingTimer <= 0.22) {
        this.audio.land(f.x);
        f.squashY = 0.78;
      }
      if (!f.weaponDidHit && f.weaponSwingTimer <= 0.24 && f.weaponSwingTimer > 0.08) {
        const impactX = f.x + f.facing * 1.45;
        let hitAny = false;
        for (const other of this.fighters) {
          if (other.id === f.id || !other.alive || other.invulnTimer > 0) continue;
          if (m.hasTeams && other.team === f.team) continue;
          if (Math.abs(other.x - impactX) < 1.85 && Math.abs(other.y - f.y) < 1.65) {
            hitAny = true;
            const chargeRatio = Math.min(1, f.weaponCharge / 1.1);
            const dmg = Math.round(16 + chargeRatio * 18); // 16 to 34 damage!
            this.applyHit(f, other, dmg, true, def.weaponCallout);
            other.vx = f.facing * (10 + chargeRatio * 7.5);
            other.vy = Math.max(other.vy, 11.5 + chargeRatio * 6.5);
            other.grounded = false;
          }
        }
        if (hitAny) f.weaponDidHit = true;
      }
      if (f.weaponSwingTimer <= 0) {
        f.weaponCharge = 0;
      }
    }

    if (f.hurtTimer <= 0 && f.dashTimer <= 0 && !f.blocking && f.weaponCharge <= 0 && f.weaponSwingTimer <= 0) {
      if (f.atkType === 'downB' && f.atkTimer > 0) {
        // Low Slide-Kick Dash momentum: glide smoothly across the ground!
        f.vx *= Math.pow(0.955, dt * 60);
      } else if (Math.abs(inp.moveX) > 0.12) {
        if (m.hasWheelchairs) {
          // Slippery wheelchair momentum!
          f.vx += inp.moveX * speed * 4.5 * dt;
          f.vx = Math.max(-speed * 1.35, Math.min(speed * 1.35, f.vx));
        } else {
          f.vx = inp.moveX * speed;
        }
        f.facing = inp.moveX > 0 ? 1 : -1;
      } else {
        const friction = m.hasWheelchairs ? 0.96 : 0.76;
        f.vx *= Math.pow(friction, dt * 60);
        if (Math.abs(f.vx) < 0.08) f.vx = 0;
      }

      if (inp.jumpPressed && f.jumpsLeft > 0) {
        const isDouble = !f.grounded;
        f.vy = jumpPower;
        f.grounded = false;
        f.jumpsLeft--;
        f.squashY = 1.24;
        if (isDouble) f.flipAngle = -Math.PI * 2; // 360° Smash front flip!
        this.audio.jump(f.x, isDouble);
      }

      if (inp.dash && f.dashCooldown <= 0) {
        f.dashTimer = 0.16;
        // Emil passive: super fast dash cooldown!
        f.dashCooldown = f.characterId === 'emil' ? 0.45 : 0.85;
        f.vx = f.facing * speed * (m.hasWheelchairs ? 2.4 : 2.15);
        f.vy = Math.max(f.vy, 1.8);
        this.audio.dash(f.x);
      }

      if (inp.taunt && f.tauntTimer <= 0 && f.atkTimer <= 0) {
        f.tauntTimer = 0.65;
        f.sp = Math.min(100, f.sp + 6);
        const phrase = TAUNTS[Math.floor(Math.random() * TAUNTS.length)];
        this.audio.taunt(f.x);
        this.hooks.onTaunt(f, phrase);
      }

      // Grab & Hold/Throw (LB / Shift) — breaks Shield, holds rival up to 2.4s!
      if (inp.grab && f.atkCooldown <= 0) {
        this.tryStartGrab(f);
      } else if (inp.special && f.specialCooldown <= 0 && f.atkCooldown <= 0) {
        this.triggerSpecial(f);
      } else if (inp.attackHeavy && f.atkCooldown <= 0) {
        if (inp.moveY > 0.38) {
          // B + Palanca Arriba -> Ataque Rastreador único de cada personaje!
          this.triggerUpB(f);
        } else if (inp.moveY < -0.38) {
          // B + Palanca Abajo -> Dash Patada Baja que manda volando al cielo!
          this.startDownBSlideKick(f, speed);
        } else {
          this.startMelee(f, 'heavy');
        }
      } else if (inp.attackFast && f.atkCooldown <= 0) {
        this.startMelee(f, 'fast');
      }
    }

    // Gravity & movement
    const prevY = f.y;
    f.vy -= BASE_GRAVITY * m.gravityMultiplier * dt;
    f.x += f.vx * dt;
    f.y += f.vy * dt;

    const maxJumps = m.hasWheelchairs ? 2 : (f.characterId === 'jariko' ? 3 : 2);
    let landed = false;

    // Pass-through floating Smash platforms!
    if (f.vy <= 0) {
      for (const plat of this.stage.platforms) {
        if (Math.abs(f.x - plat.x) <= plat.w * 0.5 + 0.35 && prevY >= plat.y - 0.15 && f.y <= plat.y) {
          if (!f.grounded && f.vy < -5) {
            f.squashY = 0.78;
            this.audio.land(f.x);
          }
          f.y = plat.y;
          f.vy = 0;
          f.grounded = true;
          f.jumpsLeft = maxJumps;
          landed = true;
          break;
        }
      }
    }

    // Main stage floor & Blast Zone / Ring-Out handling
    const floorHalf = this.stage.floorHalfW;
    const overFloor = !m.hasRingOut || Math.abs(f.x) <= floorHalf + 0.2;
    if (!landed && overFloor && f.y <= 0 && f.vy <= 0 && prevY >= -0.6) {
      if (!f.grounded && f.vy < -5) {
        f.squashY = 0.78;
        this.audio.land(f.x);
      }
      f.y = 0;
      f.vy = 0;
      f.grounded = true;
      f.jumpsLeft = maxJumps;
      landed = true;
    }

    if (!landed && f.y > 0) {
      f.grounded = false;
    }

    // Smash / Ring-Out Blast Zones (left, right, bottom, or star-KO top!)
    if (m.hasRingOut) {
      if (f.y < -7.5 || Math.abs(f.x) > floorHalf + 8.5 || f.y > 16.5) {
        const killerId = this.lastHitBy.get(f.id);
        const killer = killerId ? this.getFighter(killerId) || null : null;
        this.applyKO(f, killer);
        return;
      }
    } else {
      // Closed arena walls
      if (f.x < -floorHalf) {
        f.x = -floorHalf;
        f.vx = m.hasWheelchairs ? Math.abs(f.vx) * 0.7 : 0;
      } else if (f.x > floorHalf) {
        f.x = floorHalf;
        f.vx = m.hasWheelchairs ? -Math.abs(f.vx) * 0.7 : 0;
      }
    }

    // Ragdoll spin decay (spins wildly in Pelea de Inválidos when hurt!)
    if (f.hurtTimer > 0 && m.hasWheelchairs) {
      f.ragdollSpin += f.vx * dt * 1.4;
    } else {
      f.ragdollSpin += (0 - f.ragdollSpin) * Math.min(1, dt * 10);
    }

    // Lava floor damage in Modo Infierno
    if (m.hasLava && this.lavaActive && f.y <= 0.15 && f.invulnTimer <= 0) {
      f.hp = Math.max(0, f.hp - 12);
      f.vy = 12;
      f.grounded = false;
      f.hurtTimer = 0.25;
      f.invulnTimer = 0.55;
      this.audio.lavaBurn();
      this.hooks.onHit(f, f, 12, true, '¡QUEMA! 🔥');
      if (f.hp <= 0) this.applyKO(f, null);
    }

    // Active melee hit window — true physical body contact (button-triggered only!)
    if (f.atkTimer > 0) {
      f.atkTimer -= dt;
      if (f.atkType === 'downB') {
        // Low Slide-Kick Dash contact -> LAUNCHES OPPONENT HIGH INTO THE SKY!
        if (!f.atkDidHit && f.atkTimer > 0.04) {
          const contactX = f.x + f.facing * 0.85;
          for (const other of this.fighters) {
            if (other.id === f.id || !other.alive || other.invulnTimer > 0) continue;
            if (m.hasTeams && other.team === f.team) continue;
            if (Math.abs(other.x - contactX) < 1.15 && Math.abs(other.y - f.y) < 1.25) {
              f.atkDidHit = true;
              const dmg = Math.round(def.stats.heavyDmg * 1.15);
              this.applyHit(f, other, dmg, true, '¡PA’L CIELO! 🚀');
              const pctBoost = m.isSmash ? other.damagePercent * 0.15 : 0;
              other.vx = f.facing * (3.2 + pctBoost * 0.25);
              other.vy = 21.5 + pctBoost * 0.85; // Sky-high vertical launcher!
              other.grounded = false;
              other.hurtTimer = 0.58;
              other.ragdollSpin = f.facing * 14;
              f.vx *= 0.35; // Slight hitstop recoil on the slider
              break;
            }
          }
        }
      } else {
        const isHeavy = f.atkType === 'heavy';
        const activeWin = isHeavy ? 0.22 : 0.12;
        if (!f.atkDidHit && f.atkTimer <= activeWin && f.atkType !== 'special' && f.atkType !== 'upB') {
          const contactX = f.x + f.facing * (isHeavy ? 0.95 : 0.80);
          for (const other of this.fighters) {
            if (other.id === f.id || !other.alive || other.invulnTimer > 0) continue;
            if (m.hasTeams && other.team === f.team) continue;
            const dy = other.y - f.y;
            const hitFront = Math.abs(other.x - contactX) < 0.92 && Math.abs(dy) < 1.25;
            const hitAbove = Math.abs(other.x - f.x) < 1.05 && dy >= 0.35 && dy < 1.85;
            if (hitFront || hitAbove) {
              f.atkDidHit = true;
              const base = isHeavy ? def.stats.heavyDmg : def.stats.fastDmg;
              this.applyHit(f, other, base, isHeavy, hitAbove && !hitFront ? '¡ARRIBA! ⬆️' : undefined);
              if (hitAbove && !hitFront) other.vy = Math.max(other.vy, 12.5);
              break;
            }
          }
        }
      }
      if (f.atkTimer <= 0) f.atkType = null;
    }

    // Determine animation state (rich 14-state animation machine!)
    if (!f.alive) f.anim = 'KO';
    else if (f.hurtTimer > 0) f.anim = 'Hurt';
    else if (f.atkTimer > 0) {
      f.anim =
        f.atkType === 'special' ? 'Special'
        : f.atkType === 'upB' ? 'UpB'
        : f.atkType === 'downB' ? 'DownB'
        : f.atkType === 'heavy' ? 'AttackHeavy'
        : 'AttackFast';
    } else if (f.blocking) f.anim = 'Block';
    else if (f.dashTimer > 0) f.anim = 'Dash';
    else if (f.tauntTimer > 0) f.anim = 'Victory';
    else if (!f.grounded) f.anim = f.vy > 0.5 ? 'Jump' : 'Fall';
    else if (Math.abs(f.vx) > 0.6) f.anim = 'Run';
    else f.anim = 'Idle';
  }

  private tryStartGrab(f: FighterState) {
    // Find nearest opponent within grab reach (bypasses Shield!)
    let target: FighterState | null = null;
    let bestD = 2.65;
    for (const o of this.fighters) {
      if (o.id === f.id || !o.alive || o.invulnTimer > 0 || o.grabbedById) continue;
      if (this.mode.hasTeams && o.team === f.team) continue;
      const d = Math.hypot(o.x - f.x, o.y - f.y);
      if (d < bestD) {
        bestD = d;
        target = o;
      }
    }
    if (!target) {
      f.atkType = 'fast';
      f.atkTimer = 0.16;
      f.atkCooldown = 0.40;
      f.atkDidHit = true;
      this.audio.swing(f.x);
      return;
    }

    // Lock into Smash-style Grab Hold (up to 2.4 seconds!)
    f.facing = target.x >= f.x ? 1 : -1;
    f.grabTargetId = target.id;
    f.grabTimer = 2.4;
    f.blocking = false;
    f.vx = 0;

    target.grabbedById = f.id;
    target.blocking = false;
    target.atkTimer = 0;
    target.weaponCharge = 0;
    target.weaponSwingTimer = 0;
    target.x = f.x + f.facing * 1.05;
    target.y = f.y + 0.55;
    target.vx = 0;
    target.vy = 0;

    this.audio.uiClick();
    this.hooks.onTaunt(f, '¡TE AGARRÉ! ✊');
  }

  private executeGrabThrow(f: FighterState, target: FighterState, throwOut: boolean, throwDir: 1 | -1) {
    f.grabTargetId = null;
    f.grabTimer = 0;
    f.facing = throwDir;
    f.atkType = 'heavy';
    f.atkTimer = 0.24;
    f.atkCooldown = 0.48;
    f.atkDidHit = true;

    target.grabbedById = null;
    target.blocking = false;
    target.hurtTimer = 0.52;
    target.grounded = false;

    const dmg = Math.round(14 * (f.beastTimer > 0 ? 1.5 : 1.0));
    this.lastHitBy.set(target.id, f.id);
    if (this.mode.isSmash) target.damagePercent = Math.min(999, target.damagePercent + dmg);
    else target.hp = Math.max(0, target.hp - dmg);

    const pctBoost = this.mode.isSmash ? target.damagePercent * 0.14 : 0;
    if (throwOut) {
      // Side throw: hurl FAR in stick direction!
      target.vx = throwDir * (19.5 + pctBoost * 1.15);
      target.vy = 9.0 + pctBoost * 0.35;
      target.ragdollSpin = throwDir * 14;
    } else {
      // Up throw (released LB): launch straight UP into the sky!
      target.vx = throwDir * 3.0;
      target.vy = 19.5 + pctBoost * 0.78;
      target.ragdollSpin = throwDir * 10;
    }

    f.sp = Math.min(100, f.sp + 16);
    this.audio.hitHeavy(target.x);
    this.hooks.onHit(f, target, dmg, true, throwOut ? '¡PA’ FUERA! 💪' : '¡PA’L CIELO! 🚀');
    if (!this.mode.isSmash && target.hp <= 0) this.applyKO(target, f);
  }

  private startDownBSlideKick(f: FighterState, speed: number) {
    f.atkType = 'downB';
    f.atkTimer = 0.38;
    f.atkCooldown = 0.56;
    f.atkDidHit = false;
    f.blocking = false;
    f.vx = f.facing * Math.max(15.5, speed * 1.95);
    if (f.grounded) f.vy = 0;
    f.squashY = 0.78;
    this.audio.dash(f.x);
  }

  public triggerUpB(f: FighterState) {
    const def = getCharacter(f.characterId);
    f.atkType = 'upB';
    f.atkTimer = 0.44;
    f.atkCooldown = 0.68;
    f.atkDidHit = true;
    f.squashY = 1.18;
    this.audio.special(f.x);

    // Unique per-character homing speed & color
    const homingColors: Record<CharacterId, string> = {
      emil: '#fde047',
      jariko: '#fb923c',
      chichi: '#ef4444',
      melo: '#facc15',
      boby: '#38bdf8',
      rana: '#4ade80',
      lola: '#f472b6',
      michi: '#c084fc'
    };
    const homingSpeeds: Record<CharacterId, number> = {
      emil: 13.5,
      jariko: 15.0,
      chichi: 14.2,
      melo: 11.8,
      boby: 13.2,
      rana: 12.6,
      lola: 12.8,
      michi: 16.0
    };

    this.projectiles.push({
      id: `p_${this.idSeq++}`,
      ownerId: f.id,
      characterId: f.characterId,
      team: f.team,
      kind: 'homing',
      homing: true,
      homingSpeed: homingSpeeds[f.characterId] || 13.5,
      x: f.x + f.facing * 0.65,
      y: f.y + 1.55,
      z: f.z,
      vx: f.facing * 5.2,
      vy: 8.8,
      radius: 0.72,
      dmg: Math.round(def.stats.heavyDmg * 1.1),
      knockback: 13,
      life: 2.8,
      maxLife: 2.8,
      color: homingColors[f.characterId] || def.accentColor
    });
  }

  private startMelee(f: FighterState, kind: 'fast' | 'heavy') {
    f.atkType = kind;
    f.atkDidHit = false;
    // Michi passive: ultra-fast combo recovery!
    const speedFactor = f.characterId === 'michi' ? 0.78 : 1.0;
    if (kind === 'fast') {
      f.atkTimer = 0.17 * speedFactor;
      f.atkCooldown = 0.24 * speedFactor;
    } else {
      f.atkTimer = 0.30 * speedFactor;
      f.atkCooldown = 0.44 * speedFactor;
    }
    // Forward lunge step so fist/foot physically makes body contact!
    f.vx += f.facing * (kind === 'heavy' ? 3.2 : 2.0);
    this.audio.swing(f.x);
  }

  public triggerSpecial(f: FighterState, remoteVisualOnly = false) {
    const def = getCharacter(f.characterId);
    const isSuper = f.sp >= 100;
    if (isSuper) f.sp = 0;
    f.specialCooldown = isSuper ? 1.8 : 2.3;
    f.atkType = 'special';
    f.atkTimer = 0.52;
    f.atkCooldown = 0.56;
    const dmgScale = isSuper ? 1.45 : 0.82;
    const sizeScale = isSuper ? 1.35 : 1.0;
    // Smash Bros Aerial Up-Recovery boost when firing Special in mid-air!
    if (!f.grounded && !remoteVisualOnly) {
      f.vy = Math.max(f.vy, 11.5);
    }
    this.audio.special(f.x);
    this.hooks.onSpecial(f);

    const spawnProj = (kind: ProjectileState['kind'], vx: number, vy: number, radius: number, dmg: number, life: number, color: string) => {
      this.projectiles.push({
        id: `p_${this.idSeq++}`,
        ownerId: remoteVisualOnly ? '__visual__' : f.id,
        characterId: f.characterId,
        team: f.team,
        kind,
        x: f.x + f.facing * 0.9,
        y: f.y + 1.0,
        z: f.z,
        vx,
        vy,
        radius: radius * sizeScale,
        dmg: Math.round(dmg * dmgScale),
        knockback: isSuper ? 18 : 13,
        life,
        maxLife: life,
        color
      });
    };

    switch (f.characterId) {
      case 'emil':
        spawnProj('cheese', f.facing * 12.5, 1.5, 0.85, def.stats.specialDmg, 2.2, '#fde047');
        break;
      case 'jariko':
        for (let i = 0; i < 4; i++) {
          spawnProj('feather', f.facing * (14 + i * 1.4), (i - 1.5) * 1.8, 0.55, def.stats.specialDmg, 1.4, '#fb923c');
        }
        if (!remoteVisualOnly) {
          f.vy = 8.5;
          f.vx = f.facing * 6;
          f.grounded = false;
        }
        break;
      case 'chichi':
        // Tornado AoE around Chichi
        spawnProj('shockwave', f.facing * 7, 0, 1.4, def.stats.specialDmg, 0.55, '#ef4444');
        spawnProj('shockwave', -f.facing * 7, 0, 1.4, def.stats.specialDmg, 0.55, '#facc15');
        break;
      case 'melo':
        // Unstoppable horn charge!
        if (!remoteVisualOnly) {
          f.vx = f.facing * 18;
          f.invulnTimer = 0.45;
        }
        spawnProj('shockwave', f.facing * 16, 0, 1.2, def.stats.specialDmg, 0.55, '#eab308');
        break;
      case 'boby':
        spawnProj('bone', f.facing * 13.5, 0.8, 0.75, def.stats.specialDmg, 2.0, '#f8fafc');
        break;
      case 'rana':
        spawnProj('tongue', f.facing * 17, 0, 0.7, def.stats.specialDmg, 1.3, '#f472b6');
        break;
      case 'lola':
        spawnProj('shockwave', f.facing * 11, 0, 1.35, def.stats.specialDmg, 1.2, '#10b981');
        spawnProj('shockwave', -f.facing * 11, 0, 1.35, def.stats.specialDmg, 1.2, '#10b981');
        break;
      case 'michi':
        if (!remoteVisualOnly) {
          f.vx = f.facing * 20;
          f.vy = 3.5;
        }
        spawnProj('slash', f.facing * 19, 0, 0.9, def.stats.specialDmg, 0.7, '#c084fc');
        break;
    }
  }

  public applyHit(attacker: FighterState, target: FighterState, baseDmg: number, heavy: boolean, customWord?: string, pullToward = false) {
    const tDef = getCharacter(target.characterId);
    const dir = target.x >= attacker.x ? 1 : -1;

    // Check Shield / Block & Perfect Parry!
    if (target.blocking && target.shieldHp > 4 && attacker.id !== target.id) {
      const isParry = target.blockHoldTime <= 0.18;
      if (isParry) {
        // PERFECT PARRY: 0 damage, push attacker back!
        target.sp = Math.min(100, target.sp + 22);
        attacker.vx = -dir * 9.5;
        attacker.hurtTimer = 0.28;
        this.audio.combo();
        this.hooks.onHit(attacker, target, 0, false, '¡PARRY! 🛡️');
        return;
      }
      // Standard block: absorb 80% damage & 85% knockback, drain shield
      const chip = Math.max(1, Math.round(baseDmg * 0.2));
      if (this.mode.isSmash) target.damagePercent = Math.min(999, target.damagePercent + chip);
      else target.hp = Math.max(1, target.hp - chip);
      target.shieldHp = Math.max(0, target.shieldHp - (heavy ? 32 : 16));
      target.vx = dir * (heavy ? 3.2 : 1.6);
      this.audio.uiClick();
      this.hooks.onHit(attacker, target, chip, false, target.shieldHp <= 0 ? '¡ESCUDO ROTO!' : '¡BLOQUEO! 🛡️');
      if (target.shieldHp <= 0) {
        target.blocking = false;
        target.hurtTimer = 0.7; // Shield break stun!
      }
      return;
    }

    attacker.comboCount++;
    attacker.comboTimer = 1.8;
    if (attacker.comboCount > attacker.maxCombo) attacker.maxCombo = attacker.comboCount;

    const comboMult = 1 + Math.min(attacker.comboCount - 1, 5) * 0.1;
    const beastDmgMult = attacker.beastTimer > 0 ? 1.6 : 1.0;
    const beastKbMult = attacker.beastTimer > 0 ? 1.45 : 1.0;
    const dmg = Math.round(baseDmg * comboMult * this.mode.damageMultiplier * beastDmgMult);

    this.lastHitBy.set(target.id, attacker.id);
    if (this.mode.isSmash) {
      target.damagePercent = Math.min(999, target.damagePercent + dmg);
    } else {
      target.hp = Math.max(0, target.hp - dmg);
    }

    target.hurtTimer = heavy ? 0.32 : 0.18;
    attacker.damageDealt += dmg;
    attacker.sp = Math.min(100, attacker.sp + (heavy ? 18 : 11));
    target.sp = Math.min(100, target.sp + (heavy ? 12 : 7));

    const dir2 = target.x >= attacker.x ? 1 : -1;
    if (pullToward) {
      // Rana's sticky tongue pulls target right in!
      target.vx = -dir2 * 13.5;
      target.vy = 6.2;
    } else if (this.mode.isSmash) {
      // Real Super Smash Bros knockback scaling with damagePercent!
      const baseKB = (heavy ? 9.5 : 5.2) * beastKbMult;
      const scaleKB = (target.damagePercent * (heavy ? 0.165 : 0.095)) * this.mode.knockbackMultiplier * beastKbMult;
      const totalKB = (baseKB + scaleKB) / tDef.stats.weight;
      target.vx = dir2 * totalKB;
      target.vy = ((heavy ? 6.5 : 3.5) + (target.damagePercent * (heavy ? 0.09 : 0.045))) * (attacker.beastTimer > 0 ? 1.2 : 1.0);
    } else {
      const kb = ((heavy ? 11.5 : 6.2) * this.mode.knockbackMultiplier * beastKbMult) / tDef.stats.weight;
      target.vx = dir2 * kb;
      target.vy = (heavy ? 8.8 : 4.2) * (this.mode.hasWheelchairs ? 1.15 : 1);
    }

    target.grounded = false;
    target.squashY = 0.75;

    if (this.mode.hasWheelchairs) {
      target.ragdollSpin = dir2 * 1.4;
      this.audio.wheelchairCrash(target.x);
    } else if (heavy) {
      this.audio.hitHeavy(target.x);
    } else {
      this.audio.hitFast(target.x);
    }
    if (attacker.comboCount >= 3) this.audio.combo();

    if (heavy && (attacker.isLocal || target.isLocal)) {
      const isKillSpark = (this.mode.isSmash && target.damagePercent >= 85) || (!this.mode.isSmash && target.hp <= 25);
      this.hitStopTimer = isKillSpark ? 0.13 : 0.045;
    }

    const pool = this.mode.hasWheelchairs ? INVALIDOS_WORDS : COMIC_WORDS;
    const word = customWord || pool[Math.floor(Math.random() * pool.length)];
    this.hooks.onHit(attacker, target, dmg, heavy, word);

    if (!this.mode.isSmash && target.hp <= 0) {
      this.applyKO(target, attacker);
    }
  }

  public applyKO(victim: FighterState, killer: FighterState | null) {
    if (!victim.alive) return;
    // Release any active grab cleanly so nobody stays stuck!
    if (victim.grabTargetId) {
      const held = this.getFighter(victim.grabTargetId);
      if (held) held.grabbedById = null;
      victim.grabTargetId = null;
      victim.grabTimer = 0;
    }
    if (victim.grabbedById) {
      const holder = this.getFighter(victim.grabbedById);
      if (holder && holder.grabTargetId === victim.id) {
        holder.grabTargetId = null;
        holder.grabTimer = 0;
      }
      victim.grabbedById = null;
    }

    victim.deaths++;
    if (killer && killer.id !== victim.id) {
      killer.koCount++;
    }
    this.audio.ko();
    this.hooks.onKO(victim, killer);

    // Stock respawn (Smash Bros, Modo Inválidos, or any multi-stock mode!)
    if (victim.stocks > 1) {
      victim.stocks--;
      victim.hp = victim.maxHp;
      victim.damagePercent = 0;
      victim.x = (Math.random() - 0.5) * 6;
      victim.y = 8.5;
      victim.vx = 0;
      victim.vy = 0;
      victim.ragdollSpin = 0;
      victim.weaponCharge = 0;
      victim.weaponSwingTimer = 0;
      victim.invulnTimer = 2.2;
      victim.hurtTimer = 0;
      victim.jumpsLeft = this.mode.hasWheelchairs ? 2 : (victim.characterId === 'jariko' ? 3 : 2);
      return;
    }

    victim.stocks = 0;
    victim.alive = false;
    victim.hp = 0;
    victim.anim = 'KO';
  }

  private updateProjectiles(dt: number, isOnline: boolean, isHost: boolean) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      p.life -= dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.homing) {
        // Seek nearest living opponent!
        let target: FighterState | null = null;
        let bestD = Infinity;
        for (const o of this.fighters) {
          if (o.id === p.ownerId || !o.alive) continue;
          if (this.mode.hasTeams && o.team === p.team) continue;
          const d = Math.hypot(o.x - p.x, (o.y + 0.9) - p.y);
          if (d < bestD) {
            bestD = d;
            target = o;
          }
        }
        if (target) {
          const dx = target.x - p.x;
          const dy = (target.y + 0.9) - p.y;
          const len = Math.hypot(dx, dy) || 1;
          const spd = p.homingSpeed || 13.5;
          const desiredVx = (dx / len) * spd;
          const desiredVy = (dy / len) * spd;
          const turn = Math.min(1, dt * 6.8);
          p.vx += (desiredVx - p.vx) * turn;
          p.vy += (desiredVy - p.vy) * turn;
          // Normalize velocity to maintain crisp chasing speed
          const curLen = Math.hypot(p.vx, p.vy) || 1;
          p.vx = (p.vx / curLen) * spd;
          p.vy = (p.vy / curLen) * spd;
        }
      }
      if (p.kind === 'cheese') p.vy -= 4.5 * dt;
      // Boby's boomerang bone curves back!
      if (p.kind === 'bone') {
        p.vx -= Math.sign(p.vx || 1) * 18 * dt;
      }

      if (p.life <= 0 || Math.abs(p.x) > ARENA_HALF_W + 6 || p.y < -4) {
        this.projectiles.splice(i, 1);
        continue;
      }

      if (p.ownerId === '__visual__') continue;
      const owner = this.getFighter(p.ownerId);
      if (!owner) {
        this.projectiles.splice(i, 1);
        continue;
      }

      const canHit = owner.isLocal || !isOnline || (owner.isBot && isHost);
      if (!canHit) continue;

      for (const t of this.fighters) {
        if (t.id === owner.id || !t.alive || t.invulnTimer > 0) continue;
        if (this.mode.hasTeams && t.team === p.team) continue;
        if (Math.abs(t.x - p.x) < p.radius + 0.65 && Math.abs((t.y + 0.9) - p.y) < p.radius + 0.9) {
          const isTongue = p.kind === 'tongue';
          const word = isTongue
            ? '¡PA’CÁ! 🐸'
            : p.kind === 'homing'
              ? `¡${getCharacter(p.characterId).homingName.toUpperCase()}!`
              : '¡ESPECIAL! ⚡';
          this.applyHit(owner, t, p.dmg, true, word, isTongue);
          if (p.kind !== 'bone' && p.kind !== 'shockwave') {
            this.projectiles.splice(i, 1);
          } else {
            t.invulnTimer = 0.25;
          }
          break;
        }
      }
    }
  }

  private updateInfernoHazards(dt: number) {
    // Periodic lava floor warning + eruption every 12s
    this.lavaCycle += dt;
    const prevActive = this.lavaActive;
    if (this.lavaCycle > 9 && this.lavaCycle <= 11) {
      this.lavaWarning = true;
      this.lavaActive = false;
    } else if (this.lavaCycle > 11 && this.lavaCycle <= 13.5) {
      this.lavaWarning = false;
      this.lavaActive = true;
    } else if (this.lavaCycle > 13.5) {
      this.lavaCycle = 0;
      this.lavaWarning = false;
      this.lavaActive = false;
    }
    if (prevActive !== this.lavaActive) {
      this.hooks.onLavaPulse(this.lavaActive);
    }

    // Falling meteors
    this.meteorCooldown -= dt;
    if (this.meteorCooldown <= 0) {
      this.meteorCooldown = 1.9 + Math.random() * 1.6;
      this.hazards.push({
        id: `h_${this.idSeq++}`,
        kind: 'meteor',
        x: (Math.random() - 0.5) * 22,
        y: 15,
        vx: (Math.random() - 0.5) * 2.5,
        vy: -13 - Math.random() * 4,
        radius: 0.9,
        life: 3.0,
        warningTimer: 0.4
      });
    }
  }

  public spawnMythicOrb() {
    this.hazards.push({
      id: `orb_${this.idSeq++}`,
      kind: 'mythic_orb',
      x: (Math.random() - 0.5) * 10,
      y: 3.4 + Math.random() * 2.2,
      vx: (Math.random() < 0.5 ? -1 : 1) * 2.2,
      vy: 0,
      radius: 1.0,
      life: 16.0,
      warningTimer: 0
    });
  }

  private updateHazards(dt: number, isOnline: boolean, isHost: boolean) {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.life -= dt;
      if (h.kind === 'mythic_orb') {
        h.x += h.vx * dt;
        h.y += Math.sin(h.life * 3.2) * 1.4 * dt;
        if (Math.abs(h.x) > this.stage.floorHalfW - 2) h.vx *= -1;
        let claimed = false;
        for (const f of this.fighters) {
          if (!f.alive) continue;
          if (Math.abs(f.x - h.x) < 1.5 && Math.abs((f.y + 1.0) - h.y) < 1.6) {
            f.beastTimer = 14.0;
            f.sp = 100;
            f.specialCooldown = 0;
            this.audio.special(f.x);
            this.hooks.onBeastEvolve(f);
            claimed = true;
            break;
          }
        }
        if (claimed || h.life <= 0) this.hazards.splice(i, 1);
        continue;
      }

      h.x += h.vx * dt;
      h.y += h.vy * dt;

      if (!isOnline || isHost) {
        for (const f of this.fighters) {
          if (!f.alive || f.invulnTimer > 0) continue;
          if (Math.abs(f.x - h.x) < h.radius + 0.65 && Math.abs((f.y + 0.9) - h.y) < h.radius + 0.9) {
            f.hp = Math.max(0, f.hp - 16);
            f.hurtTimer = 0.35;
            f.invulnTimer = 0.5;
            f.vy = 10;
            f.vx = (f.x >= h.x ? 1 : -1) * 9;
            f.grounded = false;
            this.audio.hitHeavy();
            this.hooks.onHit(f, f, 16, true, '¡METEORITO! ☄️');
            if (f.hp <= 0) this.applyKO(f, null);
          }
        }
      }

      if (h.y <= 0.2 || h.life <= 0) {
        this.hazards.splice(i, 1);
      }
    }
  }

  private computeBotInput(bot: FighterState, dt: number): FighterInput {
    let mem = this.aiMemory.get(bot.id);
    if (!mem) {
      mem = {
        timer: 0,
        input: { moveX: 0, moveY: 0, jump: false, jumpPressed: false, block: false, attackFast: false, attackHeavy: false, special: false, weapon: false, dash: false, grab: false, taunt: false }
      };
      this.aiMemory.set(bot.id, mem);
    }

    mem.timer -= dt;
    mem.input.jumpPressed = false;
    mem.input.block = false;
    mem.input.attackFast = false;
    mem.input.attackHeavy = false;
    mem.input.special = false;
    mem.input.dash = false;
    mem.input.taunt = false;

    if (mem.timer > 0) return mem.input;
    mem.timer = 0.14 + Math.random() * 0.18;

    // Training Mode Dummy behaviors!
    if (this.mode.isTraining) {
      if (this.trainingDummyMode === 'stand') {
        mem.input.moveX = 0;
        return mem.input;
      }
      if (this.trainingDummyMode === 'block') {
        mem.input.moveX = 0;
        mem.input.block = true;
        return mem.input;
      }
      if (this.trainingDummyMode === 'walk') {
        mem.input.moveX = Math.sin(bot.animTime * 1.2) > 0 ? 0.65 : -0.65;
        return mem.input;
      }
    }

    // Avoid Ring-Out edges first
    if (this.mode.hasRingOut && Math.abs(bot.x) > RINGOUT_HALF_W - 2.4) {
      mem.input.moveX = bot.x > 0 ? -1 : 1;
      if (bot.grounded || bot.jumpsLeft > 0) mem.input.jumpPressed = true;
      return mem.input;
    }

    // Jump when lava is active!
    if (this.mode.hasLava && (this.lavaWarning || this.lavaActive) && bot.grounded) {
      mem.input.jumpPressed = true;
    }

    // Find nearest living opponent
    let nearest: FighterState | null = null;
    let bestDist = Infinity;
    for (const o of this.fighters) {
      if (o.id === bot.id || !o.alive) continue;
      if (this.mode.hasTeams && o.team === bot.team) continue;
      const d = Math.abs(o.x - bot.x);
      if (d < bestDist) {
        bestDist = d;
        nearest = o;
      }
    }

    if (!nearest) {
      mem.input.moveX = 0;
      return mem.input;
    }

    const dx = nearest.x - bot.x;
    if (Math.abs(dx) > 1.7) {
      mem.input.moveX = dx > 0 ? 1 : -1;
    } else {
      mem.input.moveX = 0;
    }

    if (bot.specialCooldown <= 0 && Math.random() < 0.35) {
      bot.facing = dx >= 0 ? 1 : -1;
      mem.input.special = true;
    } else if (bestDist < 2.2) {
      bot.facing = dx >= 0 ? 1 : -1;
      if (nearest.atkTimer > 0 && Math.random() < 0.35) {
        mem.input.block = true;
      } else if (Math.random() < 0.6) {
        mem.input.attackFast = true;
      } else {
        mem.input.attackHeavy = true;
      }
    } else if (bestDist > 4 && Math.random() < 0.15) {
      mem.input.dash = true;
    }

    if (Math.random() < 0.14 && bot.grounded) {
      mem.input.jumpPressed = true;
    }
    return mem.input;
  }

  private checkVictoryCondition() {
    if (this.mode.isTraining) return;
    const alive = this.fighters.filter((f) => f.alive);
    if (this.mode.hasTeams) {
      const t1 = alive.filter((f) => f.team === 1);
      const t2 = alive.filter((f) => f.team === 2);
      if (t1.length === 0 || t2.length === 0) {
        this.finishMatch();
      }
      return;
    }
    if (alive.length <= 1 && this.fighters.length > 1) {
      this.finishMatch();
      return;
    }
    // In solo vs CPU matches, if the human player is completely eliminated, finish immediately instead of making them watch bots!
    const humans = this.fighters.filter((f) => !f.isBot);
    if (humans.length === 1 && !humans[0].alive) {
      this.finishMatch();
    }
  }

  public finishMatch() {
    if (!this.running) return;
    this.running = false;
    this.audio.win();

    const sorted = [...this.fighters].sort((a, b) => {
      if (a.alive !== b.alive) return a.alive ? -1 : 1;
      if (a.koCount !== b.koCount) return b.koCount - a.koCount;
      return b.hp - a.hp;
    });

    if (this.mode.hasTeams) {
      const t1Alive = this.fighters.filter((f) => f.team === 1 && f.alive).length;
      const t2Alive = this.fighters.filter((f) => f.team === 2 && f.alive).length;
      const t1KOs = this.fighters.filter((f) => f.team === 1).reduce((s, f) => s + f.koCount, 0);
      const t2KOs = this.fighters.filter((f) => f.team === 2).reduce((s, f) => s + f.koCount, 0);
      const winnerTeam = t1Alive !== t2Alive ? (t1Alive > t2Alive ? 1 : 2) : (t1KOs >= t2KOs ? 1 : 2);
      const title = winnerTeam === 1 ? '🔴 ¡EQUIPO ROJO GANA!' : '🔵 ¡EQUIPO AZUL GANA!';
      const phrase = '¡Trabajo en equipo a puro golpe en el patio dominicano!';
      this.hooks.onMatchEnd(title, phrase, sorted);
      return;
    }

    const champ = sorted[0];
    if (champ) {
      champ.anim = 'Victory';
      const def = getCharacter(champ.characterId);
      const phrase = def.winPhrases[Math.floor(Math.random() * def.winPhrases.length)];
      this.hooks.onMatchEnd(`🏆 ¡${champ.name} GANA!`, phrase, sorted);
    } else {
      this.hooks.onMatchEnd('¡EMPATE!', '¡Todos se fueron a comprar un frito!', sorted);
    }
  }
}
