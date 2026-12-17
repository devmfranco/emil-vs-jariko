export type CharacterId =
  | 'emil'
  | 'jariko'
  | 'chichi'
  | 'melo'
  | 'boby'
  | 'rana'
  | 'lola'
  | 'michi';

export type GameModeId =
  | 'smash'
  | 'entrenamiento'
  | 'clasico'
  | 'infierno'
  | 'invalidos'
  | 'equipos'
  | 'rey_patio';

export type ActionName =
  | 'moveLeft'
  | 'moveRight'
  | 'jump'
  | 'block'
  | 'attackFast'
  | 'attackHeavy'
  | 'special'
  | 'weapon'
  | 'grab'
  | 'taunt';

export type AnimState =
  | 'Idle'
  | 'Run'
  | 'Jump'
  | 'Fall'
  | 'Block'
  | 'Dash'
  | 'AttackFast'
  | 'AttackHeavy'
  | 'UpB'
  | 'DownB'
  | 'Special'
  | 'Hurt'
  | 'KO'
  | 'Victory';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  alias: string;
  emoji: string;
  color: string;
  accentColor: string;
  tagline: string;
  specialName: string;
  specialDesc: string;
  beastName: string;
  beastColor: string;
  weaponName: string;
  weaponCallout: string;
  homingName: string;
  winPhrases: string[];
  stats: {
    hp: number;
    speed: number;
    jump: number;
    weight: number;
    fastDmg: number;
    heavyDmg: number;
    specialDmg: number;
    reach: number;
  };
}

export interface GameModeDef {
  id: GameModeId;
  name: string;
  emoji: string;
  shortDesc: string;
  rulesDesc: string;
  badgeColor: string;
  roundSeconds: number;
  damageMultiplier: number;
  knockbackMultiplier: number;
  gravityMultiplier: number;
  speedMultiplier: number;
  jumpMultiplier: number;
  hasTeams: boolean;
  hasLava: boolean;
  hasMeteors: boolean;
  hasWheelchairs: boolean;
  hasRingOut: boolean;
  isSmash: boolean;
  isTraining?: boolean;
  stocks: number;
}

export interface FighterInput {
  moveX: number; // -1..1
  moveY: number; // -1..1 (+1 = Up, -1 = Down)
  jump: boolean;
  jumpPressed: boolean;
  block: boolean;
  attackFast: boolean;
  attackHeavy: boolean;
  special: boolean;
  weapon: boolean; // Hold R / RB / E to charge Dominican weapon smash!
  dash: boolean;
  grab: boolean;
  taunt: boolean;
}

export interface FighterState {
  id: string;
  name: string;
  characterId: CharacterId;
  isBot: boolean;
  isLocal: boolean;
  team: 0 | 1 | 2; // 0 = FFA, 1 = Red, 2 = Blue
  slotIndex: number;

  // Spatial (world coordinates: X = -14..14, Y = 0..15, Z = -1.2..1.2)
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  grounded: boolean;
  jumpsLeft: number;

  // Combat
  hp: number;
  maxHp: number;
  damagePercent: number; // Smash Bros mode: 0% -> 999%
  stocks: number;        // Smash Bros mode: lives remaining
  sp: number; // 0..100
  alive: boolean;
  koCount: number;
  deaths: number;
  damageDealt: number;
  maxCombo: number;
  comboCount: number;
  comboTimer: number;

  // Action timers
  atkType: 'fast' | 'heavy' | 'special' | 'upB' | 'downB' | null;
  atkTimer: number;
  atkCooldown: number;
  atkDidHit: boolean;
  hurtTimer: number;
  dashTimer: number;
  dashCooldown: number;
  tauntTimer: number;
  invulnTimer: number;
  ragdollSpin: number;
  blocking: boolean;
  shieldHp: number; // 0..100
  blockHoldTime: number;
  specialCooldown: number;
  weaponCharge: number;     // 0..1.1s while holding R/RB
  weaponSwingTimer: number; // >0 during heavy Dominican weapon swing
  weaponDidHit: boolean;
  grabTargetId: string | null; // Opponent currently held by LB grab
  grabTimer: number;           // Remaining hold time (up to 2.2s)
  grabbedById: string | null;  // Fighter currently holding this fighter
  beastTimer: number; // >0 when evolved into Mythological Beast!
  flipAngle: number;  // 360° flip on double-jump or spin specials

  // Visual state
  anim: AnimState;
  animTime: number;
  squashY: number;
}

export interface ProjectileState {
  id: string;
  ownerId: string;
  characterId: CharacterId;
  team: 0 | 1 | 2;
  kind: 'cheese' | 'feather' | 'bone' | 'tongue' | 'shockwave' | 'fireball' | 'slash' | 'homing';
  homing?: boolean;
  homingSpeed?: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  radius: number;
  dmg: number;
  knockback: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface HazardState {
  id: string;
  kind: 'meteor' | 'lava_geyser' | 'banana_peel' | 'mythic_orb';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  life: number;
  warningTimer: number;
}

export interface RoomPlayerInfo {
  id: string;
  name: string;
  characterId: CharacterId;
  team: 0 | 1 | 2;
  ready: boolean;
  isHost: boolean;
  isBot: boolean;
  slotIndex: number;
}

export interface RoomState {
  code: string;
  modeId: GameModeId;
  stageId: string;
  status: 'lobby' | 'playing' | 'victory';
  maxPlayers: number;
  players: RoomPlayerInfo[];
  hostId: string;
  botCount: number;
}
