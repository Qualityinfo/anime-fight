export interface TouchState {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  lp: boolean;
  hp: boolean;
  lk: boolean;
  hk: boolean;
  special: boolean;
  leftPressed: boolean;
  rightPressed: boolean;
  upPressed: boolean;
  downPressed: boolean;
  lpPressed: boolean;
  hpPressed: boolean;
  lkPressed: boolean;
  hkPressed: boolean;
  specialPressed: boolean;
  menuPressed: boolean;
  mutePressed: boolean;
}

export class TouchControls {
  private joyPointerId: number | null = null;
  private joyCenterX = 0;
  private joyCenterY = 0;
  private readonly maxRadius = 42;
  private readonly deadzone = 0.28;

  private dirHeld = { left: false, right: false, up: false, down: false };
  private prevDirHeld = { left: false, right: false, up: false, down: false };

  private btnHeld = { lp: false, hp: false, lk: false, hk: false, special: false };
  private btnPressed = {
    lp: false,
    hp: false,
    lk: false,
    hk: false,
    special: false,
    menu: false,
    mute: false,
  };

  private joyBase: HTMLElement | null;
  private joyKnob: HTMLElement | null;

  constructor() {
    this.joyBase = document.getElementById('joystick-base');
    this.joyKnob = document.getElementById('joystick-knob');

    this.setupJoystick();
    this.setupAttackButtons();
    this.setupUtilityButtons();
  }

  private setupJoystick(): void {
    const zone = document.getElementById('joystick-zone');
    if (!zone || !this.joyBase || !this.joyKnob) return;

    const updateStick = (clientX: number, clientY: number) => {
      const dx = clientX - this.joyCenterX;
      const dy = clientY - this.joyCenterY;
      const dist = Math.hypot(dx, dy);
      const clamped = Math.min(dist, this.maxRadius);
      const angle = Math.atan2(dy, dx);
      const nx = dist > 0 ? Math.cos(angle) * clamped : 0;
      const ny = dist > 0 ? Math.sin(angle) * clamped : 0;

      if (this.joyKnob) {
        this.joyKnob.style.transform = `translate3d(${nx.toFixed(1)}px, ${ny.toFixed(1)}px, 0)`;
      }

      const normX = nx / this.maxRadius;
      const normY = ny / this.maxRadius;

      this.dirHeld.left = normX < -this.deadzone;
      this.dirHeld.right = normX > this.deadzone;
      // Slightly higher threshold for jump (up) so moving left/right doesn't accidentally jump
      this.dirHeld.up = normY < -0.45;
      this.dirHeld.down = normY > 0.35;
    };

    const resetStick = () => {
      this.joyPointerId = null;
      this.dirHeld = { left: false, right: false, up: false, down: false };
      this.joyBase?.classList.remove('active');
      if (this.joyKnob) {
        this.joyKnob.style.transform = 'translate3d(0, 0, 0)';
      }
    };

    zone.addEventListener('pointerdown', (e) => {
      if (this.joyPointerId !== null) return;
      e.preventDefault();
      this.joyPointerId = e.pointerId;
      zone.setPointerCapture(e.pointerId);

      const rect = this.joyBase!.getBoundingClientRect();
      this.joyCenterX = rect.left + rect.width / 2;
      this.joyCenterY = rect.top + rect.height / 2;
      this.joyBase?.classList.add('active');
      updateStick(e.clientX, e.clientY);
    });

    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      updateStick(e.clientX, e.clientY);
    });

    zone.addEventListener('pointerup', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      e.preventDefault();
      resetStick();
    });

    zone.addEventListener('pointercancel', (e) => {
      if (e.pointerId !== this.joyPointerId) return;
      resetStick();
    });
  }

  private setupAttackButtons(): void {
    const buttons = document.querySelectorAll<HTMLButtonElement>('.atk-btn[data-action]');
    buttons.forEach((btn) => {
      const action = btn.dataset.action as keyof typeof this.btnHeld;
      if (!action) return;

      const activePointers = new Set<number>();

      btn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        activePointers.add(e.pointerId);
        btn.setPointerCapture(e.pointerId);
        btn.classList.add('pressed');
        if (!this.btnHeld[action]) {
          this.btnPressed[action] = true;
        }
        this.btnHeld[action] = true;
      });

      const release = (e: PointerEvent) => {
        if (!activePointers.has(e.pointerId)) return;
        activePointers.delete(e.pointerId);
        if (activePointers.size === 0) {
          btn.classList.remove('pressed');
          this.btnHeld[action] = false;
        }
      };

      btn.addEventListener('pointerup', release);
      btn.addEventListener('pointercancel', release);
    });
  }

  private setupUtilityButtons(): void {
    const menuBtn = document.getElementById('btn-touch-menu');
    const toggleBtn = document.getElementById('btn-touch-toggle');
    const muteBtn = document.getElementById('btn-touch-mute');

    menuBtn?.addEventListener('click', () => {
      this.btnPressed.menu = true;
    });

    toggleBtn?.addEventListener('click', () => {
      document.body.classList.toggle('touch-enabled');
    });

    muteBtn?.addEventListener('click', () => {
      this.btnPressed.mute = true;
    });
  }

  public setMutedIcon(muted: boolean): void {
    const muteBtn = document.getElementById('btn-touch-mute');
    if (muteBtn) {
      muteBtn.textContent = muted ? '🔇' : '🔊';
    }
  }

  public getState(): TouchState {
    return {
      left: this.dirHeld.left,
      right: this.dirHeld.right,
      up: this.dirHeld.up,
      down: this.dirHeld.down,
      lp: this.btnHeld.lp,
      hp: this.btnHeld.hp,
      lk: this.btnHeld.lk,
      hk: this.btnHeld.hk,
      special: this.btnHeld.special,
      leftPressed: this.dirHeld.left && !this.prevDirHeld.left,
      rightPressed: this.dirHeld.right && !this.prevDirHeld.right,
      upPressed: this.dirHeld.up && !this.prevDirHeld.up,
      downPressed: this.dirHeld.down && !this.prevDirHeld.down,
      lpPressed: this.btnPressed.lp,
      hpPressed: this.btnPressed.hp,
      lkPressed: this.btnPressed.lk,
      hkPressed: this.btnPressed.hk,
      specialPressed: this.btnPressed.special,
      menuPressed: this.btnPressed.menu,
      mutePressed: this.btnPressed.mute,
    };
  }

  public endFrame(): void {
    this.prevDirHeld = { ...this.dirHeld };
    this.btnPressed = {
      lp: false,
      hp: false,
      lk: false,
      hk: false,
      special: false,
      menu: false,
      mute: false,
    };
  }
}
