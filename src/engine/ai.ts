import { FighterRuntime, InputSnapshot, Projectile } from '../types';

const EMPTY_INPUT: InputSnapshot = {
  left: false,
  right: false,
  up: false,
  down: false,
  lp: false,
  hp: false,
  lk: false,
  hk: false,
  lpPressed: false,
  hpPressed: false,
  lkPressed: false,
  hkPressed: false,
  upPressed: false,
};

export class CpuAI {
  private decisionCooldown = 0;
  private desiredMove: 'approach' | 'retreat' | 'idle' | 'block' = 'approach';
  private wantSpecial = false;

  public computeInput(
    me: FighterRuntime,
    opp: FighterRuntime,
    projectiles: Projectile[]
  ): { snap: InputSnapshot; triggerSpecial: boolean } {
    const snap: InputSnapshot = { ...EMPTY_INPUT };
    let triggerSpecial = false;

    const dist = Math.abs(opp.x - me.x);
    const oppIsRight = opp.x >= me.x;
    const towardLeft = !oppIsRight;

    // Check incoming enemy projectile
    const incomingProj = projectiles.find(
      (p) =>
        p.active &&
        p.ownerSlot !== me.slot &&
        Math.abs(p.x - me.x) < 170 &&
        Math.sign(p.vx) === Math.sign(me.x - p.x)
    );

    if (incomingProj && me.y === 0) {
      if (Math.abs(incomingProj.x - me.x) > 85 && Math.random() < 0.14) {
        // Jump over fireball
        snap.up = true;
        snap.upPressed = true;
        if (towardLeft) snap.left = true;
        else snap.right = true;
        return { snap, triggerSpecial: false };
      } else {
        // Hold back to block
        if (towardLeft) snap.right = true;
        else snap.left = true;
        return { snap, triggerSpecial: false };
      }
    }

    // Reactive blocking when opponent attacks nearby (respects high/low/overhead!)
    const oppLowAttack = opp.action === 'crouch_lk' || opp.action === 'crouch_hk';
    const oppAirAttack =
      opp.action === 'jump_lp' ||
      opp.action === 'jump_hp' ||
      opp.action === 'jump_lk' ||
      opp.action === 'jump_hk';
    const oppAttacking =
      opp.action === 'light_punch' ||
      opp.action === 'heavy_punch' ||
      opp.action === 'light_kick' ||
      opp.action === 'heavy_kick' ||
      opp.action === 'crouch_lp' ||
      opp.action === 'crouch_hp' ||
      oppLowAttack ||
      oppAirAttack ||
      opp.action === 'special';

    if (oppAttacking && dist < 170 && Math.random() < 0.45) {
      if (towardLeft) snap.right = true;
      else snap.left = true;
      if (oppLowAttack) snap.down = true;
      return { snap, triggerSpecial: false };
    }

    // Air jump-in attack!
    if (me.y < 0 && !me.airAttackUsed && dist < 155 && me.vy > -2) {
      if (Math.random() < 0.5) {
        snap.hk = true;
        snap.hkPressed = true;
      } else {
        snap.hp = true;
        snap.hpPressed = true;
      }
      return { snap, triggerSpecial: false };
    }

    // Combo cancel: if we just landed a light attack, chain into heavy or special!
    if (
      (me.action === 'light_punch' || me.action === 'light_kick') &&
      me.moveHasHit
    ) {
      if (me.meter >= 100 && Math.random() < 0.7) {
        return { snap, triggerSpecial: true };
      }
      if (Math.random() < 0.55) {
        if (Math.random() < 0.5) {
          snap.hp = true;
          snap.hpPressed = true;
        } else {
          snap.hk = true;
          snap.hkPressed = true;
        }
        return { snap, triggerSpecial: false };
      }
    }

    // Periodic strategic decision
    this.decisionCooldown--;
    if (this.decisionCooldown <= 0) {
      this.decisionCooldown = 14 + Math.floor(Math.random() * 18);
      this.wantSpecial = me.meter >= 100 && Math.random() < 0.55;

      if (dist > 220) {
        this.desiredMove = Math.random() < 0.8 ? 'approach' : 'idle';
      } else if (dist < 105) {
        const r = Math.random();
        if (r < 0.4) this.desiredMove = 'retreat';
        else if (r < 0.7) this.desiredMove = 'block';
        else this.desiredMove = 'idle';
      } else {
        const r = Math.random();
        if (r < 0.5) this.desiredMove = 'approach';
        else if (r < 0.75) this.desiredMove = 'retreat';
        else this.desiredMove = 'idle';
      }
    }

    // Fire special if meter full & good range
    if (this.wantSpecial && me.meter >= 100 && me.y === 0) {
      if (
        (me.config.id === 'kenji' ||
          me.config.id === 'lula' ||
          me.config.id === 'bolsonaro' ||
          me.config.id === 'goku' ||
          me.config.id === 'khazan' ||
          me.config.id === 'vegeta') &&
        dist > 140
      ) {
        this.wantSpecial = false;
        triggerSpecial = true;
        return { snap, triggerSpecial };
      }
      if (
        (me.config.id === 'kuro' ||
          me.config.id === 'orlando' ||
          me.config.id === 'yujiro' ||
          me.config.id === 'jotaro' ||
          me.config.id === 'gojo' ||
          me.config.id === 'sukuna' ||
          me.config.id === 'light' ||
          me.config.id === 'madara') &&
        dist < (me.config.id === 'gojo' || me.config.id === 'sukuna' || me.config.id === 'light' || me.config.id === 'madara' ? 680 : 340)
      ) {
        this.wantSpecial = false;
        triggerSpecial = true;
        return { snap, triggerSpecial };
      }
    }

    // Jotaro CPU occasionally toggles Star Platinum Stand ON/OFF
    if (me.config.id === 'jotaro' && Math.random() < 0.008) {
      snap.standPressed = true;
    }

    // Sukuna CPU occasionally uses short-range Black Flash command grab
    if (me.config.id === 'sukuna' && me.y === 0 && dist < 210 && Math.random() < 0.016) {
      snap.blackFlashPressed = true;
      return { snap, triggerSpecial: false };
    }

    // Light Yagami CPU occasionally uses close-range Blood Note grab [M]
    if (me.config.id === 'light' && me.y === 0 && dist < 165 && Math.random() < 0.016) {
      snap.blackFlashPressed = true;
      return { snap, triggerSpecial: false };
    }

    // Madara CPU toggles Sharingan [L] and summons Ten-Tails Juubi [M]
    if (me.config.id === 'madara') {
      if (!me.sharinganOn && Math.random() < 0.02) snap.standPressed = true;
      if (me.y === 0 && dist < 320 && Math.random() < 0.012) {
        snap.blackFlashPressed = true;
        return { snap, triggerSpecial: false };
      }
    }

    // Attack choices when in range (mix of standing, crouching sweeps, and jump-ins)
    if (me.y === 0 && Math.random() < 0.085) {
      if (dist < 115) {
        const r = Math.random();
        if (r < 0.3) {
          snap.lp = true;
          snap.lpPressed = true;
        } else if (r < 0.55) {
          snap.down = true;
          snap.lp = true;
          snap.lpPressed = true;
        } else if (r < 0.8) {
          snap.down = true;
          snap.lk = true;
          snap.lkPressed = true;
        } else {
          snap.hp = true;
          snap.hpPressed = true;
        }
        return { snap, triggerSpecial: false };
      } else if (dist < 170) {
        const r = Math.random();
        if (r < 0.35) {
          snap.down = true;
          snap.hk = true;
          snap.hkPressed = true;
        } else if (r < 0.7) {
          snap.hp = true;
          snap.hpPressed = true;
        } else {
          snap.hk = true;
          snap.hkPressed = true;
        }
        return { snap, triggerSpecial: false };
      } else if (dist < 245 && Math.random() < 0.18) {
        // Jump-in approach
        snap.up = true;
        snap.upPressed = true;
        if (towardLeft) snap.left = true;
        else snap.right = true;
        return { snap, triggerSpecial: false };
      }
    }

    // Movement
    if (this.desiredMove === 'approach') {
      if (towardLeft) snap.left = true;
      else snap.right = true;
    } else if (this.desiredMove === 'retreat' || this.desiredMove === 'block') {
      if (towardLeft) snap.right = true;
      else snap.left = true;
    }

    return { snap, triggerSpecial };
  }
}
