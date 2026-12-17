import { ActionName, FighterInput } from '../shared/types';

export type GamepadBrand = 'xbox' | 'playstation' | 'switch' | 'generic';

export interface ControlBindings {
  keyboard: Record<ActionName, string>;
  gamepad: Record<ActionName, number>; // Standard Gamepad button index
  deadzone: number;
}

const STORAGE_KEY = 'emil_vs_jariko_bindings_v4';

export const DEFAULT_BINDINGS: ControlBindings = {
  keyboard: {
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    jump: 'KeyW',
    block: 'KeyS',
    attackFast: 'KeyF',
    attackHeavy: 'KeyG',
    special: 'KeyH',
    weapon: 'KeyR',
    grab: 'ShiftLeft',
    taunt: 'KeyT'
  },
  // Standard W3C Gamepad mapping:
  // 0=A/Cross/B, 1=B/Circle/A, 2=X/Square/Y, 3=Y/Triangle/X
  // 4=LB/L1, 5=RB/R1, 6=LT/L2, 7=RT/R2, 12=Up, 14=Left, 15=Right
  gamepad: {
    moveLeft: 14,
    moveRight: 15,
    jump: 0,        // A / Cross / B
    block: 6,       // LT / L2 / ZL
    attackFast: 2,  // X / Square / Y
    attackHeavy: 1, // B / Circle / A
    special: 3,     // Y / Triangle / X
    weapon: 5,      // RB / R1 / R -> Dominican Charged Weapon Smash!
    grab: 4,        // LB / L1 / L -> Grab & Throw!
    taunt: 7        // RT / R2 / ZR -> Burla!
  },
  deadzone: 0.22
};

const GLYPHS: Record<GamepadBrand, Record<number, string>> = {
  xbox: {
    0: 'A', 1: 'B', 2: 'X', 3: 'Y',
    4: 'LB', 5: 'RB', 6: 'LT', 7: 'RT',
    8: 'View', 9: 'Menu', 10: 'LS', 11: 'RS',
    12: 'D-Up', 13: 'D-Down', 14: 'D-Left', 15: 'D-Right'
  },
  playstation: {
    0: '✕', 1: '◯', 2: '▢', 3: '△',
    4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2',
    8: 'Share', 9: 'Options', 10: 'L3', 11: 'R3',
    12: 'D-Up', 13: 'D-Down', 14: 'D-Left', 15: 'D-Right'
  },
  switch: {
    0: 'B', 1: 'A', 2: 'Y', 3: 'X',
    4: 'L', 5: 'R', 6: 'ZL', 7: 'ZR',
    8: '-', 9: '+', 10: 'LS', 11: 'RS',
    12: 'D-Up', 13: 'D-Down', 14: 'D-Left', 15: 'D-Right'
  },
  generic: {
    0: 'B0', 1: 'B1', 2: 'B2', 3: 'B3',
    4: 'L1', 5: 'R1', 6: 'L2', 7: 'R2',
    8: 'Sel', 9: 'Start', 10: 'L3', 11: 'R3',
    12: 'Up', 13: 'Down', 14: 'Left', 15: 'Right'
  }
};

export function detectGamepadBrand(id: string): GamepadBrand {
  const low = id.toLowerCase();
  if (low.includes('dualshock') || low.includes('dualsense') || low.includes('playstation') || low.includes('054c')) {
    return 'playstation';
  }
  if (low.includes('nintendo') || low.includes('pro controller') || low.includes('joy-con') || low.includes('057e')) {
    return 'switch';
  }
  if (low.includes('xbox') || low.includes('xinput') || low.includes('045e')) {
    return 'xbox';
  }
  return 'generic';
}

/**
 * Unified input system following `input-systems` skill patterns:
 * - Named actions over raw keys
 * - Radial deadzone + response curve for console sticks
 * - Action buffer (0.14s) for responsive attacks/jumps
 * - Full rebinding with conflict swap & localStorage persistence
 */
export class InputManager {
  public bindings: ControlBindings;
  public activeDevice: 'keyboard' | 'gamepad' | 'touch' = 'keyboard';
  public connectedGamepadName = '';
  public gamepadBrand: GamepadBrand = 'xbox';

  private keys = new Set<string>();
  private touchState = {
    moveX: 0,
    moveY: 0,
    jump: false,
    block: false,
    attackFast: false,
    attackHeavy: false,
    special: false,
    weapon: false,
    grab: false,
    taunt: false
  };

  private prevActionState: Record<ActionName, boolean> = {
    moveLeft: false, moveRight: false, jump: false, block: false,
    attackFast: false, attackHeavy: false, special: false,
    weapon: false, grab: false, taunt: false
  };

  // Double-tap direction detector for Flash / Dash!
  private lastDirTapDir: -1 | 0 | 1 = 0;
  private lastDirTapTime = -10;
  private prevDirSign: -1 | 0 | 1 = 0;

  // Action buffer timestamps (seconds)
  private bufferWindow = 0.14;
  private bufferTimes: Partial<Record<ActionName, number>> = {};
  private simTime = 0;
  private prevPauseHeld = false;

  // Rebinding capture state
  private captureAction: ActionName | null = null;
  private captureDevice: 'keyboard' | 'gamepad' | null = null;
  private captureCallback: ((label: string) => void) | null = null;
  private onDeviceChange: (() => void) | null = null;

  constructor() {
    this.bindings = this.loadBindings();
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('gamepadconnected', this.handleGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.handleGamepadDisconnected);
  }

  public setDeviceChangeListener(fn: () => void) {
    this.onDeviceChange = fn;
  }

  private loadBindings(): ControlBindings {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          keyboard: { ...DEFAULT_BINDINGS.keyboard, ...(parsed.keyboard || {}) },
          gamepad: { ...DEFAULT_BINDINGS.gamepad, ...(parsed.gamepad || {}) },
          deadzone: typeof parsed.deadzone === 'number' ? parsed.deadzone : DEFAULT_BINDINGS.deadzone
        };
      }
    } catch {
      // ignore storage errors
    }
    return structuredClone(DEFAULT_BINDINGS);
  }

  public saveBindings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.bindings));
    } catch {
      // ignore
    }
  }

  public resetDefaults() {
    this.bindings = structuredClone(DEFAULT_BINDINGS);
    this.saveBindings();
  }

  public getGamepadButtonLabel(buttonIndex: number): string {
    return GLYPHS[this.gamepadBrand][buttonIndex] ?? `Btn ${buttonIndex}`;
  }

  public getKeyLabel(code: string): string {
    return code
      .replace(/^Key/, '')
      .replace(/^Digit/, '')
      .replace('ArrowLeft', '◀')
      .replace('ArrowRight', '▶')
      .replace('ArrowUp', '▲')
      .replace('ArrowDown', '▼')
      .replace('ShiftLeft', 'Shift')
      .replace('Space', 'Espacio');
  }

  public startCapture(action: ActionName, device: 'keyboard' | 'gamepad', onDone: (label: string) => void) {
    this.captureAction = action;
    this.captureDevice = device;
    this.captureCallback = onDone;
  }

  public cancelCapture() {
    this.captureAction = null;
    this.captureDevice = null;
    this.captureCallback = null;
  }

  private handleKeyDown = (e: KeyboardEvent) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      if (document.activeElement?.tagName !== 'INPUT') e.preventDefault();
    }
    if (this.captureAction && this.captureDevice === 'keyboard') {
      if (e.code === 'Escape') {
        this.cancelCapture();
        return;
      }
      e.preventDefault();
      // Swap if conflicting
      const existing = (Object.keys(this.bindings.keyboard) as ActionName[]).find(
        (a) => a !== this.captureAction && this.bindings.keyboard[a] === e.code
      );
      if (existing) {
        this.bindings.keyboard[existing] = this.bindings.keyboard[this.captureAction];
      }
      this.bindings.keyboard[this.captureAction] = e.code;
      this.saveBindings();
      const cb = this.captureCallback;
      this.cancelCapture();
      cb?.(this.getKeyLabel(e.code));
      return;
    }
    this.keys.add(e.code);
    if (this.activeDevice !== 'keyboard') {
      this.activeDevice = 'keyboard';
      this.onDeviceChange?.();
    }
  };

  private handleKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private handleGamepadConnected = (e: GamepadEvent) => {
    this.connectedGamepadName = e.gamepad.id;
    this.gamepadBrand = detectGamepadBrand(e.gamepad.id);
    this.activeDevice = 'gamepad';
    this.onDeviceChange?.();
  };

  private handleGamepadDisconnected = () => {
    const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
    if (pads.length === 0) {
      this.connectedGamepadName = '';
      this.activeDevice = 'keyboard';
    } else if (pads[0]) {
      this.connectedGamepadName = pads[0].id;
      this.gamepadBrand = detectGamepadBrand(pads[0].id);
    }
    this.onDeviceChange?.();
  };

  public setTouchMoveX(val: number) {
    this.touchState.moveX = Math.max(-1, Math.min(1, val));
    if (Math.abs(val) > 0.05 && this.activeDevice !== 'touch') {
      this.activeDevice = 'touch';
      this.onDeviceChange?.();
    }
  }

  public setTouchMoveY(val: number) {
    this.touchState.moveY = Math.max(-1, Math.min(1, val));
    if (Math.abs(val) > 0.05 && this.activeDevice !== 'touch') {
      this.activeDevice = 'touch';
      this.onDeviceChange?.();
    }
  }

  public setTouchButton(btn: 'jump' | 'block' | 'attackFast' | 'attackHeavy' | 'special' | 'weapon' | 'grab' | 'taunt', pressed: boolean) {
    this.touchState[btn] = pressed;
    if (pressed && this.activeDevice !== 'touch') {
      this.activeDevice = 'touch';
      this.onDeviceChange?.();
    }
  }

  private getFirstGamepad(): Gamepad | null {
    if (!navigator.getGamepads) return null;
    const pads = navigator.getGamepads();
    for (let i = 0; i < pads.length; i++) {
      if (pads[i] && pads[i]!.connected) return pads[i];
    }
    return null;
  }

  /** Radial deadzone + smooth curve (from input-systems skill) */
  private applyRadialDeadzone(x: number, y: number): { x: number; y: number } {
    const dead = Math.min(0.85, Math.max(0.05, this.bindings.deadzone));
    const mag = Math.hypot(x, y);
    if (mag <= dead) return { x: 0, y: 0 };
    const scaled = Math.min(1, (mag - dead) / (1 - dead));
    const curved = Math.pow(scaled, 1.15);
    return { x: (x / mag) * curved, y: (y / mag) * curved };
  }

  /** Poll all input devices and return normalized FighterInput for Player 1 */
  public poll(dt: number): FighterInput {
    this.simTime += dt;

    const pad = this.getFirstGamepad();
    if (pad) {
      if (!this.connectedGamepadName) {
        this.connectedGamepadName = pad.id;
        this.gamepadBrand = detectGamepadBrand(pad.id);
        this.onDeviceChange?.();
      }
      // Handle gamepad rebinding capture
      if (this.captureAction && this.captureDevice === 'gamepad') {
        for (let i = 0; i < pad.buttons.length; i++) {
          if (pad.buttons[i]?.pressed) {
            const existing = (Object.keys(this.bindings.gamepad) as ActionName[]).find(
              (a) => a !== this.captureAction && this.bindings.gamepad[a] === i
            );
            if (existing) {
              this.bindings.gamepad[existing] = this.bindings.gamepad[this.captureAction];
            }
            this.bindings.gamepad[this.captureAction] = i;
            this.saveBindings();
            const cb = this.captureCallback;
            this.cancelCapture();
            cb?.(this.getGamepadButtonLabel(i));
            break;
          }
        }
      }
    }

    const kb = this.bindings.keyboard;
    const gp = this.bindings.gamepad;
    const isPadBtn = (idx: number) => !!(pad && pad.buttons[idx] && (pad.buttons[idx].pressed || pad.buttons[idx].value > 0.5));

    // Analog stick with radial deadzone
    let stickX = 0;
    let stickY = 0;
    if (pad && pad.axes.length >= 2) {
      const dz = this.applyRadialDeadzone(pad.axes[0] || 0, pad.axes[1] || 0);
      stickX = dz.x;
      stickY = -dz.y; // Invert so +1 = UP, -1 = DOWN
      if ((Math.abs(stickX) > 0.1 || Math.abs(stickY) > 0.1) && this.activeDevice !== 'gamepad') {
        this.activeDevice = 'gamepad';
        this.onDeviceChange?.();
      }
    }

    const leftHeld = this.keys.has(kb.moveLeft) || isPadBtn(gp.moveLeft);
    const rightHeld = this.keys.has(kb.moveRight) || isPadBtn(gp.moveRight);
    const upHeld = this.keys.has(kb.jump) || this.keys.has('ArrowUp') || isPadBtn(12);
    const downHeld = this.keys.has(kb.block) || this.keys.has('ArrowDown') || isPadBtn(13);

    let moveX = 0;
    if (leftHeld) moveX -= 1;
    if (rightHeld) moveX += 1;
    if (Math.abs(stickX) > Math.abs(moveX)) moveX = stickX;
    if (Math.abs(this.touchState.moveX) > Math.abs(moveX)) moveX = this.touchState.moveX;

    let moveY = 0;
    if (upHeld) moveY += 1;
    if (downHeld) moveY -= 1;
    if (Math.abs(stickY) > Math.abs(moveY)) moveY = stickY;
    if (Math.abs(this.touchState.moveY) > Math.abs(moveY)) moveY = this.touchState.moveY;

    const raw: Record<ActionName, boolean> = {
      moveLeft: moveX < -0.25,
      moveRight: moveX > 0.25,
      jump: this.keys.has(kb.jump) || this.keys.has('Space') || isPadBtn(gp.jump) || this.touchState.jump,
      block: this.keys.has(kb.block) || isPadBtn(gp.block) || this.touchState.block,
      attackFast: this.keys.has(kb.attackFast) || isPadBtn(gp.attackFast) || this.touchState.attackFast,
      attackHeavy: this.keys.has(kb.attackHeavy) || isPadBtn(gp.attackHeavy) || this.touchState.attackHeavy,
      special: this.keys.has(kb.special) || isPadBtn(gp.special) || this.touchState.special,
      weapon: this.keys.has(kb.weapon) || this.keys.has('KeyE') || isPadBtn(gp.weapon) || this.touchState.weapon,
      grab: this.keys.has(kb.grab) || isPadBtn(gp.grab) || this.touchState.grab,
      taunt: this.keys.has(kb.taunt) || isPadBtn(gp.taunt) || this.touchState.taunt
    };

    // Double-tap direction (◀◀ or ▶▶ on stick/joystick/keyboard) -> FLASH / DASH!
    const curDirSign: -1 | 0 | 1 = moveX > 0.45 ? 1 : moveX < -0.45 ? -1 : 0;
    let doubleTapDash = false;
    if (curDirSign !== 0 && this.prevDirSign === 0) {
      if (curDirSign === this.lastDirTapDir && this.simTime - this.lastDirTapTime <= 0.30) {
        doubleTapDash = true;
        this.lastDirTapDir = 0;
      } else {
        this.lastDirTapDir = curDirSign;
        this.lastDirTapTime = this.simTime;
      }
    }
    this.prevDirSign = curDirSign;

    // Detect edges & feed action buffer
    const justPressed = (a: ActionName) => {
      const edge = raw[a] && !this.prevActionState[a];
      if (edge) this.bufferTimes[a] = this.simTime;
      return edge;
    };

    const jpJump = justPressed('jump');
    justPressed('block');
    justPressed('attackFast');
    justPressed('attackHeavy');
    justPressed('special');
    justPressed('grab');
    justPressed('taunt');

    this.prevActionState = { ...raw };

    return {
      moveX,
      moveY,
      jump: raw.jump,
      jumpPressed: jpJump || this.hasBuffered('jump'),
      block: raw.block,
      attackFast: raw.attackFast || this.hasBuffered('attackFast'),
      attackHeavy: raw.attackHeavy || this.hasBuffered('attackHeavy'),
      special: raw.special || this.hasBuffered('special'),
      weapon: raw.weapon,
      dash: doubleTapDash,
      grab: raw.grab,
      taunt: raw.taunt || this.hasBuffered('taunt')
    };
  }

  public hasBuffered(action: ActionName): boolean {
    const t = this.bufferTimes[action];
    return t !== undefined && this.simTime - t <= this.bufferWindow;
  }

  public consumeBuffer(action: ActionName) {
    delete this.bufferTimes[action];
  }

  public clearBuffers() {
    this.bufferTimes = {};
  }

  /** Rising-edge Start / Options / + / Escape / P pause trigger */
  public pollPausePressed(): boolean {
    if (this.captureAction) return false;
    const typing = document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT';
    const pad = this.getFirstGamepad();
    const padStart = !!(pad && (pad.buttons[9]?.pressed || pad.buttons[8]?.pressed));
    const kbPause = !typing && (this.keys.has('Escape') || this.keys.has('KeyP') || this.keys.has('Pause'));
    const held = padStart || kbPause;
    const pressed = held && !this.prevPauseHeld;
    this.prevPauseHeld = held;
    return pressed;
  }

  /** Optional local Player 2 keyboard controls (Arrows + J/K/L/U) */
  public pollLocalP2(): FighterInput {
    const moveX = (this.keys.has('ArrowLeft') ? -1 : 0) + (this.keys.has('ArrowRight') ? 1 : 0);
    const moveY = (this.keys.has('ArrowUp') ? 1 : 0) + (this.keys.has('ArrowDown') ? -1 : 0);
    return {
      moveX,
      moveY,
      jump: this.keys.has('ArrowUp'),
      jumpPressed: this.keys.has('ArrowUp'),
      block: this.keys.has('ArrowDown'),
      attackFast: this.keys.has('KeyJ'),
      attackHeavy: this.keys.has('KeyK'),
      special: this.keys.has('KeyL'),
      weapon: this.keys.has('KeyO'),
      dash: false,
      grab: this.keys.has('KeyU'),
      taunt: this.keys.has('KeyI')
    };
  }

  public rumble(strong = 0.4, weak = 0.25, duration = 120) {
    const pad = this.getFirstGamepad();
    const actuator = (pad as unknown as { vibrationActuator?: { playEffect?: (type: string, opts: object) => Promise<void> } })?.vibrationActuator;
    if (actuator?.playEffect) {
      actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration,
        weakMagnitude: weak,
        strongMagnitude: strong
      }).catch(() => {});
    }
  }
}
