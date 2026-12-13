import type { TankInput } from './ai';
import type { MoveMode } from './config';

const UP = ['KeyW', 'ArrowUp'];
const DOWN = ['KeyS', 'ArrowDown'];
const LEFT = ['KeyA', 'ArrowLeft'];
const RIGHT = ['KeyD', 'ArrowRight'];
export const MOVE_CODES = new Set([...UP, ...DOWN, ...LEFT, ...RIGHT]);

export function isFormTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num${code.slice(6)}`;
  const map: Record<string, string> = {
    ShiftLeft: 'L-Shift', ShiftRight: 'R-Shift', ControlLeft: 'L-Ctrl', ControlRight: 'R-Ctrl',
    AltLeft: 'L-Alt', AltRight: 'R-Alt', Slash: '/', Period: '.', Comma: ',', Semicolon: ';',
    Quote: "'", BracketLeft: '[', BracketRight: ']', Backslash: '\\', Minus: '-', Equal: '=', Backquote: '`', Tab: 'Tab',
  };
  return map[code] ?? code;
}

/** Keyboard + virtual pad + touch joystick → player TankInput. */
export class Input {
  readonly keys = new Set<string>();
  readonly virtual = new Set<string>();
  private fireQueuedAt = -1;
  fireHeld = false;
  joyX = 0;
  joyY = 0;
  joyActive = false;
  enabled = true;

  constructor(public fireKeys: string[]) {
    window.addEventListener('keydown', (e) => {
      if (!this.enabled || isFormTarget(e.target)) return;
      if (this.fireKeys.includes(e.code)) {
        if (!e.repeat) this.queueFire();
        this.fireHeld = true;
        e.preventDefault();
        return;
      }
      if (MOVE_CODES.has(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      }
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (this.fireKeys.includes(e.code)) this.fireHeld = false;
    });
    window.addEventListener('blur', () => this.clear());
  }

  clear() {
    this.keys.clear();
    this.virtual.clear();
    this.fireHeld = false;
    this.joyActive = false;
    this.joyX = this.joyY = 0;
  }

  queueFire() { this.fireQueuedAt = performance.now(); }
  consumeFire() { this.fireQueuedAt = -1; }

  down(codes: string[]) { return codes.some((c) => this.keys.has(c) || this.virtual.has(c)); }
  get up() { return this.down(UP); }
  get downK() { return this.down(DOWN); }
  get left() { return this.down(LEFT); }
  get right() { return this.down(RIGHT); }

  read(mode: MoveMode): TankInput {
    const fire = this.fireHeld || (this.fireQueuedAt >= 0 && performance.now() - this.fireQueuedAt < 160);
    if (this.fireQueuedAt >= 0 && !fire) this.fireQueuedAt = -1;
    const kx = (this.right ? 1 : 0) - (this.left ? 1 : 0);
    const ky = (this.downK ? 1 : 0) - (this.up ? 1 : 0);
    const useJoy = this.joyActive && Math.hypot(this.joyX, this.joyY) > 0.22;
    if (mode === 'direct') {
      return { mode, mx: useJoy ? this.joyX : kx, my: useJoy ? this.joyY : ky, throttle: 0, turn: 0, fire };
    }
    let throttle = -ky, turn = kx;
    if (useJoy) {
      throttle = Math.abs(this.joyY) > 0.3 ? -Math.sign(this.joyY) : 0;
      turn = Math.abs(this.joyX) > 0.3 ? Math.sign(this.joyX) * Math.min(1, Math.abs(this.joyX) * 1.3) : 0;
    }
    return { mode, throttle, turn, mx: 0, my: 0, fire };
  }
}
