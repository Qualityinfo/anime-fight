import { AttackButton, InputHistoryEntry, InputSnapshot } from '../types';
import { TouchControls } from './touch';

interface KeyBinding {
  left: string[];
  right: string[];
  up: string[];
  down: string[];
  lp: string[];
  hp: string[];
  lk: string[];
  hk: string[];
  stand: string[];
  blackFlash: string[];
}

const P1_KEYS: KeyBinding = {
  left: ['KeyA'],
  right: ['KeyD'],
  up: ['KeyW'],
  down: ['KeyS'],
  lp: ['KeyU', 'KeyF'],
  hp: ['KeyI', 'KeyG'],
  lk: ['KeyJ', 'KeyC'],
  hk: ['KeyK', 'KeyV'],
  stand: ['KeyL'],
  blackFlash: ['KeyM'],
};

const P2_KEYS: KeyBinding = {
  left: ['ArrowLeft'],
  right: ['ArrowRight'],
  up: ['ArrowUp'],
  down: ['ArrowDown'],
  lp: ['Numpad4', 'KeyN'],
  hp: ['Numpad5', 'KeyM'],
  lk: ['Numpad1', 'Comma'],
  hk: ['Numpad2', 'Period'],
  stand: ['Numpad3', 'KeyO', 'Slash'],
  blackFlash: ['Numpad0', 'Semicolon'],
};

interface DirRecord {
  dir: number; // relative to facing: 6=forward, 4=back, 2=down, 3=down-fwd, 1=down-back, 5=neutral
  frame: number;
}

export class InputManager {
  private held = new Set<string>();
  private justPressed = new Set<string>();
  private dirBuffers: [DirRecord[], DirRecord[]] = [[], []];
  public history: [InputHistoryEntry[], InputHistoryEntry[]] = [[], []];
  public touch = new TouchControls();
  private frameCounter = 0;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  private onKeyDown = (e: KeyboardEvent) => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      return;
    }
    if (
      [
        'ArrowUp',
        'ArrowDown',
        'ArrowLeft',
        'ArrowRight',
        'Space',
      ].includes(e.code)
    ) {
      e.preventDefault();
    }
    if (!this.held.has(e.code)) {
      this.justPressed.add(e.code);
    }
    this.held.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.held.delete(e.code);
  };

  private onBlur = () => {
    this.held.clear();
    this.justPressed.clear();
  };

  public isCodePressed(code: string): boolean {
    return this.justPressed.has(code);
  }

  public isCodeHeld(code: string): boolean {
    return this.held.has(code);
  }

  private anyHeld(codes: string[]): boolean {
    return codes.some((c) => this.held.has(c));
  }

  private anyPressed(codes: string[]): boolean {
    return codes.some((c) => this.justPressed.has(c));
  }

  public beginFrame(): void {
    this.frameCounter++;
  }

  public endFrame(): void {
    this.justPressed.clear();
    this.touch.endFrame();
  }

  public getSnapshot(slot: 0 | 1, singlePlayerArrowsForP1 = false, reserveMForBlackFlash = false): InputSnapshot {
    const b = slot === 0 ? P1_KEYS : P2_KEYS;
    const extraLeft = slot === 0 && singlePlayerArrowsForP1 ? ['ArrowLeft'] : [];
    const extraRight = slot === 0 && singlePlayerArrowsForP1 ? ['ArrowRight'] : [];
    const extraUp = slot === 0 && singlePlayerArrowsForP1 ? ['ArrowUp'] : [];
    const extraDown = slot === 0 && singlePlayerArrowsForP1 ? ['ArrowDown'] : [];
    const hpCodes = slot === 1 && reserveMForBlackFlash ? b.hp.filter((c) => c !== 'KeyM') : b.hp;

    const t = slot === 0 ? this.touch.getState() : null;

    return {
      left: this.anyHeld([...b.left, ...extraLeft]) || Boolean(t?.left),
      right: this.anyHeld([...b.right, ...extraRight]) || Boolean(t?.right),
      up: this.anyHeld([...b.up, ...extraUp]) || Boolean(t?.up),
      down: this.anyHeld([...b.down, ...extraDown]) || Boolean(t?.down),
      lp: this.anyHeld(b.lp) || Boolean(t?.lp),
      hp: this.anyHeld(hpCodes) || Boolean(t?.hp),
      lk: this.anyHeld(b.lk) || Boolean(t?.lk),
      hk: this.anyHeld(b.hk) || Boolean(t?.hk),
      lpPressed: this.anyPressed(b.lp) || Boolean(t?.lpPressed),
      hpPressed: this.anyPressed(hpCodes) || Boolean(t?.hpPressed),
      lkPressed: this.anyPressed(b.lk) || Boolean(t?.lkPressed),
      hkPressed: this.anyPressed(b.hk) || Boolean(t?.hkPressed),
      upPressed: this.anyPressed([...b.up, ...extraUp]) || Boolean(t?.upPressed),
      standPressed: this.anyPressed(b.stand),
      blackFlashPressed: this.anyPressed(b.blackFlash),
    };
  }

  /**
   * Computes relative numpad direction (6 = forward, 4 = back, 2 = down, 3 = down-forward, 5 = neutral)
   */
  public recordPlayerInput(
    slot: 0 | 1,
    snap: InputSnapshot,
    facing: 1 | -1
  ): { dir: number; attackPressed: AttackButton | null; qcfDetected: boolean } {
    const fwd = facing === 1 ? snap.right && !snap.left : snap.left && !snap.right;
    const back = facing === 1 ? snap.left && !snap.right : snap.right && !snap.left;
    const down = snap.down && !snap.up;
    const up = snap.up && !snap.down;

    let dir = 5;
    if (down) {
      if (fwd) dir = 3;
      else if (back) dir = 1;
      else dir = 2;
    } else if (up) {
      if (fwd) dir = 9;
      else if (back) dir = 7;
      else dir = 8;
    } else {
      if (fwd) dir = 6;
      else if (back) dir = 4;
      else dir = 5;
    }

    const buf = this.dirBuffers[slot];
    const last = buf[buf.length - 1];
    if (!last || last.dir !== dir) {
      buf.push({ dir, frame: this.frameCounter });
      if (buf.length > 24) buf.shift();
    }

    const buttons: AttackButton[] = [];
    if (snap.lpPressed) buttons.push('LP');
    if (snap.hpPressed) buttons.push('HP');
    if (snap.lkPressed) buttons.push('LK');
    if (snap.hkPressed) buttons.push('HK');

    const attackPressed: AttackButton | null =
      buttons.length > 0 ? buttons[0] : null;

    // Detect Quarter-Circle Forward (↓ ↘ → + Attack) OR keyboard-friendly (↓ → + Attack) OR mobile Special button
    let qcfDetected = slot === 0 && this.touch.getState().specialPressed;
    if (attackPressed) {
      const windowStart = this.frameCounter - 18;
      let sawDown = false;
      let sawForwardAfterDown = false;
      for (const rec of buf) {
        if (rec.frame < windowStart) continue;
        if (rec.dir === 2 || rec.dir === 1) {
          sawDown = true;
          sawForwardAfterDown = false;
        } else if (sawDown && (rec.dir === 3 || rec.dir === 6)) {
          if (rec.dir === 6) {
            sawForwardAfterDown = true;
          }
        }
      }
      // Also allow ending on 6 right now if currently holding forward after recent down
      if (sawDown && (sawForwardAfterDown || dir === 6)) {
        qcfDetected = true;
      }
    }

    // Update Training Mode input history log
    const hist = this.history[slot];
    for (const h of hist) h.age++;
    const prevHist = hist[0];
    const changed =
      !prevHist ||
      prevHist.dir !== dir ||
      buttons.length > 0;
    if (changed && (dir !== 5 || buttons.length > 0)) {
      hist.unshift({
        dir,
        buttons,
        specialTriggered: qcfDetected,
        age: 0,
      });
      if (hist.length > 10) hist.pop();
    }

    return { dir, attackPressed, qcfDetected };
  }

  public clearBuffers(): void {
    this.dirBuffers = [[], []];
    this.history = [[], []];
  }
}
