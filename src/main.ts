import './style.css';
import { CHARACTERS, getCharacter, renameCharacter, resetCharacterNames } from './shared/characters';
import { GAME_MODES, getGameMode } from './shared/modes';
import { STAGES, StageId, getStage } from './shared/stages';
import { ActionName, CharacterId, FighterState, GameModeId, RoomPlayerInfo, RoomState } from './shared/types';
import { AudioManager } from './engine/AudioManager';
import { InputManager } from './engine/InputManager';
import { ModelManager } from './engine/ModelManager';
import { SceneManager } from './engine/SceneManager';
import { CombatEngine } from './engine/CombatEngine';
import { NetworkClient } from './engine/NetworkClient';

// =========================================================================
// DOM HELPERS & TOAST
// =========================================================================
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const toastEl = $('toast');
let toastTimer: number | undefined;
function showToast(msg: string) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2600);
}

// =========================================================================
// CORE MANAGERS
// =========================================================================
const audio = new AudioManager();
const input = new InputManager();
const models = new ModelManager();
const canvas = $<HTMLCanvasElement>('gameCanvas');
const sceneMgr = new SceneManager(canvas, models);

let appScreen: 'title' | 'lobby' | 'playing' | 'victory' = 'title';
let matchType: 'bots' | 'local2p' | 'online' = 'bots';
let selectedChar: CharacterId = 'emil';
let selectedMode: GameModeId = 'smash';
let selectedStage: StageId = 'patio';
let localPlayerId = 'local_p1';
let lastNetSend = 0;
let lastHostSync = 0;

const worldOverlay = $('world-overlay');
const nameplateEls = new Map<string, HTMLDivElement>();
const hudCardEls = new Map<string, HTMLDivElement>();

function spawnFloatingWord(x: number, y: number, z: number, text: string, color = '#fde047') {
  const proj = sceneMgr.projectToScreen(x, y + 1.8, z);
  if (!proj.visible) return;
  const el = document.createElement('div');
  el.className = 'float-word text-stroke';
  el.textContent = text;
  el.style.left = `${proj.sx}px`;
  el.style.top = `${proj.sy}px`;
  el.style.color = color;
  worldOverlay.appendChild(el);
  window.setTimeout(() => el.remove(), 860);
}

const superBannerEl = $('super-banner');
let superBannerTimer: number | undefined;
function showSuperBanner(text: string, accentColor: string) {
  superBannerEl.textContent = text;
  superBannerEl.style.background = accentColor;
  superBannerEl.classList.remove('hidden');
  // Restart CSS animation
  superBannerEl.style.animation = 'none';
  void superBannerEl.offsetWidth;
  superBannerEl.style.animation = '';
  window.clearTimeout(superBannerTimer);
  superBannerTimer = window.setTimeout(() => superBannerEl.classList.add('hidden'), 740);
}

const combat = new CombatEngine(audio, {
  onHit: (attacker, target, _dmg, heavy, word) => {
    const color = heavy ? '#fde047' : '#ffffff';
    sceneMgr.spawnParticles(target.x, target.y + 1.0, target.z, color, heavy ? 22 : 10, heavy ? 11 : 7);
    const isKillSpark = heavy && ((combat.mode.isSmash && target.damagePercent >= 85) || (!combat.mode.isSmash && target.hp <= 25));
    if (isKillSpark) {
      sceneMgr.spawnKillSpark(target.x, target.y + 1.0, target.z);
    } else if (heavy) {
      sceneMgr.spawnShockwave(target.x, target.y + 1.0, target.z, '#fde047', 2.8, 0);
    }
    // Shake target's Smash HUD damage card!
    const tCard = hudCardEls.get(target.id);
    if (tCard) {
      tCard.classList.remove('hit-pop');
      void tCard.offsetWidth;
      tCard.classList.add('hit-pop');
    }
    if (attacker.isLocal || target.isLocal) {
      sceneMgr.addTrauma(isKillSpark ? 0.85 : heavy ? 0.55 : 0.25);
      input.rumble(heavy ? 0.65 : 0.25, heavy ? 0.45 : 0.15, heavy ? 150 : 80);
    }
    spawnFloatingWord(target.x, target.y, target.z, isKillSpark ? '¡SMASH! ⚡' : word, isKillSpark ? '#ef4444' : heavy ? '#fde047' : '#fb923c');

    if (matchType === 'online' && attacker.id !== target.id && (attacker.isLocal || (attacker.isBot && net.isHost()))) {
      net.sendCombatEvent({
        kind: 'hit',
        attackerId: attacker.id,
        targetId: target.id,
        hp: target.hp,
        vx: target.vx,
        vy: target.vy,
        heavy,
        word
      });
    }
  },
  onSpecial: (fighter) => {
    const def = getCharacter(fighter.characterId);
    sceneMgr.spawnSpecialBurst(fighter);
    spawnFloatingWord(fighter.x, fighter.y + 0.5, fighter.z, `¡${def.specialName.toUpperCase()}!`, def.accentColor);
    if (fighter.isLocal) {
      showSuperBanner(`${def.emoji} ${fighter.name}: ¡${def.specialName.toUpperCase()}!`, def.accentColor);
      sceneMgr.addTrauma(0.5);
      input.rumble(0.65, 0.45, 190);
    }
    if (matchType === 'online' && (fighter.isLocal || (fighter.isBot && net.isHost()))) {
      net.sendCombatEvent({ kind: 'special', fighterId: fighter.id });
    }
  },
  onBeastEvolve: (fighter) => {
    const def = getCharacter(fighter.characterId);
    sceneMgr.spawnShockwave(fighter.x, fighter.y + 1.1, fighter.z, def.beastColor, 5.2, 0);
    sceneMgr.spawnShockwave(fighter.x, fighter.y + 1.1, fighter.z, '#facc15', 4.0, Math.PI / 2);
    sceneMgr.spawnParticles(fighter.x, fighter.y + 1.1, fighter.z, def.beastColor, 34, 14);
    sceneMgr.addTrauma(0.75);
    showSuperBanner(`🐉 ${fighter.name} → ¡${def.beastName}!`, def.beastColor);
    if (fighter.isLocal) input.rumble(0.9, 0.6, 260);
  },
  onIntroStep: (label) => {
    showSuperBanner(label, '#0b4da2');
    for (const f of combat.fighters) {
      if (f.y <= 0.1) sceneMgr.spawnSmokePuff(f.x, 0.2, f.z, 0.45);
    }
  },
  onKO: (victim, killer) => {
    const def = getCharacter(victim.characterId);
    sceneMgr.spawnBlastZoneBeam(victim.x, victim.y + 1.0, def.accentColor);
    sceneMgr.addTrauma(0.85);
    spawnFloatingWord(victim.x, victim.y + 0.3, victim.z, '¡K.O.! 💀', '#ef4444');
    if (matchType === 'online' && (net.isHost() || victim.isLocal)) {
      net.sendCombatEvent({ kind: 'ko', victimId: victim.id, killerId: killer?.id || null });
    }
  },
  onTaunt: (fighter, phrase) => {
    spawnFloatingWord(fighter.x, fighter.y + 0.5, fighter.z, phrase, '#7dd3fc');
    if (matchType === 'online' && fighter.isLocal) {
      net.sendCombatEvent({ kind: 'taunt', fighterId: fighter.id, phrase });
    }
  },
  onLavaPulse: (active) => {
    if (active) {
      sceneMgr.addTrauma(0.35);
      showToast('🔥 ¡EL PISO ESTÁ ARDIENDO! ¡SALTA!');
    }
  },
  onMatchEnd: (winnerTitle, winnerPhrase, sorted) => {
    if (matchType === 'online' && net.isHost()) {
      net.sendVictory({
        winnerTitle,
        winnerPhrase,
        board: sorted.map((f) => ({
          name: f.name,
          characterId: f.characterId,
          koCount: f.koCount,
          damageDealt: f.damageDealt,
          maxCombo: f.maxCombo,
          alive: f.alive
        }))
      });
    }
    showVictoryScreen(winnerTitle, winnerPhrase, sorted);
  }
});

// =========================================================================
// MULTIPLAYER NETWORK CLIENT
// =========================================================================
const net = new NetworkClient({
  onConnect: () => {
    $('online-status').textContent = 'Online listo (hasta 8 jugadores)';
  },
  onDisconnect: () => {
    $('online-status').textContent = 'Servidor offline (juega vs CPU o 2J local)';
  },
  onRoomUpdate: (room) => {
    renderLobby(room);
  },
  onMatchStart: (data) => {
    matchType = 'online';
    localPlayerId = net.myId;
    startMatchFlow(data.modeId, data.players, data.botCount, data.stageId || selectedStage);
  },
  onPlayerState: (st) => {
    const f = combat.getFighter(st.id);
    if (!f || f.isLocal) return;
    f.x += (st.x - f.x) * 0.55;
    f.y += (st.y - f.y) * 0.55;
    f.vx = st.vx ?? f.vx;
    f.vy = st.vy ?? f.vy;
    f.facing = st.facing || f.facing;
    f.anim = st.anim || f.anim;
    f.sp = st.sp ?? f.sp;
    f.blocking = !!st.blocking;
    f.shieldHp = st.shieldHp ?? f.shieldHp;
    f.ragdollSpin = st.ragdollSpin ?? f.ragdollSpin;
    f.weaponCharge = st.weaponCharge ?? 0;
    f.weaponSwingTimer = st.weaponSwingTimer ?? 0;
  },
  onCombatEvent: (ev) => {
    if (ev.kind === 'hit') {
      const target = combat.getFighter(ev.targetId);
      if (target) {
        target.hp = ev.hp;
        target.vx = ev.vx;
        target.vy = ev.vy;
        target.hurtTimer = ev.heavy ? 0.32 : 0.18;
        if (ev.heavy) audio.hitHeavy();
        else audio.hitFast();
        if (target.isLocal) {
          sceneMgr.addTrauma(ev.heavy ? 0.55 : 0.25);
          input.rumble(ev.heavy ? 0.6 : 0.25, 0.3, 120);
        }
        sceneMgr.spawnParticles(target.x, target.y + 1, target.z, '#fde047', 12, 8);
        spawnFloatingWord(target.x, target.y, target.z, ev.word || '¡ZAS!', '#ef4444');
      }
    } else if (ev.kind === 'special') {
      const f = combat.getFighter(ev.fighterId);
      if (f && !f.isLocal) combat.triggerSpecial(f, true);
    } else if (ev.kind === 'ko') {
      const v = combat.getFighter(ev.victimId);
      const k = ev.killerId ? combat.getFighter(ev.killerId) || null : null;
      if (v) combat.applyKO(v, k);
    } else if (ev.kind === 'taunt') {
      const f = combat.getFighter(ev.fighterId);
      if (f) spawnFloatingWord(f.x, f.y + 0.5, f.z, ev.phrase, '#7dd3fc');
    }
  },
  onWorldSync: (world) => {
    if (net.isHost()) return;
    combat.roundTimer = world.timer;
    combat.lavaWarning = world.lavaWarning;
    combat.lavaActive = world.lavaActive;
    combat.hazards = world.hazards || [];
    for (const b of world.bots || []) {
      const f = combat.getFighter(b.id);
      if (!f) continue;
      f.x += (b.x - f.x) * 0.55;
      f.y += (b.y - f.y) * 0.55;
      f.facing = b.facing;
      f.hp = b.hp;
      f.sp = b.sp;
      f.alive = b.alive;
      f.anim = b.anim;
      f.ragdollSpin = b.ragdollSpin || 0;
    }
  },
  onMatchVictory: (summary) => {
    combat.running = false;
    audio.win();
    showVictoryScreen(summary.winnerTitle, summary.winnerPhrase, summary.board);
  },
  onPlayerLeft: (id) => {
    const f = combat.getFighter(id);
    if (f) f.alive = false;
  }
});

// =========================================================================
// UI BUILDING: CHARACTERS, MODES, LOBBY, CONTROLS MODAL
// =========================================================================
function renderCharacterGrid(containerId: string, activeId: CharacterId, onPick: (id: CharacterId) => void) {
  const wrap = $(containerId);
  wrap.innerHTML = '';
  for (const c of CHARACTERS) {
    const btn = document.createElement('button');
    btn.className = `char-card ${c.id === activeId ? 'selected' : ''}`;
    btn.innerHTML = `
      <div class="char-card-top">
        <span class="char-swatch" style="background:${c.accentColor};">${c.emoji}</span>
        <div class="char-info">
          <div class="char-name">${c.name}</div>
          <div class="char-alias">${c.alias}</div>
        </div>
      </div>
    `;
    btn.onclick = () => {
      audio.uiClick();
      onPick(c.id);
    };
    wrap.appendChild(btn);
  }
}

function updateSelectedCharDesc() {
  const c = getCharacter(selectedChar);
  $('selected-char-desc').innerHTML =
    `<b>${c.name} (${c.alias})</b> — ${c.tagline} <b>Especial:</b> ${c.specialName} · <b>Arma (R):</b> ${c.weaponName}`;
}

function renderModeGrid() {
  const wrap = $('title-mode-grid');
  wrap.innerHTML = '';
  for (const m of GAME_MODES) {
    const btn = document.createElement('button');
    btn.className = `mode-card ${m.id === selectedMode ? 'selected' : ''}`;
    btn.innerHTML = `<div class="mode-emoji">${m.emoji}</div><div class="mode-name">${m.name}</div>`;
    btn.onclick = () => {
      audio.uiClick();
      selectedMode = m.id;
      if (m.hasLava) selectedStage = 'volcan';
      renderModeGrid();
      renderStageGrid();
      updateSelectedModeDesc();
      sceneMgr.buildArena(getGameMode(selectedMode), getStage(selectedStage));
    };
    wrap.appendChild(btn);
  }
}

function renderStageGrid() {
  const wrap = $('title-stage-grid');
  wrap.innerHTML = '';
  for (const st of STAGES) {
    const btn = document.createElement('button');
    btn.className = `mode-card ${st.id === selectedStage ? 'selected' : ''}`;
    btn.innerHTML = `<div class="mode-emoji">${st.emoji}</div><div class="mode-name">${st.name}</div>`;
    btn.title = st.desc;
    btn.onclick = () => {
      audio.uiClick();
      selectedStage = st.id;
      renderStageGrid();
      sceneMgr.buildArena(getGameMode(selectedMode), getStage(selectedStage));
    };
    wrap.appendChild(btn);
  }
}

function renderRenameModal() {
  const list = $('rename-list');
  list.innerHTML = '';
  for (const c of CHARACTERS) {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;align-items:center;background:#fffdf7;padding:6px 8px;border:2px solid #111;box-shadow:2px 2px 0 #111;';
    row.innerHTML = `
      <span class="char-swatch" style="background:${c.accentColor};">${c.emoji}</span>
      <input data-cid="${c.id}" data-field="name" class="text-input" value="${c.name}" maxlength="16" placeholder="Nombre" style="flex:1;min-width:90px;padding:5px 8px;font-size:13px;" />
      <input data-cid="${c.id}" data-field="alias" class="text-input" value="${c.alias}" maxlength="22" placeholder="Apodo" style="flex:1;min-width:110px;padding:5px 8px;font-size:13px;" />
    `;
    list.appendChild(row);
  }
}

function updateSelectedModeDesc() {
  const m = getGameMode(selectedMode);
  $('selected-mode-desc').innerHTML = `<b>${m.emoji} ${m.name}:</b> ${m.shortDesc} <span style="color:#93c5fd;">${m.rulesDesc}</span>`;
}

function populateLobbyModeSelect() {
  const sel = $<HTMLSelectElement>('lobby-mode-select');
  sel.innerHTML = '';
  for (const m of GAME_MODES) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = `${m.emoji} ${m.name}`;
    sel.appendChild(opt);
  }
}

function renderLobby(room: RoomState) {
  if (appScreen !== 'lobby' && room.status === 'lobby') {
    showScreen('lobby');
  }
  $('lobby-code-text').textContent = room.code;
  $('lobby-player-count').textContent = String(room.players.length);

  const list = $('lobby-players-list');
  list.innerHTML = '';
  for (const p of room.players) {
    const c = getCharacter(p.characterId);
    const teamTag = room.modeId === 'equipos'
      ? (p.team === 1 ? '<span style="color:#ef4444;">🔴 Rojo</span>' : '<span style="color:#3b82f6;">🔵 Azul</span>')
      : '';
    const div = document.createElement('div');
    div.className = 'lobby-slot';
    div.innerHTML = `
      <span>${c.emoji} ${p.name} ${p.isHost ? '👑' : ''}</span>
      <span style="color:#fde047;">${c.name} ${teamTag}</span>
    `;
    list.appendChild(div);
  }

  const me = room.players.find((p) => p.id === net.myId);
  renderCharacterGrid('lobby-char-grid', me?.characterId || selectedChar, (cid) => {
    selectedChar = cid;
    net.selectCharacter(cid);
  });

  const isHost = room.hostId === net.myId;
  $('lobby-host-controls').classList.toggle('hidden', !isHost);
  $('lobby-guest-wait').classList.toggle('hidden', isHost);

  const modeSel = $<HTMLSelectElement>('lobby-mode-select');
  modeSel.value = room.modeId;
  const botSel = $<HTMLSelectElement>('lobby-bot-select');
  botSel.value = String(room.botCount);
}

// =========================================================================
// CONSOLE GAMEPAD & KEYBOARD REMAP MODAL
// =========================================================================
const ACTION_LABELS: Record<ActionName, string> = {
  moveLeft: 'Mover izquierda (◀◀ = Flash)',
  moveRight: 'Mover derecha (▶▶ = Flash)',
  jump: 'Saltar (doble/triple salto)',
  block: 'Cubrirse / Escudo (Parry)',
  attackFast: 'Golpe rápido',
  attackHeavy: 'Golpe fuerte / Patada',
  special: 'Poder especial (único)',
  weapon: 'Objeto dominicano cargado (R / RB)',
  grab: 'Agarrar y lanzar (LB / Shift)',
  taunt: 'Burla / Bocina (RT / T)'
};

function renderRemapModal() {
  const grid = $('remap-grid');
  grid.innerHTML = `
    <div style="color:#94a3b8;font-size:11px;">ACCIÓN</div>
    <div style="color:#94a3b8;font-size:11px;text-align:center;">TECLADO (PC)</div>
    <div style="color:#94a3b8;font-size:11px;text-align:center;">MANDO (${input.gamepadBrand.toUpperCase()})</div>
  `;

  (Object.keys(ACTION_LABELS) as ActionName[]).forEach((act) => {
    const lbl = document.createElement('div');
    lbl.textContent = ACTION_LABELS[act];

    const kbBtn = document.createElement('button');
    kbBtn.className = 'bind-btn';
    kbBtn.textContent = input.getKeyLabel(input.bindings.keyboard[act]);
    kbBtn.onclick = () => {
      kbBtn.classList.add('listening');
      kbBtn.textContent = 'Pulsa tecla...';
      input.startCapture(act, 'keyboard', () => renderRemapModal());
    };

    const gpBtn = document.createElement('button');
    gpBtn.className = 'bind-btn';
    gpBtn.textContent = input.getGamepadButtonLabel(input.bindings.gamepad[act]);
    gpBtn.onclick = () => {
      gpBtn.classList.add('listening');
      gpBtn.textContent = 'Pulsa botón...';
      input.startCapture(act, 'gamepad', () => renderRemapModal());
    };

    grid.append(lbl, kbBtn, gpBtn);
  });

  const padInfo = $('modal-pad-info');
  if (input.connectedGamepadName) {
    padInfo.innerHTML = `🟢 <b>Mando conectado (${input.gamepadBrand.toUpperCase()}):</b> ${input.connectedGamepadName}`;
  } else {
    padInfo.textContent = 'Conecta un mando Xbox, PlayStation (DualShock/DualSense) o Nintendo Switch por USB o Bluetooth. También puedes usar el stick izquierdo para moverte.';
  }

  ($<HTMLInputElement>('deadzone-slider')).value = String(Math.round(input.bindings.deadzone * 100));
  $('deadzone-val').textContent = `${Math.round(input.bindings.deadzone * 100)}%`;
}

function updateGamepadStatusBadges() {
  const titleBadge = $('gamepad-status');
  const hudBadge = $('hud-pad-badge');
  if (input.connectedGamepadName) {
    const label = `🎮 ${input.gamepadBrand.toUpperCase()} listo`;
    titleBadge.textContent = label;
    hudBadge.textContent = label;
    hudBadge.classList.remove('hidden');
  } else {
    titleBadge.textContent = '🎮 Mando: conecta Xbox, PS o Switch';
    hudBadge.classList.add('hidden');
  }
}

input.setDeviceChangeListener(() => {
  updateGamepadStatusBadges();
  if (!$('controls-modal').classList.contains('hidden')) renderRemapModal();
});

// =========================================================================
// MATCH FLOW & HUD
// =========================================================================
function showScreen(screen: 'title' | 'lobby' | 'playing' | 'victory') {
  appScreen = screen;
  document.body.classList.toggle('in-match', screen === 'playing');
  $('title-screen').classList.toggle('hidden', screen !== 'title');
  $('lobby-screen').classList.toggle('hidden', screen !== 'lobby');
  $('victory-screen').classList.toggle('hidden', screen !== 'victory');
  $('hud').classList.toggle('hidden', screen !== 'playing');
  $('training-bar').classList.toggle('hidden', screen !== 'playing' || !combat.mode.isTraining);

  const isTouchDevice = 'ontouchstart' in window || navigator.maxTouchPoints > 0 || window.innerWidth <= 920;
  $('touch-overlay').classList.toggle('hidden', screen !== 'playing' || !isTouchDevice);

  // Auto-enter true fullscreen + landscape lock on mobile when starting a match!
  if (screen === 'playing' && isTouchDevice && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().then(() => {
      const orient = window.screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      orient?.lock?.('landscape').catch(() => {});
    }).catch(() => {});
  }
  window.setTimeout(() => sceneMgr.resize(), 40);
}

function buildMatchHUD() {
  const hudWrap = $('hud-fighters');
  hudWrap.innerHTML = '';
  hudCardEls.clear();
  worldOverlay.innerHTML = '';
  nameplateEls.clear();

  const m = combat.mode;
  $('hud-mode-badge').textContent = `${m.emoji} ${m.name}`;
  if (matchType === 'online' && net.currentRoom) {
    $('hud-room-badge').textContent = `SALA ${net.currentRoom.code}`;
    $('hud-room-badge').classList.remove('hidden');
  } else {
    $('hud-room-badge').classList.add('hidden');
  }

  for (const f of combat.fighters) {
    const def = getCharacter(f.characterId);
    // Top HUD mini card
    const card = document.createElement('div');
    card.className = `hud-card ${f.isLocal ? 'me' : ''} ${f.team === 1 ? 'team1' : f.team === 2 ? 'team2' : ''}`;
    card.innerHTML = `
      <div class="hud-card-row">
        <span>${def.emoji} ${f.name}</span>
        <span class="hp-txt">${f.hp}</span>
      </div>
      <div class="bar-bg"><div class="bar-hp" style="width:100%"></div></div>
      <div class="bar-sp-bg"><div class="bar-sp" style="width:20%"></div></div>
    `;
    hudWrap.appendChild(card);
    hudCardEls.set(f.id, card);

    // 3D floating nameplate
    const np = document.createElement('div');
    np.className = 'nameplate';
    const tagColor = f.team === 1 ? '#f87171' : f.team === 2 ? '#60a5fa' : f.isLocal ? '#fde047' : '#ffffff';
    np.innerHTML = `
      <div class="nameplate-tag" style="color:${tagColor};">${def.emoji} ${f.name}</div>
      <div class="nameplate-hp"><div class="nameplate-hp-fill" style="width:100%"></div></div>
    `;
    worldOverlay.appendChild(np);
    nameplateEls.set(f.id, np);
  }
}

function updateMatchHUD() {
  $('timer-box').textContent = combat.mode.isTraining ? '∞' : String(Math.max(0, Math.ceil(combat.roundTimer)));

  const lavaBanner = $('lava-banner');
  if (combat.mode.hasLava && (combat.lavaWarning || combat.lavaActive)) {
    lavaBanner.classList.remove('hidden');
    lavaBanner.textContent = combat.lavaActive
      ? '🔥 ¡EL PISO ES LAVA! ¡SALTA! 🔥'
      : '⚠️ ¡CUIDADO! ¡LA LAVA SUBE EN 2s! ⚠️';
  } else {
    lavaBanner.classList.add('hidden');
  }

  for (const f of combat.fighters) {
    const isSmash = combat.mode.isSmash;
    const pct = Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100));
    const card = hudCardEls.get(f.id);
    if (card) {
      card.classList.toggle('dead', !f.alive);
      const hpTxt = card.querySelector('.hp-txt') as HTMLElement;
      const hpBar = card.querySelector('.bar-hp') as HTMLElement;
      const spBar = card.querySelector('.bar-sp') as HTMLElement;
      if (isSmash) {
        const dmgColor = f.damagePercent >= 150 ? '#ef4444' : f.damagePercent >= 90 ? '#fb923c' : f.damagePercent >= 45 ? '#fde047' : '#ffffff';
        hpTxt.innerHTML = f.alive
          ? `<span style="color:${dmgColor};font-size:13px;">${Math.floor(f.damagePercent)}%</span> ${'❤️'.repeat(Math.max(0, f.stocks))}`
          : '💀';
        hpBar.style.width = `${Math.min(100, (f.damagePercent / 200) * 100)}%`;
        hpBar.style.background = dmgColor;
      } else {
        hpTxt.textContent = f.alive ? `${Math.ceil(f.hp)}` : '💀';
        hpBar.style.width = `${pct}%`;
        hpBar.style.background = pct < 30 ? '#ef4444' : pct < 60 ? '#facc15' : '#22c55e';
      }
      spBar.style.width = `${Math.min(100, f.sp)}%`;
    }

    const np = nameplateEls.get(f.id);
    if (np) {
      if (!f.alive) {
        np.style.display = 'none';
      } else {
        const proj = sceneMgr.projectToScreen(f.x, f.y + (combat.mode.hasWheelchairs ? 2.4 : 2.1), f.z);
        np.style.display = proj.visible ? 'block' : 'none';
        np.style.left = `${proj.sx}px`;
        np.style.top = `${proj.sy}px`;
        const fill = np.querySelector('.nameplate-hp-fill') as HTMLElement;
        if (isSmash) {
          fill.style.width = `${Math.min(100, (f.damagePercent / 200) * 100)}%`;
          fill.style.background = f.damagePercent >= 120 ? '#ef4444' : '#fde047';
        } else {
          fill.style.width = `${pct}%`;
          fill.style.background = pct < 30 ? '#ef4444' : '#22c55e';
        }
      }
    }

    if (f.isLocal) {
      $('btn-touch-sp').classList.toggle('ready', f.sp >= 100);
    }
  }
}

function startMatchFlow(modeId: GameModeId, players: RoomPlayerInfo[], botCount: number, stageId: StageId = selectedStage) {
  const mode = getGameMode(modeId);
  const effectiveStage = mode.hasLava ? getStage('volcan') : getStage(stageId);
  sceneMgr.clearDynamicVisuals();
  sceneMgr.buildArena(mode, effectiveStage);
  combat.startMatch(modeId, players, botCount, localPlayerId, effectiveStage.id);
  input.clearBuffers();
  showScreen('playing');
  buildMatchHUD();
  audio.startMusic(modeId);
  spawnFloatingWord(0, 1.5, 0, mode.isSmash ? '¡SMASH! 💥' : '¡A PELEAR! 🥊', '#fde047');
}

function showVictoryScreen(winnerTitle: string, winnerPhrase: string, board: Array<Pick<FighterState, 'name' | 'characterId' | 'koCount' | 'damageDealt' | 'maxCombo' | 'alive'>>) {
  $('winner-title').textContent = winnerTitle;
  $('winner-phrase').textContent = winnerPhrase;
  const tbody = $('victory-scoreboard');
  tbody.innerHTML = '';
  board.forEach((f, idx) => {
    const def = getCharacter(f.characterId);
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : idx + 1}</td>
      <td>${def.emoji} ${f.name}</td>
      <td>${f.koCount}</td>
      <td>${f.damageDealt}</td>
      <td>${f.maxCombo}x</td>
    `;
    tbody.appendChild(tr);
  });
  showScreen('victory');
}

// =========================================================================
// FLOATING MOBILE CONTROLS: VIRTUAL ANALOG JOYSTICK + ABXY DIAMOND
// =========================================================================
const touchOverlay = $('touch-overlay');
const joyZone = $('joystick-zone');
const joyKnob = $('joystick-knob');
let joyTouchId: number | string | null = null;
let joyMoveX = 0;
let joyMoveY = 0;
let joyJump = false;

function updateJoystickFromPoint(clientX: number, clientY: number) {
  const rect = joyZone.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  joyKnob.style.transform = `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  const normX = dx / maxR;
  const normY = dy / maxR;
  joyMoveX = Math.abs(normX) < 0.16 ? 0 : normX;
  joyMoveY = Math.abs(normY) < 0.16 ? 0 : -normY; // +1 = UP, -1 = DOWN
  joyJump = normY < -0.75;
  syncTouchButtons();
}

function resetJoystick() {
  joyTouchId = null;
  joyMoveX = 0;
  joyMoveY = 0;
  joyJump = false;
  joyKnob.style.transform = 'translate(0px, 0px)';
  joyZone.classList.remove('active');
  syncTouchButtons();
}

joyZone.addEventListener('touchstart', (e) => {
  e.preventDefault();
  if (joyTouchId !== null) return;
  const t = e.changedTouches[0];
  if (!t) return;
  joyTouchId = t.identifier;
  joyZone.classList.add('active');
  updateJoystickFromPoint(t.clientX, t.clientY);
}, { passive: false });

joyZone.addEventListener('touchmove', (e) => {
  e.preventDefault();
  for (const t of Array.from(e.changedTouches)) {
    if (t.identifier === joyTouchId) {
      updateJoystickFromPoint(t.clientX, t.clientY);
      break;
    }
  }
}, { passive: false });

const onJoyTouchEnd = (e: TouchEvent) => {
  e.preventDefault();
  for (const t of Array.from(e.changedTouches)) {
    if (t.identifier === joyTouchId) {
      resetJoystick();
      break;
    }
  }
};
joyZone.addEventListener('touchend', onJoyTouchEnd, { passive: false });
joyZone.addEventListener('touchcancel', onJoyTouchEnd, { passive: false });

// Also allow mouse drag on joystick for PC testing
joyZone.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'touch') return;
  joyTouchId = 'mouse';
  joyZone.setPointerCapture(e.pointerId);
  joyZone.classList.add('active');
  updateJoystickFromPoint(e.clientX, e.clientY);
});
joyZone.addEventListener('pointermove', (e) => {
  if (joyTouchId !== 'mouse') return;
  updateJoystickFromPoint(e.clientX, e.clientY);
});
joyZone.addEventListener('pointerup', () => {
  if (joyTouchId === 'mouse') resetJoystick();
});

const touchPointerMap = new Map<string, string>();
function syncTouchButtons() {
  const active = new Set(touchPointerMap.values());
  input.setTouchMoveX(joyMoveX);
  input.setTouchMoveY(joyMoveY);
  input.setTouchButton('jump', active.has('jump') || (joyJump && !active.has('attackHeavy')));
  input.setTouchButton('block', active.has('block'));
  input.setTouchButton('attackFast', active.has('attackFast'));
  input.setTouchButton('attackHeavy', active.has('attackHeavy'));
  input.setTouchButton('special', active.has('special'));
  input.setTouchButton('weapon', active.has('weapon'));
  input.setTouchButton('grab', active.has('grab'));

  document.querySelectorAll<HTMLElement>('.t-btn').forEach((btn) => {
    btn.classList.toggle('active', active.has(btn.dataset.act || ''));
  });
}

document.querySelectorAll<HTMLElement>('.t-btn').forEach((btn) => {
  const act = btn.dataset.act || '';
  const down = (e: Event) => {
    e.preventDefault();
    const te = e as TouchEvent;
    const pe = e as PointerEvent;
    if (te.changedTouches) {
      for (const t of Array.from(te.changedTouches)) touchPointerMap.set('t' + t.identifier, act);
    } else {
      touchPointerMap.set('p' + (pe.pointerId ?? 'm'), act);
    }
    syncTouchButtons();
  };
  const up = (e: Event) => {
    e.preventDefault();
    const te = e as TouchEvent;
    const pe = e as PointerEvent;
    if (te.changedTouches) {
      for (const t of Array.from(te.changedTouches)) touchPointerMap.delete('t' + t.identifier);
    } else {
      touchPointerMap.delete('p' + (pe.pointerId ?? 'm'));
    }
    syncTouchButtons();
  };
  btn.addEventListener('touchstart', down, { passive: false });
  btn.addEventListener('touchend', up, { passive: false });
  btn.addEventListener('touchcancel', up, { passive: false });
  btn.addEventListener('pointerdown', down);
  btn.addEventListener('pointerup', up);
  btn.addEventListener('pointercancel', up);
  btn.addEventListener('pointerleave', up);
});

// =========================================================================
// BUTTON EVENTS
// =========================================================================
function getPlayerName(): string {
  return ($<HTMLInputElement>('player-name-input').value.trim() || getCharacter(selectedChar).name).slice(0, 16);
}

$('btn-play-bots').onclick = () => {
  matchType = 'bots';
  localPlayerId = 'local_p1';
  const mode = getGameMode(selectedMode);
  const botCount = mode.isTraining ? 1 : (Number($<HTMLSelectElement>('bot-count-select').value) || 3);
  const players: RoomPlayerInfo[] = [{
    id: localPlayerId,
    name: getPlayerName(),
    characterId: selectedChar,
    team: selectedMode === 'equipos' ? 1 : 0,
    ready: true,
    isHost: true,
    isBot: false,
    slotIndex: 0
  }];
  startMatchFlow(selectedMode, players, botCount);
};

// Training Mode Live Controls
$<HTMLSelectElement>('training-dummy-sel').onchange = (e) => {
  combat.trainingDummyMode = (e.target as HTMLSelectElement).value as 'stand' | 'walk' | 'attack' | 'block';
  showToast(`Dummy: ${combat.trainingDummyMode}`);
};
$('btn-train-orb').onclick = () => {
  combat.spawnMythicOrb();
  audio.uiClick();
  showToast('🐉 ¡Orbe Mitológico invocado! ¡Agárralo para evolucionar!');
};
$('btn-train-sp').onclick = () => {
  const me = combat.getFighter(localPlayerId);
  if (me) { me.sp = 100; me.specialCooldown = 0; }
  audio.combo();
  showToast('⚡ Especial cargado al 100%');
};
$('btn-train-reset').onclick = () => {
  for (const f of combat.fighters) {
    f.damagePercent = 0;
    f.hp = f.maxHp;
    f.x = f.isLocal ? -4 : 4;
    f.y = 0;
    f.vx = 0;
    f.vy = 0;
  }
  audio.uiClick();
};

$('btn-local-2p').onclick = () => {
  matchType = 'local2p';
  localPlayerId = 'local_p1';
  const p2Char: CharacterId = selectedChar === 'jariko' ? 'emil' : 'jariko';
  const players: RoomPlayerInfo[] = [
    { id: 'local_p1', name: getPlayerName(), characterId: selectedChar, team: 1, ready: true, isHost: true, isBot: false, slotIndex: 0 },
    { id: 'local_p2', name: `${getCharacter(p2Char).name} (J2)`, characterId: p2Char, team: 2, ready: true, isHost: false, isBot: false, slotIndex: 1 }
  ];
  startMatchFlow(selectedMode, players, 0);
  showToast('J1: A/D/W/F/G/H + Mando • J2: ◀/▶/▲/J/K/L');
};

$('btn-create-room').onclick = async () => {
  const res = await net.createRoom(getPlayerName(), selectedChar, selectedMode, selectedStage);
  if (!res.ok) {
    showToast(res.error || 'No se pudo crear la sala');
    return;
  }
  showScreen('lobby');
  showToast(`Sala ${res.code} creada • Comparte el código hasta con 7 amigos`);
};

$('btn-join-room').onclick = async () => {
  const code = $<HTMLInputElement>('room-code-input').value.trim().toUpperCase();
  if (code.length < 4) {
    showToast('Escribe el código de 4 caracteres.');
    return;
  }
  const res = await net.joinRoom(code, getPlayerName());
  if (!res.ok) {
    showToast(res.error || 'No se pudo unir');
    return;
  }
  showScreen('lobby');
};

$('btn-copy-code').onclick = () => {
  const code = net.currentRoom?.code;
  if (!code) return;
  const msg = `¡Entra a pelear conmigo en Emil vs Jariko 3D (hasta 8 jugadores)! 🐀⚔️🐦 Código: ${code}`;
  navigator.clipboard?.writeText(msg).then(
    () => showToast(`📋 ¡Copiado! Mándalo por WhatsApp: ${code}`),
    () => showToast(`Código: ${code}`)
  );
};

$('btn-leave-lobby').onclick = () => {
  net.leaveRoom();
  showScreen('title');
};

$<HTMLSelectElement>('lobby-mode-select').onchange = (e) => {
  const val = (e.target as HTMLSelectElement).value as GameModeId;
  net.updateRoomConfig({ modeId: val });
};

$<HTMLSelectElement>('lobby-bot-select').onchange = (e) => {
  const val = Number((e.target as HTMLSelectElement).value) || 0;
  net.updateRoomConfig({ botCount: val });
};

$('btn-start-online').onclick = () => net.startMatch();

$('btn-rematch').onclick = () => {
  if (matchType === 'online') {
    if (net.isHost()) net.startMatch();
    else showToast('Esperando a que el anfitrión inicie la revancha...');
  } else if (matchType === 'local2p') {
    $('btn-local-2p').click();
  } else {
    $('btn-play-bots').click();
  }
};

let isPaused = false;
function setPaused(paused: boolean) {
  if (appScreen !== 'playing') {
    isPaused = false;
    $('pause-modal').classList.add('hidden');
    return;
  }
  isPaused = paused;
  $('pause-modal').classList.toggle('hidden', !isPaused);
  $('pause-online-note').classList.toggle('hidden', matchType !== 'online');
  audio.uiClick();
}

function exitToMenu() {
  isPaused = false;
  $('pause-modal').classList.add('hidden');
  combat.running = false;
  audio.stopMusic();
  if (matchType === 'online') {
    net.leaveRoom();
  }
  showScreen('title');
}

$('btn-victory-menu').onclick = exitToMenu;
$('btn-menu-hud').onclick = exitToMenu;
$('btn-pause-hud').onclick = () => setPaused(!isPaused);
$('btn-pause-resume').onclick = () => setPaused(false);
$('btn-pause-controls').onclick = () => openControls();
$('btn-pause-restart').onclick = () => {
  setPaused(false);
  $('btn-rematch').click();
};
$('btn-pause-menu').onclick = exitToMenu;

$('btn-toggle-touch').onclick = () => {
  touchOverlay.classList.toggle('hidden');
};

$('btn-fullscreen-hud').onclick = () => {
  if (!document.fullscreenElement) {
    document.documentElement.requestFullscreen?.().catch(() => {});
  } else {
    document.exitFullscreen?.().catch(() => {});
  }
};

// Touch Scale & Opacity customization (saved in localStorage)
const TOUCH_PREFS_KEY = 'emil_vs_jariko_touch_prefs_v1';
const loadTouchPrefs = () => {
  try {
    const raw = localStorage.getItem(TOUCH_PREFS_KEY);
    if (raw) return JSON.parse(raw) as { scale: number; opacity: number };
  } catch { /* ignore */ }
  return { scale: 100, opacity: 68 };
};
const applyTouchPrefs = (scalePct: number, opacityPct: number) => {
  touchOverlay.style.setProperty('--touch-scale', String(scalePct / 100));
  touchOverlay.style.setProperty('--touch-opacity', String(opacityPct / 100));
  ($<HTMLInputElement>('touch-scale-slider')).value = String(scalePct);
  $('touch-scale-val').textContent = `${scalePct}%`;
  ($<HTMLInputElement>('touch-opacity-slider')).value = String(opacityPct);
  $('touch-opacity-val').textContent = `${opacityPct}%`;
  try {
    localStorage.setItem(TOUCH_PREFS_KEY, JSON.stringify({ scale: scalePct, opacity: opacityPct }));
  } catch { /* ignore */ }
};
const initTouchPrefs = loadTouchPrefs();
applyTouchPrefs(initTouchPrefs.scale, initTouchPrefs.opacity);
$<HTMLInputElement>('touch-scale-slider').oninput = (e) => {
  const sc = Number((e.target as HTMLInputElement).value);
  const op = Number(($<HTMLInputElement>('touch-opacity-slider')).value);
  applyTouchPrefs(sc, op);
};
$<HTMLInputElement>('touch-opacity-slider').oninput = (e) => {
  const sc = Number(($<HTMLInputElement>('touch-scale-slider')).value);
  const op = Number((e.target as HTMLInputElement).value);
  applyTouchPrefs(sc, op);
};

function syncMuteButtons() {
  const m = audio.isMuted();
  $('btn-mute-title').textContent = m ? 'Sonido: OFF' : 'Sonido: ON';
  $('btn-mute-hud').textContent = m ? '🔇' : '🔊';
}
$('btn-mute-title').onclick = () => { audio.toggleMute(); syncMuteButtons(); };
$('btn-mute-hud').onclick = () => { audio.toggleMute(); syncMuteButtons(); };

// Controls modal buttons
const openControls = () => {
  renderRemapModal();
  $('controls-modal').classList.remove('hidden');
};
const closeControls = () => {
  input.cancelCapture();
  $('controls-modal').classList.add('hidden');
};
$('btn-open-controls').onclick = openControls;
$('btn-controls-hud').onclick = openControls;
$('btn-close-controls').onclick = closeControls;
$('btn-save-controls').onclick = closeControls;
$('btn-reset-bindings').onclick = () => {
  input.resetDefaults();
  renderRemapModal();
  showToast('Controles restaurados por defecto');
};

$<HTMLInputElement>('deadzone-slider').oninput = (e) => {
  const pct = Number((e.target as HTMLInputElement).value);
  input.bindings.deadzone = pct / 100;
  input.saveBindings();
  $('deadzone-val').textContent = `${pct}%`;
};

$<HTMLInputElement>('shake-slider').oninput = (e) => {
  const pct = Number((e.target as HTMLInputElement).value);
  sceneMgr.shakeStrength = pct / 100;
  $('shake-val').textContent = `${pct}%`;
};

// Audio mixer sliders (Master / SFX / Music)
const syncAudioSliders = () => {
  const m = Math.round(audio.settings.master * 100);
  const s = Math.round(audio.settings.sfx * 100);
  const mu = Math.round(audio.settings.music * 100);
  ($<HTMLInputElement>('vol-master-slider')).value = String(m);
  $('vol-master-val').textContent = `${m}%`;
  ($<HTMLInputElement>('vol-sfx-slider')).value = String(s);
  $('vol-sfx-val').textContent = `${s}%`;
  ($<HTMLInputElement>('vol-music-slider')).value = String(mu);
  $('vol-music-val').textContent = `${mu}%`;
};
syncAudioSliders();
$<HTMLInputElement>('vol-master-slider').oninput = (e) => {
  const pct = Number((e.target as HTMLInputElement).value);
  audio.setVolume('master', pct / 100);
  $('vol-master-val').textContent = `${pct}%`;
};
$<HTMLInputElement>('vol-sfx-slider').oninput = (e) => {
  const pct = Number((e.target as HTMLInputElement).value);
  audio.setVolume('sfx', pct / 100);
  $('vol-sfx-val').textContent = `${pct}%`;
  audio.uiClick();
};
$<HTMLInputElement>('vol-music-slider').oninput = (e) => {
  const pct = Number((e.target as HTMLInputElement).value);
  audio.setVolume('music', pct / 100);
  $('vol-music-val').textContent = `${pct}%`;
};

// =========================================================================
// MAIN 3D RENDER & SIMULATION LOOP
// =========================================================================
let lastTs = performance.now();

sceneMgr.renderer.setAnimationLoop((now) => {
  const realDt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
  lastTs = now;

  const p1Input = input.poll(realDt);
  const p2Input = matchType === 'local2p' ? input.pollLocalP2() : null;

  if (input.pollPausePressed() && appScreen === 'playing' && combat.running) {
    if (!$('controls-modal').classList.contains('hidden')) {
      closeControls();
    } else {
      setPaused(!isPaused);
    }
  }

  const simFrozen = isPaused && matchType !== 'online';
  if (appScreen === 'playing' && combat.running && !simFrozen) {
    combat.update(realDt, p1Input, p2Input, matchType === 'online', net.isHost());
    sceneMgr.syncFighters(combat.fighters, combat.mode, realDt);
    sceneMgr.syncProjectiles(combat.projectiles, realDt);
    sceneMgr.syncHazards(combat.hazards, realDt);
    updateMatchHUD();

    // Online state broadcast (~20Hz)
    if (matchType === 'online' && now - lastNetSend > 50) {
      lastNetSend = now;
      const me = combat.getFighter(localPlayerId);
      if (me) {
        net.sendPlayerState({
          x: me.x,
          y: me.y,
          vx: me.vx,
          vy: me.vy,
          facing: me.facing,
          anim: me.anim,
          sp: me.sp,
          blocking: me.blocking,
          shieldHp: me.shieldHp,
          ragdollSpin: me.ragdollSpin,
          weaponCharge: me.weaponCharge,
          weaponSwingTimer: me.weaponSwingTimer
        });
      }
    }

    // Host broadcasts bots, hazards, and timer (~15Hz)
    if (matchType === 'online' && net.isHost() && now - lastHostSync > 66) {
      lastHostSync = now;
      net.sendWorldSync({
        timer: combat.roundTimer,
        lavaWarning: combat.lavaWarning,
        lavaActive: combat.lavaActive,
        hazards: combat.hazards,
        bots: combat.fighters
          .filter((f) => f.isBot)
          .map((b) => ({
            id: b.id,
            x: b.x,
            y: b.y,
            facing: b.facing,
            hp: b.hp,
            sp: b.sp,
            alive: b.alive,
            anim: b.anim,
            ragdollSpin: b.ragdollSpin
          }))
      });
    }
  }

  const renderDt = simFrozen ? 0 : realDt;
  sceneMgr.updateAndRender(combat.fighters, renderDt, renderDt);
});

window.addEventListener('resize', () => sceneMgr.resize());
window.addEventListener('orientationchange', () => window.setTimeout(() => sceneMgr.resize(), 120));

// =========================================================================
// BOOTSTRAP
// =========================================================================
async function boot() {
  renderCharacterGrid('title-char-grid', selectedChar, (cid) => {
    selectedChar = cid;
    renderCharacterGrid('title-char-grid', selectedChar, () => {});
    // Re-bind clicks cleanly
    bootCharGrid();
    updateSelectedCharDesc();
  });
  function bootCharGrid() {
    renderCharacterGrid('title-char-grid', selectedChar, (cid) => {
      selectedChar = cid;
      bootCharGrid();
      updateSelectedCharDesc();
    });
  }
  bootCharGrid();
  updateSelectedCharDesc();
  renderModeGrid();
  renderStageGrid();
  updateSelectedModeDesc();
  populateLobbyModeSelect();
  updateGamepadStatusBadges();

  // Rename characters modal handlers
  $('btn-open-rename').onclick = () => {
    audio.uiClick();
    renderRenameModal();
    $('rename-modal').classList.remove('hidden');
  };
  $('btn-close-rename').onclick = () => $('rename-modal').classList.add('hidden');
  $('btn-save-names').onclick = () => {
    const inputs = document.querySelectorAll<HTMLInputElement>('#rename-list input');
    const grouped = new Map<CharacterId, { name: string; alias: string }>();
    inputs.forEach((inp) => {
      const cid = inp.dataset.cid as CharacterId;
      const cur = grouped.get(cid) || { name: '', alias: '' };
      if (inp.dataset.field === 'name') cur.name = inp.value;
      else cur.alias = inp.value;
      grouped.set(cid, cur);
    });
    grouped.forEach((v, cid) => renameCharacter(cid, v.name, v.alias));
    ($<HTMLInputElement>('player-name-input')).value = getCharacter(selectedChar).name;
    bootCharGrid();
    updateSelectedCharDesc();
    $('rename-modal').classList.add('hidden');
    audio.uiClick();
    showToast('✏️ ¡Nombres de tus amigos guardados!');
  };
  $('btn-reset-names').onclick = () => {
    resetCharacterNames();
    renderRenameModal();
    bootCharGrid();
    updateSelectedCharDesc();
    showToast('Nombres restaurados por defecto');
  };

  sceneMgr.buildArena(getGameMode(selectedMode), getStage(selectedStage));
  net.connect();

  await models.preloadAll();
  // Expose for playtesting & debugging (per threejs-scene-setup skill)
  Object.assign(window, { __sceneMgr: sceneMgr, __combat: combat, __input: input });
}

boot();
