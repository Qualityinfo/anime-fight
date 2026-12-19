import { ARENAS, FIGHTERS, FLOOR_Y, STAGE_HEIGHT, STAGE_WIDTH } from '../data/fighters';
import {
  ArenaId,
  BeamEffect,
  FighterId,
  FighterRuntime,
  GameMode,
  InputHistoryEntry,
  Particle,
  Projectile,
  SpeechBubble,
} from '../types';
import { LoadedAssets } from './assets';
import { FightSimulation } from './fight';

const DIR_ARROWS: Record<number, string> = {
  1: '↙',
  2: '↓',
  3: '↘',
  4: '←',
  5: '•',
  6: '→',
  7: '↖',
  8: '↑',
  9: '↗',
};

interface ResolvedPose {
  pose: string;
  offsetX?: number;
  offsetY?: number;
  rotation?: number;
  scaleX?: number;
  scaleY?: number;
  slashArc?: 'light' | 'heavy' | 'kick' | 'guard';
}

export class ArcadeRenderer {
  private ctx: CanvasRenderingContext2D;

  constructor(
    canvas: HTMLCanvasElement,
    private assets: LoadedAssets
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Could not initialize 2D context');
    this.ctx = ctx;
    this.ctx.imageSmoothingEnabled = false;
  }

  private drawText(
    text: string,
    x: number,
    y: number,
    size: number,
    color = '#ffffff',
    align: CanvasTextAlign = 'center',
    stroke = '#000000',
    strokeWidth = 4
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.font = `${size}px "Press Start 2P", monospace`;
    ctx.textAlign = align;
    ctx.textBaseline = 'middle';
    if (strokeWidth > 0) {
      ctx.lineWidth = strokeWidth;
      ctx.strokeStyle = stroke;
      ctx.lineJoin = 'round';
      ctx.strokeText(text, x, y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  private resolvePose(f: FighterRuntime): ResolvedPose {
    const fighterSprites = this.assets.sprites[f.config.id];
    const has = (p: string) => Boolean(fighterSprites[p]);

    const attackPhase = (moveId: keyof typeof f.config.moves) => {
      const m = f.config.moves[moveId];
      if (f.actionFrame < m.startup) {
        const t = f.actionFrame / Math.max(1, m.startup);
        return { phase: 'startup' as const, t };
      }
      if (f.actionFrame < m.startup + m.active) {
        const t = (f.actionFrame - m.startup) / Math.max(1, m.active);
        return { phase: 'active' as const, t };
      }
      const t = (f.actionFrame - m.startup - m.active) / Math.max(1, m.recovery);
      return { phase: 'recovery' as const, t: Math.min(1, t) };
    };

    switch (f.action) {
      case 'idle': {
        const beat = Math.floor(f.actionFrame / 10) % 4;
        const bob = Math.sin(f.actionFrame * 0.14) * 0.022;
        return {
          pose: beat === 1 || beat === 2 ? 'idle_2' : 'idle_1',
          scaleY: 1 + bob,
          scaleX: 1 - bob * 0.5,
        };
      }
      case 'walk_fwd':
      case 'walk_back': {
        // Distance-synchronized walk cycle (Gojo & Sukuna use clean 4-frame upright cycle; others use 6-frame)
        const framesPerCycle = f.config.id === 'gojo' || f.config.id === 'sukuna' ? 4 : 6;
        const pxPerFrame = 22;
        const rawIdx = Math.floor(f.walkDistance / pxPerFrame);
        const frameIdx = ((rawIdx % framesPerCycle) + framesPerCycle) % framesPerCycle;
        return {
          pose: `walk_${frameIdx + 1}`,
        };
      }
      case 'jump': {
        const stretch = Math.max(-0.07, Math.min(0.08, -f.vy * 0.005));
        return {
          pose: 'jump',
          scaleY: 1 + stretch,
          scaleX: 1 - stretch * 0.5,
        };
      }
      case 'crouch': {
        const t = Math.min(1, f.actionFrame / 5);
        return {
          pose: 'crouch',
          scaleY: 1.06 - t * 0.06,
          scaleX: 0.96 + t * 0.04,
        };
      }
      case 'victory': {
        const pulse = Math.sin(f.actionFrame * 0.1) * 0.015;
        return { pose: 'victory', scaleY: 1 + pulse };
      }
      case 'guard': {
        const recoil = Math.max(0, 1 - f.actionFrame / 8) * -6;
        return { pose: 'guard', offsetX: recoil };
      }
      case 'crouch_guard': {
        const recoil = Math.max(0, 1 - f.actionFrame / 8) * -5;
        return { pose: has('crouch_guard') ? 'crouch_guard' : 'crouch', offsetX: recoil };
      }
      case 'hitstun': {
        const jitter = f.actionFrame < 6 ? (f.actionFrame % 2 === 0 ? -4 : 4) : 0;
        const recoil = Math.max(0, 1 - f.actionFrame / 14) * -10;
        return { pose: 'hit', offsetX: recoil + jitter };
      }
      case 'knockdown': {
        if (f.y < 0 && has('knockdown')) {
          return { pose: 'knockdown' };
        }
        return { pose: f.actionFrame < 14 && has('knockdown') ? 'knockdown' : 'ko' };
      }
      case 'ko':
        return { pose: 'ko' };

      case 'black_flash': {
        if (f.blackFlashPhase === 'dash') {
          return { pose: 'walk_3', offsetX: 8, scaleX: 1.05, scaleY: 0.96 };
        }
        if (f.blackFlashPhase === 'hit') {
          const recoil = f.actionFrame < 6 ? 18 : Math.max(4, 18 - (f.actionFrame - 6) * 0.8);
          return { pose: 'special_2', offsetX: recoil, scaleX: 1.09, scaleY: 1.02 };
        }
        return { pose: 'idle_2', offsetX: 4, scaleY: 0.96 };
      }

      case 'blood_note': {
        if (f.bloodNotePhase === 'dash') {
          return { pose: 'walk_3', offsetX: 10, scaleX: 1.04, scaleY: 0.97 };
        }
        if (f.bloodNotePhase === 'write') {
          const tremor = Math.sin(f.actionFrame * 1.4) * 2.5;
          return { pose: 'special_2', offsetX: tremor, scaleX: 1.05, scaleY: 1.02 };
        }
        return { pose: 'idle_2', offsetX: 3, scaleY: 0.98 };
      }

      case 'juubi_summon': {
        const lift = f.actionFrame < 14 ? -4 : 0;
        return { pose: 'special_2', offsetY: lift, scaleX: 1.04, scaleY: 1.04 };
      }

      case 'light_punch':
      case 'heavy_punch':
      case 'light_kick':
      case 'heavy_kick': {
        const p = attackPhase(f.action);
        const heavy = f.action === 'heavy_punch' || f.action === 'heavy_kick';
        const pose = f.config.moves[f.action].spritePose;
        if (f.config.id === 'sukuna' && f.action === 'heavy_punch') {
          // Hold Sukuna's archer-draw pose cleanly while drawing the Fire Arrow!
          const drawBack = p.phase === 'startup' ? -6 * p.t : 10 * (1 - p.t);
          return {
            pose: p.phase === 'recovery' && p.t > 0.72 ? 'idle_1' : 'heavy_punch',
            offsetX: drawBack,
            scaleX: p.phase === 'active' ? 1.06 : 1.0,
          };
        }
        if (p.phase === 'startup') {
          return {
            pose: f.action === 'heavy_kick' ? 'crouch' : 'idle_2',
            offsetX: (heavy ? -9 : -4) * p.t,
            scaleY: heavy ? 0.96 : 1.02,
          };
        }
        const snap = (heavy ? 13 : 8) * (p.phase === 'active' ? 1 : 1 - p.t);
        return {
          pose: p.phase === 'recovery' && p.t > 0.7 ? 'idle_1' : pose,
          offsetX: snap,
          scaleX: p.phase === 'active' ? (heavy ? 1.06 : 1.04) : 1,
        };
      }

      case 'crouch_lp':
      case 'crouch_hp':
      case 'crouch_lk':
      case 'crouch_hk': {
        const p = attackPhase(f.action);
        const heavy = f.action === 'crouch_hp' || f.action === 'crouch_hk';
        const pose = f.config.moves[f.action].spritePose;
        if (p.phase === 'startup') {
          return {
            pose: 'crouch',
            offsetX: (heavy ? -7 : -3) * p.t,
            scaleY: 0.96,
          };
        }
        const snap = (heavy ? 12 : 7) * (p.phase === 'active' ? 1 : 1 - p.t);
        return {
          pose: p.phase === 'recovery' && p.t > 0.72 ? 'crouch' : pose,
          offsetX: snap,
          scaleX: p.phase === 'active' ? (heavy ? 1.06 : 1.03) : 1,
        };
      }

      case 'jump_lp':
      case 'jump_hp':
      case 'jump_lk':
      case 'jump_hk': {
        const p = attackPhase(f.action);
        const heavy = f.action === 'jump_hp' || f.action === 'jump_hk';
        const pose = f.config.moves[f.action].spritePose;
        if (p.phase === 'startup') {
          return { pose: 'jump', rotation: -0.08 * p.t };
        }
        return {
          pose: p.phase === 'recovery' && p.t > 0.75 ? 'jump' : pose,
          offsetX: p.phase === 'active' ? (heavy ? 8 : 5) : 0,
          scaleX: p.phase === 'active' ? (heavy ? 1.06 : 1.03) : 1,
        };
      }

      case 'special': {
        const move = f.config.moves.special;
        if (move.isDomainExpansion) {
          // Always show Gojo's full-body Muryo Kusho crossed-finger stance on stage!
          // (special_1 blindfold-pull close-up renders as a dramatic anime cut-in banner!)
          const hover = f.actionFrame >= move.startup ? -Math.sin(f.actionFrame * 0.14) * 5 - 4 : 0;
          return { pose: 'special_2', offsetY: hover, scaleX: 1.03, scaleY: 1.03 };
        }
        if (move.isMalevolentShrine) {
          return { pose: 'victory', scaleX: 1.02, scaleY: 1.02 };
        }
        if (move.isDeathNote) {
          const sway = Math.sin(f.actionFrame * 0.28) * 2;
          return { pose: 'special_2', offsetX: sway, scaleX: 1.03, scaleY: 1.03 };
        }
        if (move.isSusanooMode) {
          const rise = f.actionFrame >= move.startup ? -6 : 0;
          return { pose: 'special_2', offsetY: rise, scaleX: 1.05, scaleY: 1.05 };
        }
        if (f.actionFrame < move.startup) {
          const pulse = Math.sin(f.actionFrame * 0.9) * 0.04;
          return { pose: 'special_1', offsetX: -8, scaleX: 1 + pulse, scaleY: 1 - pulse };
        }
        // Orlando's Multi-Hit Knife Flurry -> Brutal Finisher Kick!
        if (move.isComboRush) {
          const flurryEnd = move.startup + 21;
          if (f.actionFrame < flurryEnd) {
            const alt = Math.floor(f.actionFrame / 3) % 2 === 0;
            return {
              pose: alt ? 'special_2' : 'light_punch',
              offsetX: alt ? 12 : 6,
              slashArc: alt ? 'heavy' : 'light',
            };
          }
          const recStart = move.startup + move.active;
          const ease =
            f.actionFrame >= recStart
              ? Math.max(0, 1 - (f.actionFrame - recStart) / Math.max(1, move.recovery))
              : 1;
          return {
            pose: 'heavy_kick',
            offsetX: 16 * ease,
            scaleX: 1 + 0.07 * ease,
          };
        }
        // Yujiro Hanma's Fúria do Ogro: Red Demon Aura -> Dash -> 7-hit Punch/Knee/Kick Super Combo!
        if (move.isOgreRush) {
          if (f.actionFrame < move.startup) {
            const shake = Math.sin(f.actionFrame * 1.9) * 2.5;
            return { pose: 'special_1', offsetX: shake, scaleX: 1.05, scaleY: 0.98 };
          }
          const recStart = move.startup + move.active;
          if (f.actionFrame >= recStart) {
            const ease = Math.max(0, 1 - (f.actionFrame - recStart) / Math.max(1, move.recovery));
            return { pose: 'heavy_kick', offsetX: 16 * ease, scaleX: 1 + 0.06 * ease };
          }
          const step = f.ogreComboStep ?? 0;
          if (step === 0) return { pose: 'special_1', offsetX: 14, scaleX: 1.06, scaleY: 0.95 };
          if (step === 1) return { pose: 'light_punch', offsetX: 10, scaleX: 1.04 };
          if (step === 2) return { pose: 'heavy_punch', offsetX: 16, scaleX: 1.06 };
          if (step === 3) return { pose: 'special_2', offsetX: 15, offsetY: -8, scaleX: 1.05 };
          if (step === 4) return { pose: 'light_kick', offsetX: 13, scaleX: 1.05 };
          if (step === 5) return { pose: 'special_2', offsetX: 17, offsetY: -12, scaleX: 1.06 };
          if (step === 6) return { pose: 'heavy_punch', offsetX: 18, scaleX: 1.07 };
          return { pose: 'heavy_kick', offsetX: 20, scaleX: 1.09 };
        }
        // Jotaro Kujo: Time Stop pose (cap-tip -> pointing command!)
        if (move.isTimeStopRush) {
          if (f.actionFrame < move.startup) {
            return { pose: 'special_1', offsetX: -4 };
          }
          return { pose: 'special_2', offsetX: 8 };
        }
        // Bolsonaro's M16 22-Shot Barrage recoil kick!
        if (move.isBulletRush) {
          const kick = (f.muzzleFlashFrames ?? 0) > 0 ? -5 : 0;
          return {
            pose: 'special_2',
            offsetX: kick,
          };
        }
        const recStart = move.startup + move.active;
        const ease =
          f.actionFrame >= recStart
            ? Math.max(0, 1 - (f.actionFrame - recStart) / Math.max(1, move.recovery))
            : 1;
        return {
          pose: 'special_2',
          offsetX: 12 * ease,
          scaleX: 1 + 0.05 * ease,
        };
      }
      default:
        return { pose: 'idle_1' };
    }
  }

  private drawFighterSprite(
    fighterId: FighterId,
    pose: string,
    x: number,
    y: number,
    facing: 1 | -1,
    scale: number,
    opts?: {
      alpha?: number;
      flash?: boolean;
      rotation?: number;
      scaleX?: number;
      scaleY?: number;
      tint?: string;
    }
  ): void {
    const img = this.assets.sprites[fighterId][pose] || this.assets.sprites[fighterId]['idle_1'];
    const meta = this.assets.manifest[fighterId][pose] || this.assets.manifest[fighterId]['idle_1'];
    if (!img || !meta) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(facing * (opts?.scaleX ?? 1), opts?.scaleY ?? 1);
    if (opts?.rotation) {
      ctx.rotate(opts.rotation);
    }
    if (opts?.alpha !== undefined) {
      ctx.globalAlpha = opts.alpha;
    }

    const drawW = Math.round(meta.w * scale);
    const drawH = Math.round(meta.h * scale);
    const drawX = -Math.round(meta.anchorX * scale);
    const drawY = -drawH;

    if (opts?.flash) {
      ctx.filter = 'brightness(2.5) contrast(1.4)';
    } else if (opts?.tint) {
      ctx.filter = 'hue-rotate(10deg) brightness(1.4) saturate(1.8)';
    }

    ctx.drawImage(img, drawX, drawY, drawW, drawH);
    ctx.restore();
  }

  private drawSlashOverlay(f: FighterRuntime, kind: 'light' | 'heavy' | 'kick' | 'guard'): void {
    const ctx = this.ctx;
    const move = f.action !== 'guard' ? f.config.moves[f.action as keyof typeof f.config.moves] : null;
    if (move && (f.actionFrame < move.startup - 1 || f.actionFrame > move.startup + move.active + 2)) {
      return;
    }

    ctx.save();
    ctx.translate(f.x, FLOOR_Y + f.y - 115);
    ctx.scale(f.facing, 1);

    if (kind === 'guard') {
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.85)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(28, 0, 48, -Math.PI * 0.42, Math.PI * 0.42);
      ctx.stroke();
    } else if (kind === 'light') {
      ctx.strokeStyle = '#e0f2fe';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(20, -14);
      ctx.lineTo(95, -18);
      ctx.stroke();
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(30, -6);
      ctx.lineTo(88, -10);
      ctx.stroke();
    } else if (kind === 'heavy') {
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(36, 0, 74, -Math.PI * 0.45, Math.PI * 0.35);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(36, 0, 68, -Math.PI * 0.4, Math.PI * 0.3);
      ctx.stroke();
    } else if (kind === 'kick') {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(22, 18);
      ctx.lineTo(96, 8);
      ctx.stroke();
    }

    ctx.restore();
  }

  public renderFight(
    sim: FightSimulation,
    arenaId: ArenaId,
    inputHistoryP1: InputHistoryEntry[],
    muted: boolean,
    tick: number,
    onlinePingMs?: number
  ): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    // Camera shake
    if (sim.shakeFrames > 0) {
      const sx = (Math.random() - 0.5) * sim.shakeIntensity * 2;
      const sy = (Math.random() - 0.5) * sim.shakeIntensity * 2;
      ctx.translate(Math.round(sx), Math.round(sy));
    }

    // Arena background (transforms into Muryo Kusho Infinite Void during Gojo's Domain Expansion!)
    const arenaImg = this.assets.arenas[arenaId];
    const inTimeStop = (sim.timeStopFrames ?? 0) > 0;
    const inDomain = (sim.domainFrames ?? 0) > 0 && sim.domainSlot !== null;
    const domainCaster = inDomain && sim.domainSlot !== null ? sim.fighters[sim.domainSlot] : null;
    const domainActive = Boolean(
      domainCaster &&
        (domainCaster.action !== 'special' ||
          domainCaster.actionFrame >= domainCaster.config.moves.special.startup)
    );

    const isShrineDomain = Boolean(domainCaster && domainCaster.config.id === 'sukuna');
    const isDeathNoteDomain = Boolean(domainCaster && domainCaster.config.id === 'light');
    if (inDomain && domainActive && isDeathNoteDomain && this.assets.deathNoteBg) {
      ctx.save();
      const zoom = 1.04 + Math.sin(tick * 0.04) * 0.025;
      const zw = STAGE_WIDTH * zoom;
      const zh = STAGE_HEIGHT * zoom;
      ctx.drawImage(this.assets.deathNoteBg, (STAGE_WIDTH - zw) / 2, (STAGE_HEIGHT - zh) / 2, zw, zh);
      ctx.fillStyle = `rgba(127, 29, 29, ${0.14 + Math.sin(tick * 0.24) * 0.06})`;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      ctx.restore();
    } else if (inDomain && domainActive && isShrineDomain && this.assets.shrineBg) {
      ctx.save();
      const zoom = 1.04 + Math.sin(tick * 0.045) * 0.025;
      const zw = STAGE_WIDTH * zoom;
      const zh = STAGE_HEIGHT * zoom;
      ctx.drawImage(this.assets.shrineBg, (STAGE_WIDTH - zw) / 2, (STAGE_HEIGHT - zh) / 2, zw, zh);
      ctx.fillStyle = `rgba(185, 28, 28, ${0.10 + Math.sin(tick * 0.22) * 0.05})`;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      ctx.restore();
    } else if (inDomain && domainActive && this.assets.domainBg) {
      ctx.save();
      // Subtle breathing cosmic zoom into the Infinite Void singularity!
      const zoom = 1.04 + Math.sin(tick * 0.05) * 0.025;
      const zw = STAGE_WIDTH * zoom;
      const zh = STAGE_HEIGHT * zoom;
      ctx.drawImage(this.assets.domainBg, (STAGE_WIDTH - zw) / 2, (STAGE_HEIGHT - zh) / 2, zw, zh);
      ctx.fillStyle = `rgba(56, 189, 248, ${0.06 + Math.sin(tick * 0.25) * 0.04})`;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      ctx.restore();
    } else if (arenaImg) {
      if (inTimeStop) {
        ctx.save();
        ctx.filter = 'grayscale(0.92) contrast(1.22) brightness(0.68) hue-rotate(190deg)';
        ctx.drawImage(arenaImg, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
        ctx.restore();
      } else {
        ctx.drawImage(arenaImg, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      }
    } else {
      ctx.fillStyle = '#111827';
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    }

    // Time Stop "THE WORLD" giant rotating clock ripple overlay!
    if (inTimeStop && sim.timeStopSlot !== null) {
      const caster = sim.fighters[sim.timeStopSlot];
      ctx.save();
      ctx.fillStyle = 'rgba(30, 27, 75, 0.34)';
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
      const r = 160 + Math.sin(tick * 0.2) * 18;
      ctx.strokeStyle = 'rgba(250, 204, 21, 0.45)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(caster.x, FLOOR_Y + caster.y - 108, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(129, 140, 248, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(caster.x, FLOOR_Y + caster.y - 108, r * 1.45, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Dramatic super-flash darken (crimson tint for Yujiro Hanma & Sukuna!)
    if (sim.superFlashFrames > 0) {
      const flashFighter = sim.superFlashSlot !== null ? sim.fighters[sim.superFlashSlot] : null;
      ctx.fillStyle =
        flashFighter?.config.id === 'yujiro' ||
        flashFighter?.config.id === 'sukuna' ||
        flashFighter?.config.id === 'light'
          ? 'rgba(46, 4, 10, 0.78)'
          : flashFighter?.config.id === 'madara'
            ? 'rgba(6, 18, 56, 0.78)'
            : 'rgba(0, 8, 28, 0.72)';
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    }

    // 2. Ground shadows
    for (const f of sim.fighters) {
      const airScale = Math.max(0.45, 1 + f.y / 320);
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.beginPath();
      ctx.ellipse(f.x, FLOOR_Y + 4, 48 * airScale, 12 * airScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 3. Afterimages (Kuro dash)
    for (const f of sim.fighters) {
      for (const ai of f.afterimages) {
        this.drawFighterSprite(
          f.config.id,
          ai.pose,
          ai.x,
          FLOOR_Y + ai.y,
          ai.facing,
          f.config.scale,
          { alpha: ai.alpha * 0.65, tint: ai.tint }
        );
      }
    }

    // 4. Fighters (draw attacking fighter on top)
    const order =
      sim.fighters[0].action === 'hitstun' || sim.fighters[0].action === 'ko'
        ? [sim.fighters[0], sim.fighters[1]]
        : [sim.fighters[1], sim.fighters[0]];

    for (const f of order) {
      const resolved = this.resolvePose(f);
      const drawX = f.x + (resolved.offsetX ?? 0) * f.facing;
      const drawY = FLOOR_Y + f.y + (resolved.offsetY ?? 0);

      // P1 / P2 indicator arrow above head in 2P mirror match
      if (sim.fighters[0].config.id === sim.fighters[1].config.id) {
        this.drawText(
          f.slot === 0 ? 'P1' : 'P2',
          f.x,
          FLOOR_Y + f.y - 210,
          10,
          f.slot === 0 ? '#fde047' : '#38bdf8',
          'center',
          '#000',
          3
        );
      }

      const showOgreAura =
        f.config.id === 'yujiro' &&
        ((f.redAuraFrames ?? 0) > 0 ||
          (f.action === 'special' &&
            f.actionFrame < f.config.moves.special.startup + f.config.moves.special.active));

      if (showOgreAura) {
        this.drawRedDemonAura(f, drawX, drawY, tick, true);
      }

      // Draw Madara's crimson Sharingan aura & spinning 3-tomoe eye emblem when Sharingan is ON!
      if (f.config.id === 'madara' && f.sharinganOn) {
        this.drawSharinganAura(f, drawX, drawY, tick);
      }

      // Draw Madara's towering Perfect Blue Susanoo armor behind/around him for 10 seconds!
      if (f.config.id === 'madara' && (f.susanooFrames ?? 0) > 0) {
        this.drawMadaraSusanoo(f, drawX, drawY, tick);
      }

      // Draw Madara's colossal Ten-Tails (Juubi) summon during [M] action!
      if (f.config.id === 'madara' && f.action === 'juubi_summon') {
        this.drawMadaraJuubi(f, drawX, drawY, tick);
      }

      // Draw Star Platinum IDLE behind Jotaro when Stand Mode is ON (and not currently attacking!)
      if (
        f.config.id === 'jotaro' &&
        f.standOn &&
        !(f.standAttackTimer && f.standAttackTimer > 0)
      ) {
        this.drawStarPlatinum(
          f,
          'stand_idle',
          drawX - f.facing * 56,
          drawY - 22 + Math.sin(tick * 0.1) * 7,
          0.78,
          tick
        );
      }

      const freezeTint =
        inTimeStop && sim.timeStopSlot !== null && f.slot !== sim.timeStopSlot;
      if (freezeTint) {
        ctx.save();
        ctx.filter = 'grayscale(0.95) brightness(0.86) contrast(1.18)';
      }

      const showSukunaThrone =
        f.config.id === 'sukuna' &&
        inDomain &&
        domainActive &&
        sim.domainSlot === f.slot &&
        Boolean(this.assets.vfx.sukuna_throne);
      const showSukunaSprint =
        f.config.id === 'sukuna' &&
        f.action === 'black_flash' &&
        f.blackFlashPhase === 'dash' &&
        Boolean(this.assets.vfx.sukuna_sprint);

      if (showSukunaThrone) {
        const throneImg = this.assets.vfx.sukuna_throne;
        const tMeta = this.assets.manifest.vfx?.sukuna_throne;
        const tw = (tMeta?.w ?? throneImg.width) * 1.1;
        const th = (tMeta?.h ?? throneImg.height) * 1.1;
        ctx.save();
        // Ominous dark crimson throne aura behind the horned skull throne!
        const tGlow = ctx.createRadialGradient(drawX, drawY - 135, 20, drawX, drawY - 135, 195);
        tGlow.addColorStop(0, 'rgba(220, 38, 38, 0.45)');
        tGlow.addColorStop(0.6, 'rgba(127, 29, 29, 0.25)');
        tGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = tGlow;
        ctx.beginPath();
        ctx.arc(drawX, drawY - 135, 195, 0, Math.PI * 2);
        ctx.fill();

        ctx.imageSmoothingEnabled = false;
        ctx.translate(Math.round(drawX), Math.round(drawY + 8));
        ctx.scale(f.facing === -1 ? -1 : 1, 1);
        ctx.drawImage(throneImg, -Math.round(tw / 2), -Math.round(th), Math.round(tw), Math.round(th));
        ctx.restore();
      } else if (showSukunaSprint) {
        const spImg = this.assets.vfx.sukuna_sprint;
        const spMeta = this.assets.manifest.vfx?.sukuna_sprint;
        const sw = (spMeta?.w ?? spImg.width) * f.config.scale;
        const sh = (spMeta?.h ?? spImg.height) * f.config.scale;
        ctx.save();
        ctx.imageSmoothingEnabled = false;
        ctx.translate(Math.round(drawX), Math.round(drawY));
        ctx.scale(f.facing, 1);
        ctx.drawImage(spImg, -Math.round((spMeta?.anchorX ?? spImg.width / 2) * f.config.scale), -Math.round(sh), Math.round(sw), Math.round(sh));
        ctx.restore();
      } else {
        this.drawFighterSprite(
          f.config.id,
          resolved.pose,
          drawX,
          drawY,
          f.facing,
          f.config.scale,
          {
            flash: f.flashFrames > 0,
            rotation: resolved.rotation,
            scaleX: resolved.scaleX,
            scaleY: resolved.scaleY,
          }
        );
      }

      if (freezeTint) {
        ctx.restore();
      }

      // Draw Star Platinum ATTACKING in front of Jotaro (Stand-ON normals, Star Finger, or ORA ORA Time Stop!)
      if (
        f.config.id === 'jotaro' &&
        (f.standAttackTimer ?? 0) > 0 &&
        f.standAttackPose
      ) {
        const spX = f.standAttackX && f.standAttackX > 0 ? f.standAttackX : drawX + f.facing * 64;
        this.drawStarPlatinum(
          f,
          f.standAttackPose,
          spX,
          drawY - 6,
          0.95,
          tick
        );
        // Floating comic "ORA!" callouts during Time Stop ORA ORA rush!
        if (f.action === 'special' && (f.oraCount ?? 0) > 0 && f.actionFrame >= f.config.moves.special.startup) {
          const oraIdx = f.oraCount ?? 0;
          const ox = spX + f.facing * 72 + Math.sin(tick * 1.4) * 28;
          const oy = drawY - 128 + Math.cos(tick * 1.9) * 38;
          this.drawText(
            oraIdx >= 11 ? 'ORA!!' : 'ORA!',
            ox,
            oy,
            oraIdx >= 11 ? 22 : 14,
            tick % 4 < 2 ? '#fde047' : '#a5b4fc',
            'center',
            '#1e1b4b',
            5
          );
        }
      }

      if (showOgreAura) {
        this.drawRedDemonAura(f, drawX, drawY, tick, false);
      }

      if (resolved.slashArc) {
        this.drawSlashOverlay(f, resolved.slashArc);
      }

      // Gojo's HOLLOW PURPLE merging animation: Blue (Ao) + Red (Aka) visibly converge into Purple!
      if (
        f.config.id === 'gojo' &&
        f.action === 'heavy_punch' &&
        f.actionFrame < f.config.moves.heavy_punch.startup
      ) {
        this.drawHollowPurpleMerge(f, drawX, drawY, tick);
      }

      // Sukuna's FIRE ARROW (Fūga) drawing VFX directly between his outstretched archer hands!
      if (
        f.config.id === 'sukuna' &&
        f.action === 'heavy_punch' &&
        f.actionFrame < f.config.moves.heavy_punch.startup
      ) {
        this.drawFireArrowCharge(f, drawX, drawY, tick);
      }

      // Sukuna's BLACK FLASH (Kokusen) black & crimson spatial-distortion lightning explosion!
      if (
        f.config.id === 'sukuna' &&
        f.action === 'black_flash' &&
        f.blackFlashPhase === 'hit' &&
        f.actionFrame < 20
      ) {
        this.drawBlackFlashImpact(f, drawX, drawY, tick);
      }

      // Light Yagami's Blood Note [M] maniacal laugh + blood-written paper overlay!
      if (
        f.config.id === 'light' &&
        f.action === 'blood_note' &&
        f.bloodNotePhase === 'write'
      ) {
        const opp = sim.fighters[f.slot === 0 ? 1 : 0];
        this.drawLightBloodNote(f, opp, drawX, drawY, tick);
      }

      // Domain Expansion victim aura (Gojo Six Eyes halo, Sukuna crimson slash bind, or Light Death Note heartbeat!)
      if (inDomain && domainActive && sim.domainSlot !== null && f.slot !== sim.domainSlot) {
        ctx.save();
        const hx = Math.round(f.x);
        if (isDeathNoteDomain) {
          const cy = Math.round(FLOOR_Y + f.y - 122);
          const pulseR = 44 + Math.abs(Math.sin(tick * 0.45)) * 28;
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.85)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(hx, cy, pulseR, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(254, 202, 202, 0.65)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(hx, cy, pulseR * 0.65, 0, Math.PI * 2);
          ctx.stroke();
        } else if (isShrineDomain) {
          const cy = Math.round(FLOOR_Y + f.y - 112);
          ctx.strokeStyle = 'rgba(220, 38, 38, 0.72)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(hx, cy, 62 + Math.sin(tick * 0.4) * 8, 0, Math.PI * 2);
          ctx.stroke();
        } else {
          const hy = Math.round(FLOOR_Y + f.y - 150);
          const rr = 38 + Math.sin(tick * 0.35) * 8;
          ctx.strokeStyle = 'rgba(224, 242, 254, 0.85)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.ellipse(hx, hy, rr * 1.4, rr * 0.42, tick * 0.08, 0, Math.PI * 2);
          ctx.stroke();
          ctx.strokeStyle = 'rgba(192, 132, 252, 0.72)';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(hx, hy, rr * 1.2, rr * 0.36, -tick * 0.1, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Dedicated electric crescent sprite during Kuro's Raikiri Dash active frames
      if (
        f.config.id === 'kuro' &&
        f.action === 'special' &&
        f.actionFrame >= f.config.moves.special.startup &&
        f.actionFrame < f.config.moves.special.startup + f.config.moves.special.active
      ) {
        const frameKey = Math.floor(f.actionFrame / 3) % 2 === 0 ? 'raikiri_1' : 'raikiri_2';
        const vfxImg = this.assets.vfx[frameKey];
        if (vfxImg) {
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.translate(Math.round(f.x + f.facing * 56), Math.round(FLOOR_Y + f.y - 104));
          ctx.scale(f.facing, 1);
          ctx.drawImage(vfxImg, -vfxImg.width / 2, -vfxImg.height / 2);
          ctx.restore();
        }
      }

      // Dedicated M16 muzzle flash & live 22-shot counter for Bolsonaro!
      if (f.config.id === 'bolsonaro' && f.action === 'special') {
        const move = f.config.moves.special;
        if ((f.muzzleFlashFrames ?? 0) > 0) {
          const frameKey = (f.m16ShotsFired ?? 0) % 2 === 0 ? 'muzzle_1' : 'muzzle_2';
          const muzzleImg = this.assets.vfx[frameKey];
          if (muzzleImg) {
            ctx.save();
            ctx.imageSmoothingEnabled = false;
            ctx.translate(Math.round(drawX + f.facing * 116), Math.round(drawY - 146));
            ctx.scale(f.facing, 1);
            ctx.drawImage(muzzleImg, -6, -muzzleImg.height / 2);
            ctx.restore();
          }
        }
        const shots = f.m16ShotsFired ?? 0;
        if (f.actionFrame >= move.startup && shots > 0 && shots <= 22) {
          const total = move.totalShots ?? 22;
          const badgeY = drawY - 216;
          ctx.save();
          ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
          ctx.strokeStyle = shots === total ? '#22c55e' : '#facc15';
          ctx.lineWidth = 2;
          ctx.fillRect(f.x - 54, badgeY - 13, 108, 24);
          ctx.strokeRect(f.x - 54, badgeY - 13, 108, 24);
          this.drawText(
            `${shots}/${total} TIROS`,
            f.x,
            badgeY - 1,
            8.5,
            shots === total ? '#4ade80' : '#fde047',
            'center',
            '#000',
            3
          );
          ctx.restore();
        }
      }

      // Training mode hitbox/hurtbox debug overlay
      if (sim.showHitboxes) {
        const hurt = sim.getHurtbox(f);
        ctx.save();
        ctx.strokeStyle = '#22c55e';
        ctx.fillStyle = 'rgba(34, 197, 94, 0.2)';
        ctx.lineWidth = 2;
        ctx.fillRect(hurt.x, hurt.y, hurt.w, hurt.h);
        ctx.strokeRect(hurt.x, hurt.y, hurt.w, hurt.h);

        const hit = sim.getActiveHitbox(f);
        if (hit) {
          ctx.strokeStyle = '#ef4444';
          ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
          ctx.fillRect(hit.x, hit.y, hit.w, hit.h);
          ctx.strokeRect(hit.x, hit.y, hit.w, hit.h);
        }
        ctx.restore();
      }
    }

    // 5. Projectiles & Continuous Beams (Hadou Wave, IMPOSTO, Kamehameha!)
    for (const p of sim.projectiles) {
      this.drawProjectile(p);
    }
    for (const b of sim.beams) {
      this.drawBeam(b);
    }

    // 6. Particles
    for (const p of sim.particles) {
      this.drawParticle(p);
    }

    // 6.5 Speech Bubbles
    for (const sb of sim.speechBubbles) {
      const owner = sim.fighters[sb.ownerSlot];
      if (owner) this.drawSpeechBubble(owner, sb);
    }

    ctx.restore();

    // 6.8 Anime Cut-In Banner for Gojo's MURYŌ KŪSHO, Sukuna's FUKUMA MIZUSHI, or Light's DEATH NOTE!
    if (
      inDomain &&
      domainCaster &&
      domainCaster.action === 'special' &&
      domainCaster.actionFrame < domainCaster.config.moves.special.startup
    ) {
      if (domainCaster.config.id === 'light') {
        this.drawLightDomainCutIn(domainCaster, tick);
      } else if (domainCaster.config.id === 'sukuna') {
        this.drawSukunaDomainCutIn(domainCaster, tick);
      } else {
        this.drawGojoDomainCutIn(domainCaster, tick);
      }
    }

    // 6.9 Active Death Note open page overlay writing opponent's name in crimson!
    if (inDomain && domainActive && isDeathNoteDomain && domainCaster) {
      const opp = sim.fighters[domainCaster.slot === 0 ? 1 : 0];
      this.drawActiveDeathNotePage(domainCaster, opp, tick);
    }

    // 7. HUD (unshaken)
    this.drawHud(sim, inputHistoryP1, muted, tick, onlinePingMs);

    // 8. Center Banner (ROUND 1, FIGHT!, K.O.!, WINS)
    if (sim.bannerText) {
      ctx.save();
      ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
      ctx.fillRect(0, STAGE_HEIGHT / 2 - 58, STAGE_WIDTH, 116);
      this.drawText(
        sim.bannerText,
        STAGE_WIDTH / 2,
        STAGE_HEIGHT / 2 - (sim.bannerSubtext ? 12 : 0),
        42,
        sim.bannerText === 'K.O.!' ? '#ff3b30' : '#fde047',
        'center',
        '#000000',
        8
      );
      if (sim.bannerSubtext) {
        this.drawText(
          sim.bannerSubtext,
          STAGE_WIDTH / 2,
          STAGE_HEIGHT / 2 + 34,
          15,
          '#ffffff',
          'center',
          '#000000',
          4
        );
      }
      ctx.restore();
    }

    // Subtle CRT scanlines
    this.drawScanlines();
  }

  private drawStarPlatinum(
    owner: FighterRuntime,
    poseKey: string,
    x: number,
    y: number,
    alpha: number,
    tick: number
  ): void {
    const img = this.assets.vfx[poseKey];
    const meta = this.assets.manifest.vfx?.[poseKey];
    if (!img || !meta) return;

    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    // Radiant indigo/gold Stand spirit glow behind Star Platinum
    const glow = ctx.createRadialGradient(x, y - 102, 10, x, y - 102, 108);
    glow.addColorStop(0, `rgba(129, 140, 248, ${0.42 * alpha})`);
    glow.addColorStop(0.6, `rgba(250, 204, 21, ${0.18 * alpha})`);
    glow.addColorStop(1, 'rgba(99, 102, 241, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y - 102, 108, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = Math.min(1, alpha + Math.sin(tick * 0.25) * 0.05);
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(owner.facing * owner.config.scale, owner.config.scale);
    ctx.drawImage(img, -Math.round(meta.anchorX), -meta.h, meta.w, meta.h);
    ctx.restore();
  }

  private drawBeam(b: BeamEffect): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    const prefix = b.beamPrefix || 'kame';
    if (prefix === 'starfinger') {
      const fIdx = (Math.floor(b.age / 2) % 3) + 1;
      const fingerImg = this.assets.vfx[`star_finger_${fIdx}`];
      ctx.translate(Math.round(b.x), Math.round(b.y));
      ctx.scale(b.facing, 1);
      if (fingerImg) {
        ctx.drawImage(fingerImg, 0, -fingerImg.height / 2, b.length, fingerImg.height);
      } else {
        ctx.fillStyle = '#818cf8';
        ctx.fillRect(0, -10, b.length, 20);
        ctx.fillStyle = '#fef08a';
        ctx.fillRect(0, -4, b.length, 8);
      }
      ctx.restore();
      return;
    }

    const frameIdx = (Math.floor(b.age / 3) % 2) + 1;
    const isBigBang = prefix === 'bigbang';
    const seg = this.assets.vfx[`${prefix}_beam_${frameIdx}`];
    const head = this.assets.vfx[`${prefix}_head_${frameIdx}`];
    const fade = b.age > b.duration - 8 ? Math.max(0, (b.duration - b.age) / 8) : 1;
    const scaleY = (0.9 + Math.sin(b.age * 0.9) * 0.12) * fade;

    ctx.globalAlpha = fade;
    ctx.translate(Math.round(b.x), Math.round(b.y));
    ctx.scale(b.facing, scaleY);

    // Outer DBZ energy aura (Purple for Big Bang Attack, Blue for Kamehameha)
    ctx.fillStyle = isBigBang
      ? 'rgba(168, 85, 247, 0.42)'
      : 'rgba(14, 165, 233, 0.35)';
    ctx.fillRect(0, -b.height * 0.72, b.length, b.height * 1.44);

    // Tiled 16-bit energy beam body
    if (seg) {
      for (let bx = 0; bx < b.length; bx += seg.width) {
        const drawW = Math.min(seg.width, b.length - bx);
        ctx.drawImage(seg, 0, 0, drawW, seg.height, bx, -seg.height / 2, drawW, seg.height);
      }
    } else {
      ctx.fillStyle = isBigBang ? '#a855f7' : '#38bdf8';
      ctx.fillRect(0, -b.height / 2, b.length, b.height);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, -b.height * 0.25, b.length, b.height * 0.5);
    }

    // Blazing origin sphere at palm + leading energy head
    if (head) {
      ctx.drawImage(head, -head.width * 0.38, -head.height / 2);
      ctx.drawImage(head, b.length - head.width * 0.52, -head.height / 2);
    }

    ctx.restore();
  }

  private drawProjectile(p: Projectile): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.imageSmoothingEnabled = false;

    const isImposto = p.spritePrefix === 'imposto';
    const isCrimson = p.spritePrefix === 'crimson';
    const isKnife = p.spritePrefix === 'knife';
    const isCloroquina = p.spritePrefix === 'cloroquina';
    const isBullet = p.spritePrefix === 'bullet';
    const isAirwave = p.spritePrefix === 'airwave';
    const isPurple = p.spritePrefix === 'purple';
    const isFireArrow = p.spritePrefix === 'firearrow';
    const isRyuk = p.spritePrefix === 'ryuk';
    const isMeteor = p.spritePrefix === 'meteor';

    if (isRyuk) {
      const cx = Math.round(p.x);
      const cy = Math.round(p.y);
      const dir = Math.sign(p.vx) || 1;
      const pulse = 1 + Math.sin(p.age * 0.65) * 0.05;

      // Dark Shinigami crimson shadow aura around Ryuk
      const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, p.radius * 2.1 * pulse);
      grad.addColorStop(0, 'rgba(220, 38, 38, 0.55)');
      grad.addColorStop(0.5, 'rgba(24, 24, 27, 0.65)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, p.radius * 2.1 * pulse, 0, Math.PI * 2);
      ctx.fill();

      const ryukImg = this.assets.vfx.ryuk_attack;
      if (ryukImg) {
        ctx.translate(cx, cy);
        ctx.scale(dir * 0.78 * pulse, 0.78 * pulse);
        ctx.drawImage(ryukImg, Math.round(-ryukImg.width / 2), Math.round(-ryukImg.height / 2));
      } else {
        ctx.fillStyle = '#991b1b';
        ctx.beginPath();
        ctx.arc(cx, cy, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (isMeteor) {
      const cx = Math.round(p.x);
      const cy = Math.round(p.y);
      const dir = Math.sign(p.vx) || 1;
      const pulse = 1 + Math.sin(p.age * 0.7) * 0.06;

      // Blazing Tengai Shinsei molten halo around the colossal meteor
      const grad = ctx.createRadialGradient(cx + dir * 10, cy, 12, cx, cy, p.radius * 2.25 * pulse);
      grad.addColorStop(0, 'rgba(255, 251, 235, 0.92)');
      grad.addColorStop(0.32, 'rgba(251, 146, 60, 0.76)');
      grad.addColorStop(0.68, 'rgba(185, 28, 28, 0.42)');
      grad.addColorStop(1, 'rgba(69, 10, 10, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, p.radius * 2.25 * pulse, 0, Math.PI * 2);
      ctx.fill();

      const meteorImg = this.assets.vfx.madara_meteor;
      if (meteorImg) {
        ctx.translate(cx, cy);
        ctx.scale(dir * 1.12 * pulse, 1.12 * pulse);
        ctx.drawImage(meteorImg, Math.round(-meteorImg.width / 2), Math.round(-meteorImg.height / 2));
      } else {
        ctx.fillStyle = '#ea580c';
        ctx.beginPath();
        ctx.arc(cx, cy, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (isFireArrow) {
      const cx = Math.round(p.x);
      const cy = Math.round(p.y);
      const dir = Math.sign(p.vx) || 1;
      const pulse = 1 + Math.sin(p.age * 0.85) * 0.06;

      // Blazing molten orange-red outer halo behind the Fire Arrow (Fūga)
      const grad = ctx.createRadialGradient(cx + dir * 18, cy, 8, cx, cy, p.radius * 2.2 * pulse);
      grad.addColorStop(0, 'rgba(255, 251, 235, 0.92)');
      grad.addColorStop(0.32, 'rgba(251, 146, 60, 0.72)');
      grad.addColorStop(0.68, 'rgba(220, 38, 38, 0.42)');
      grad.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, p.radius * 2.2 * pulse, 0, Math.PI * 2);
      ctx.fill();

      const arrowImg = this.assets.vfx.fire_arrow;
      if (arrowImg) {
        ctx.translate(cx, cy);
        ctx.scale(dir * pulse, pulse);
        ctx.drawImage(arrowImg, Math.round(-arrowImg.width * 0.54), Math.round(-arrowImg.height / 2));
      } else {
        ctx.fillStyle = '#f97316';
        ctx.beginPath();
        ctx.arc(cx, cy, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    if (isPurple) {
      // Iconic Hollow Purple (Vazio Roxo) roaring void sphere!
      const cx = Math.round(p.x);
      const cy = Math.round(p.y);
      const r = p.radius;
      const pulse = 1 + Math.sin(p.age * 0.85) * 0.09;

      // Wide electric violet outer distortion halo
      const outer = ctx.createRadialGradient(cx, cy, r * 0.25, cx, cy, r * 2.15 * pulse);
      outer.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
      outer.addColorStop(0.24, 'rgba(217, 70, 239, 0.92)');
      outer.addColorStop(0.54, 'rgba(126, 34, 206, 0.72)');
      outer.addColorStop(0.8, 'rgba(88, 28, 135, 0.28)');
      outer.addColorStop(1, 'rgba(59, 7, 100, 0)');
      ctx.fillStyle = outer;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 2.15 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Rotating cosmic void energy rings around Hollow Purple
      ctx.save();
      ctx.strokeStyle = 'rgba(245, 208, 254, 0.85)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 1.25 * pulse, r * 0.56, p.age * 0.28, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, r * 1.15, r * 0.45, -p.age * 0.34, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Dark imaginary-mass inner core with blazing magenta rim
      const core = ctx.createRadialGradient(cx, cy, 4, cx, cy, r * 0.92 * pulse);
      core.addColorStop(0, '#090018');
      core.addColorStop(0.58, '#4c1d95');
      core.addColorStop(0.82, '#e879f9');
      core.addColorStop(1, '#ffffff');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.92 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Crackling magenta lightning arcs tearing around the orb
      for (let b = 0; b < 3; b++) {
        const a = p.age * 0.5 + b * 2.1;
        ctx.strokeStyle = b === 0 ? '#fdf4ff' : '#e879f9';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6);
        ctx.lineTo(cx + Math.cos(a + 0.5) * r * 1.35, cy + Math.sin(a + 0.5) * r * 1.35);
        ctx.lineTo(cx + Math.cos(a + 1.0) * r * 0.85, cy + Math.sin(a + 1.0) * r * 0.85);
        ctx.stroke();
      }

      ctx.restore();
      return;
    }

    const frameCount = isKnife || isBullet ? 2 : 3;
    const frameIdx = (Math.floor(p.age / (isBullet ? 2 : 4)) % frameCount) + 1;
    const sprite = this.assets.vfx[`${p.spritePrefix}_${frameIdx}`];
    const dir = Math.sign(p.vx) || 1;

    if (sprite) {
      if (!isKnife && !isBullet) {
        // Subtle ambient energy halo behind energy / Cloroquina / Air-pressure projectiles
        const grad = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, p.radius * 1.65);
        if (isAirwave) {
          grad.addColorStop(0, 'rgba(255, 255, 255, 0.58)');
          grad.addColorStop(0.55, 'rgba(239, 68, 68, 0.28)');
          grad.addColorStop(1, 'rgba(220, 38, 38, 0)');
        } else if (isCloroquina) {
          grad.addColorStop(0, 'rgba(56, 189, 248, 0.55)');
          grad.addColorStop(0.55, 'rgba(250, 204, 21, 0.25)');
          grad.addColorStop(1, 'rgba(34, 197, 94, 0)');
        } else if (isImposto) {
          grad.addColorStop(0, 'rgba(250, 204, 21, 0.55)');
          grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
        } else if (isCrimson) {
          grad.addColorStop(0, 'rgba(244, 63, 94, 0.65)');
          grad.addColorStop(1, 'rgba(88, 28, 135, 0)');
        } else {
          grad.addColorStop(0, 'rgba(125, 211, 252, 0.55)');
          grad.addColorStop(1, 'rgba(14, 165, 233, 0)');
        }
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius * 1.65, 0, Math.PI * 2);
        ctx.fill();
      }

      // Dedicated 16-bit animated projectile sprite
      // Keep "IMPOSTO" text readable left-to-right even when fired leftward!
      const pulse = isBullet ? (p.isFinisher ? 1.3 : 1.0) : 1 + Math.sin(p.age * 0.5) * 0.05;
      ctx.translate(Math.round(p.x), Math.round(p.y));
      ctx.scale((isImposto ? 1 : dir) * (isAirwave ? pulse * 1.08 : pulse), isAirwave ? pulse * 0.96 : pulse);
      ctx.drawImage(
        sprite,
        Math.round(-sprite.width * (isImposto ? 0.5 : isBullet ? 0.8 : 0.6)),
        Math.round(-sprite.height / 2)
      );
    } else {
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawHollowPurpleMerge(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const ctx = this.ctx;
    const startup = Math.max(1, f.config.moves.heavy_punch.startup);
    const t = Math.min(1, f.actionFrame / startup);
    const cx = drawX + f.facing * 94;
    const cy = drawY - 144;

    // Ease Blue (Ao) and Red (Aka) spiraling inward to collide at t=0.85..1.0!
    const sep = Math.max(0, 1 - t * 1.15) * 58;
    const angle = -0.35 + t * Math.PI * 2.15;
    const bx = cx - Math.cos(angle) * sep;
    const by = cy - Math.sin(angle) * sep * 0.72;
    const rx = cx + Math.cos(angle) * sep;
    const ry = cy + Math.sin(angle) * sep * 0.72;

    ctx.save();
    // Phase 1: distinct BLUE (Ao) & RED (Aka) glowing spheres approaching
    const orbR = 16 + t * 9;
    if (t < 0.92) {
      const fade = t > 0.78 ? Math.max(0, 1 - (t - 0.78) / 0.14) : 1;
      ctx.globalAlpha = fade;

      // Lapse: Blue (Ao)
      const bg = ctx.createRadialGradient(bx, by, 2, bx, by, orbR * 2.1);
      bg.addColorStop(0, '#ffffff');
      bg.addColorStop(0.28, '#38bdf8');
      bg.addColorStop(0.65, 'rgba(29, 78, 216, 0.75)');
      bg.addColorStop(1, 'rgba(30, 58, 138, 0)');
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.arc(bx, by, orbR * 2.1, 0, Math.PI * 2);
      ctx.fill();

      // Reversal: Red (Aka)
      const rg = ctx.createRadialGradient(rx, ry, 2, rx, ry, orbR * 2.1);
      rg.addColorStop(0, '#ffffff');
      rg.addColorStop(0.28, '#f87171');
      rg.addColorStop(0.65, 'rgba(220, 38, 38, 0.78)');
      rg.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(rx, ry, orbR * 2.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Phase 2: Violet fusion flash when Blue & Red collide into HOLLOW PURPLE!
    if (t > 0.62) {
      const pt = (t - 0.62) / 0.38;
      const pr = 12 + pt * 38;
      ctx.globalAlpha = Math.min(1, pt * 1.35);
      const pg = ctx.createRadialGradient(cx, cy, 3, cx, cy, pr * 2.0);
      pg.addColorStop(0, '#ffffff');
      pg.addColorStop(0.32, '#e879f9');
      pg.addColorStop(0.68, 'rgba(126, 34, 206, 0.8)');
      pg.addColorStop(1, 'rgba(88, 28, 135, 0)');
      ctx.fillStyle = pg;
      ctx.beginPath();
      ctx.arc(cx, cy, pr * 2.0, 0, Math.PI * 2);
      ctx.fill();

      // Converging shock ring at collision moment
      ctx.strokeStyle = tick % 2 === 0 ? '#fdf4ff' : '#a855f7';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(cx, cy, pr * 1.15, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawGojoDomainCutIn(caster: FighterRuntime, tick: number): void {
    const ctx = this.ctx;
    const startup = Math.max(1, caster.config.moves.special.startup);
    const t = caster.actionFrame / startup;
    const slide = t < 0.18 ? t / 0.18 : t > 0.85 ? (1 - t) / 0.15 : 1;
    const bannerH = Math.round(146 * slide);
    const by = Math.round(STAGE_HEIGHT / 2 - bannerH / 2 - 20);

    ctx.save();
    // Dramatic dark cosmic slash strip across the middle of the screen
    ctx.fillStyle = 'rgba(2, 6, 23, 0.90)';
    ctx.fillRect(0, by, STAGE_WIDTH, bannerH);

    // Electric cyan borders top & bottom
    ctx.fillStyle = '#38bdf8';
    ctx.fillRect(0, by, STAGE_WIDTH, 4);
    ctx.fillRect(0, by + bannerH - 4, STAGE_WIDTH, 4);

    // Speedlines inside cut-in strip
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, by + 4, STAGE_WIDTH, Math.max(0, bannerH - 8));
    ctx.clip();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const ly = by + 12 + i * 11;
      const ox = ((tick * 24 + i * 127) % (STAGE_WIDTH + 240)) - 120;
      ctx.beginPath();
      ctx.moveTo(ox, ly);
      ctx.lineTo(ox + 180, ly);
      ctx.stroke();
    }

    // Iconic blindfold-pull Six Eye close-up portrait (`gojo/special_1.png`)!
    const portrait = this.assets.sprites.gojo?.special_1;
    if (portrait) {
      const px = caster.slot === 0 ? 155 : STAGE_WIDTH - 155;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(px, by + bannerH + 86);
      ctx.scale(caster.slot === 0 ? 1 : -1, 1);
      ctx.drawImage(portrait, -110, -295, 220, 305);
      ctx.restore();
    }

    const tx = caster.slot === 0 ? STAGE_WIDTH / 2 + 80 : STAGE_WIDTH / 2 - 80;
    this.drawText(
      'EXPANSÃO DE DOMÍNIO',
      tx,
      by + bannerH / 2 - 20,
      14,
      '#bae6fd',
      'center',
      '#020617',
      5
    );
    this.drawText(
      'MURYŌ KŪSHO',
      tx,
      by + bannerH / 2 + 18,
      28,
      tick % 6 < 3 ? '#ffffff' : '#38bdf8',
      'center',
      '#1e1b4b',
      7
    );
    ctx.restore();
    ctx.restore();
  }

  private drawFireArrowCharge(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const ctx = this.ctx;
    const startup = Math.max(1, f.config.moves.heavy_punch.startup);
    const t = Math.min(1, f.actionFrame / startup);
    const cx = drawX + f.facing * 88;
    const cy = drawY - 140;

    ctx.save();
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.scale(f.facing, 1);

    // Molten glowing bowstring flames arching behind outstretched fingers
    const bowH = 38 + t * 24;
    const glow = ctx.createRadialGradient(8, 0, 4, 8, 0, 48 + t * 32);
    glow.addColorStop(0, 'rgba(255, 251, 235, 0.95)');
    glow.addColorStop(0.35, 'rgba(251, 146, 60, 0.78)');
    glow.addColorStop(0.75, 'rgba(220, 38, 38, 0.35)');
    glow.addColorStop(1, 'rgba(127, 29, 29, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(8, 0, 48 + t * 32, 0, Math.PI * 2);
    ctx.fill();

    // Jagged flame arc matching Sukuna's bow-grip Fūga pose
    ctx.strokeStyle = tick % 2 === 0 ? '#fef08a' : '#f97316';
    ctx.lineWidth = 4 + t * 4;
    ctx.beginPath();
    ctx.moveTo(-26, -bowH);
    ctx.quadraticCurveTo(28 + t * 14, 0, -26, bowH);
    ctx.stroke();

    // Growing blazing arrowhead sprite right between his fingers!
    const arrowImg = this.assets.vfx.fire_arrow;
    if (arrowImg) {
      const sc = 0.28 + t * 0.54;
      ctx.globalAlpha = Math.min(1, 0.45 + t * 0.7);
      ctx.drawImage(
        arrowImg,
        Math.round(-arrowImg.width * sc * 0.42),
        Math.round(-arrowImg.height * sc * 0.5),
        Math.round(arrowImg.width * sc),
        Math.round(arrowImg.height * sc)
      );
    }
    ctx.restore();
  }

  private drawBlackFlashImpact(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const ctx = this.ctx;
    const ix = Math.round(drawX + f.facing * 98);
    const iy = Math.round(drawY - 122);
    const fade = Math.max(0, 1 - f.actionFrame / 20);

    ctx.save();
    // Brief spatial distortion blackout flash on the initial impact frames!
    if (f.actionFrame < 6) {
      ctx.fillStyle = `rgba(15, 0, 4, ${0.42 * (1 - f.actionFrame / 6)})`;
      ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    }

    ctx.globalAlpha = fade;
    // Explosive jagged BLACK & CRIMSON spatial lightning bolts!
    const seed = Math.floor(tick / 2);
    for (let b = 0; b < 7; b++) {
      const ang = (b / 7) * Math.PI * 2 + seed * 0.45;
      const len = 70 + ((b * 37 + seed * 19) % 75);
      const pts: Array<[number, number]> = [[ix, iy]];
      let px = ix;
      let py = iy;
      for (let s = 1; s <= 4; s++) {
        const frac = s / 4;
        const j = (Math.sin(seed * 4.1 + b * 7.3 + s * 3.1) * 26);
        px = ix + Math.cos(ang) * len * frac + Math.cos(ang + Math.PI / 2) * j;
        py = iy + Math.sin(ang) * len * frac + Math.sin(ang + Math.PI / 2) * j;
        pts.push([px, py]);
      }

      // Thick pitch-black outer lightning stroke
      ctx.beginPath();
      pts.forEach(([lx, ly], idx) => (idx === 0 ? ctx.moveTo(lx, ly) : ctx.lineTo(lx, ly)));
      ctx.strokeStyle = '#09090b';
      ctx.lineWidth = 10;
      ctx.lineJoin = 'miter';
      ctx.stroke();

      // Blazing crimson inner lightning core
      ctx.beginPath();
      pts.forEach(([lx, ly], idx) => (idx === 0 ? ctx.moveTo(lx, ly) : ctx.lineTo(lx, ly)));
      ctx.strokeStyle = b % 2 === 0 ? '#ef4444' : '#dc2626';
      ctx.lineWidth = 4;
      ctx.stroke();
    }

    // Core distortion flash spark
    ctx.fillStyle = '#09090b';
    ctx.beginPath();
    ctx.arc(ix, iy, 18 * fade + 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.restore();
  }

  private drawSukunaDomainCutIn(caster: FighterRuntime, tick: number): void {
    const ctx = this.ctx;
    const startup = Math.max(1, caster.config.moves.special.startup);
    const t = caster.actionFrame / startup;
    const slide = t < 0.18 ? t / 0.18 : t > 0.85 ? (1 - t) / 0.15 : 1;
    const bannerH = Math.round(148 * slide);
    const by = Math.round(STAGE_HEIGHT / 2 - bannerH / 2 - 20);

    ctx.save();
    ctx.fillStyle = 'rgba(24, 2, 6, 0.92)';
    ctx.fillRect(0, by, STAGE_WIDTH, bannerH);

    // Blood-crimson borders top & bottom
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, by, STAGE_WIDTH, 4);
    ctx.fillRect(0, by + bannerH - 4, STAGE_WIDTH, 4);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, by + 4, STAGE_WIDTH, Math.max(0, bannerH - 8));
    ctx.clip();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.38)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const ly = by + 12 + i * 11;
      const ox = ((tick * 28 + i * 131) % (STAGE_WIDTH + 240)) - 120;
      ctx.beginPath();
      ctx.moveTo(ox, ly);
      ctx.lineTo(ox + 190, ly);
      ctx.stroke();
    }

    // Terrifying red-eyed Heian Sukuna bust portrait (`sukuna/special_1.png`)!
    const portrait = this.assets.sprites.sukuna?.special_1;
    if (portrait) {
      const px = caster.slot === 0 ? 158 : STAGE_WIDTH - 158;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(px, by + bannerH + 54);
      ctx.scale(caster.slot === 0 ? 1 : -1, 1);
      ctx.drawImage(portrait, -118, -238, 236, 238);
      ctx.restore();
    }

    const tx = caster.slot === 0 ? STAGE_WIDTH / 2 + 82 : STAGE_WIDTH / 2 - 82;
    this.drawText(
      'EXPANSÃO DE DOMÍNIO',
      tx,
      by + bannerH / 2 - 20,
      14,
      '#fecaca',
      'center',
      '#090002',
      5
    );
    this.drawText(
      'FUKUMA MIZUSHI',
      tx,
      by + bannerH / 2 + 18,
      26,
      tick % 6 < 3 ? '#ffffff' : '#ef4444',
      'center',
      '#450a0a',
      7
    );
    ctx.restore();
    ctx.restore();
  }

  private drawLightDomainCutIn(caster: FighterRuntime, tick: number): void {
    const ctx = this.ctx;
    const startup = Math.max(1, caster.config.moves.special.startup);
    const t = caster.actionFrame / startup;
    const slide = t < 0.18 ? t / 0.18 : t > 0.85 ? (1 - t) / 0.15 : 1;
    const bannerH = Math.round(148 * slide);
    const by = Math.round(STAGE_HEIGHT / 2 - bannerH / 2 - 20);

    ctx.save();
    ctx.fillStyle = 'rgba(12, 2, 4, 0.94)';
    ctx.fillRect(0, by, STAGE_WIDTH, bannerH);

    ctx.fillStyle = '#dc2626';
    ctx.fillRect(0, by, STAGE_WIDTH, 4);
    ctx.fillRect(0, by + bannerH - 4, STAGE_WIDTH, 4);

    ctx.save();
    ctx.beginPath();
    ctx.rect(0, by + 4, STAGE_WIDTH, Math.max(0, bannerH - 8));
    ctx.clip();
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const ly = by + 12 + i * 11;
      const ox = ((tick * 24 + i * 139) % (STAGE_WIDTH + 240)) - 120;
      ctx.beginPath();
      ctx.moveTo(ox, ly);
      ctx.lineTo(ox + 170, ly);
      ctx.stroke();
    }

    const portrait = this.assets.sprites.light?.special_1;
    if (portrait) {
      const px = caster.slot === 0 ? 156 : STAGE_WIDTH - 156;
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.translate(px, by + bannerH + 62);
      ctx.scale(caster.slot === 0 ? 1 : -1, 1);
      ctx.drawImage(portrait, -110, -250, 220, 250);
      ctx.restore();
    }

    const tx = caster.slot === 0 ? STAGE_WIDTH / 2 + 80 : STAGE_WIDTH / 2 - 80;
    this.drawText(
      'DEUS DO NOVO MUNDO',
      tx,
      by + bannerH / 2 - 20,
      13,
      '#fecaca',
      'center',
      '#090002',
      5
    );
    this.drawText(
      'DEATH NOTE',
      tx,
      by + bannerH / 2 + 18,
      28,
      tick % 6 < 3 ? '#ffffff' : '#ef4444',
      'center',
      '#450a0a',
      7
    );
    ctx.restore();
    ctx.restore();
  }

  private drawActiveDeathNotePage(
    caster: FighterRuntime,
    opp: FighterRuntime,
    tick: number
  ): void {
    const ctx = this.ctx;
    const pw = 256;
    const ph = 86;
    const px = Math.round(STAGE_WIDTH / 2 - pw / 2);
    const py = 118;

    const progress =
      caster.action === 'special'
        ? Math.min(1, Math.max(0, (caster.actionFrame - caster.config.moves.special.startup) / 56))
        : 1;
    const targetName = opp.config.name;
    const charsShown = Math.max(1, Math.ceil(targetName.length * progress));
    const written = targetName.slice(0, charsShown);

    ctx.save();
    // Subtle dark leather cover behind open parchment page
    ctx.fillStyle = '#09090b';
    ctx.fillRect(px - 6, py - 5, pw + 12, ph + 10);
    ctx.strokeStyle = '#dc2626';
    ctx.lineWidth = 2;
    ctx.strokeRect(px - 6, py - 5, pw + 12, ph + 10);

    // Cream notebook sheet with ruled horizontal lines
    ctx.fillStyle = '#fef3c7';
    ctx.fillRect(px, py, pw, ph);
    ctx.strokeStyle = 'rgba(120, 113, 108, 0.35)';
    ctx.lineWidth = 1;
    for (let ly = py + 24; ly < py + ph; ly += 16) {
      ctx.beginPath();
      ctx.moveTo(px + 10, ly);
      ctx.lineTo(px + pw - 10, ly);
      ctx.stroke();
    }

    this.drawText('DEATH NOTE', STAGE_WIDTH / 2, py + 15, 9, '#18181b', 'center', '#fef3c7', 0);
    this.drawText(
      written,
      STAGE_WIDTH / 2,
      py + 46,
      19,
      tick % 6 < 3 ? '#991b1b' : '#dc2626',
      'center',
      '#450a0a',
      2
    );
    this.drawText(
      progress >= 1 ? 'ATAQUE CARDÍACO!' : 'ESCREVENDO...',
      STAGE_WIDTH / 2,
      py + 72,
      7.5,
      '#7f1d1d',
      'center',
      '#fef3c7',
      0
    );
    ctx.restore();
  }

  private drawLightBloodNote(
    f: FighterRuntime,
    opp: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const ctx = this.ctx;
    const shakeX = Math.sin(tick * 1.9) * 3;
    const shakeY = Math.cos(tick * 1.6) * 2;
    const laughImg = this.assets.vfx.light_laugh;
    if (laughImg) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.globalAlpha = 0.92;
      ctx.translate(Math.round(drawX - f.facing * 42 + shakeX), Math.round(drawY - 12 + shakeY));
      ctx.scale(f.facing * 0.92, 0.92);
      ctx.drawImage(laughImg, Math.round(-laughImg.width / 2), Math.round(-laughImg.height));
      ctx.restore();
    }

    // Torn blood-stained sheet floating in front of Light
    const sx = Math.round(drawX + f.facing * 68);
    const sy = Math.round(drawY - 134 + Math.sin(tick * 0.35) * 4);
    ctx.save();
    ctx.fillStyle = '#fefce8';
    ctx.strokeStyle = '#991b1b';
    ctx.lineWidth = 2;
    ctx.fillRect(sx - 44, sy - 20, 88, 40);
    ctx.strokeRect(sx - 44, sy - 20, 88, 40);
    this.drawText(opp.config.name, sx, sy, 8.5, '#b91c1c', 'center', '#fefce8', 0);
    this.drawText('AHAHAHA!', drawX, drawY - 216, 11, tick % 4 < 2 ? '#ef4444' : '#ffffff', 'center', '#09090b', 4);
    ctx.restore();
  }

  private drawSharinganAura(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const ctx = this.ctx;
    const hx = Math.round(drawX + f.facing * 6);
    const hy = Math.round(drawY - 150);
    ctx.save();
    const glow = ctx.createRadialGradient(hx, hy, 4, hx, hy, 56);
    glow.addColorStop(0, 'rgba(220, 38, 38, 0.42)');
    glow.addColorStop(1, 'rgba(220, 38, 38, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(hx, hy, 56, 0, Math.PI * 2);
    ctx.fill();

    // Spinning 3-tomoe Sharingan emblem behind Madara's head!
    ctx.translate(hx, hy);
    ctx.rotate(tick * 0.09);
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.72)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#09090b';
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * 18, Math.sin(a) * 18, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawMadaraSusanoo(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const isAttacking =
      f.action === 'light_punch' ||
      f.action === 'heavy_punch' ||
      f.action === 'light_kick' ||
      f.action === 'heavy_kick' ||
      f.action === 'crouch_lp' ||
      f.action === 'crouch_hp' ||
      f.action === 'crouch_lk' ||
      f.action === 'crouch_hk' ||
      f.action === 'jump_lp' ||
      f.action === 'jump_hp' ||
      f.action === 'jump_lk' ||
      f.action === 'jump_hk';

    const img =
      isAttacking && this.assets.vfx.madara_susanoo_slash
        ? this.assets.vfx.madara_susanoo_slash
        : this.assets.vfx.madara_susanoo;
    if (!img) return;

    const ctx = this.ctx;
    const pulse = 1 + Math.sin(tick * 0.14) * 0.025;
    const cx = Math.round(drawX - f.facing * (isAttacking ? -18 : 26));
    const cy = Math.round(drawY + 8);
    const fade = (f.susanooFrames ?? 0) < 60 ? Math.max(0.2, (f.susanooFrames ?? 0) / 60) : 0.84;

    ctx.save();
    // Cobalt-blue chakra aura glowing behind the Perfect Susanoo samurai
    const aura = ctx.createRadialGradient(cx, cy - 165, 24, cx, cy - 165, 215 * pulse);
    aura.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
    aura.addColorStop(0.55, 'rgba(37, 99, 235, 0.25)');
    aura.addColorStop(1, 'rgba(29, 78, 216, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(cx, cy - 165, 215 * pulse, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalAlpha = fade;
    ctx.imageSmoothingEnabled = false;
    ctx.translate(cx, cy);
    ctx.scale(f.facing * 1.28 * pulse, 1.28 * pulse);
    ctx.drawImage(img, Math.round(-img.width / 2), -img.height);
    ctx.restore();
  }

  private drawMadaraJuubi(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number
  ): void {
    const img = this.assets.vfx.madara_juubi;
    if (!img) return;

    const af = f.actionFrame;
    const enter = Math.min(1, af / 14);
    const exit = af > 50 ? Math.max(0, 1 - (af - 50) / 14) : 1;
    const lunge = (af >= 18 && af <= 24) || (af >= 30 && af <= 36) || (af >= 44 && af <= 50) ? 28 : 0;
    const sc = (0.78 + enter * 0.48) * (1 + Math.sin(tick * 0.35) * 0.03);
    const jx = Math.round(drawX + f.facing * (115 + lunge));
    const jy = Math.round(drawY + 12);

    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = Math.min(1, enter * 1.2) * exit;

    const aura = ctx.createRadialGradient(jx, jy - 135, 18, jx, jy - 135, 195);
    aura.addColorStop(0, 'rgba(220, 38, 38, 0.38)');
    aura.addColorStop(0.6, 'rgba(120, 113, 108, 0.25)');
    aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(jx, jy - 135, 195, 0, Math.PI * 2);
    ctx.fill();

    ctx.imageSmoothingEnabled = false;
    ctx.translate(jx, jy);
    ctx.scale(f.facing * sc, sc);
    ctx.drawImage(img, Math.round(-img.width / 2), -img.height);
    ctx.restore();
  }

  private drawRedDemonAura(
    f: FighterRuntime,
    drawX: number,
    drawY: number,
    tick: number,
    isBack: boolean
  ): void {
    const ctx = this.ctx;
    const isCharging =
      f.action === 'special' && f.actionFrame < f.config.moves.special.startup;
    const intensity = isCharging ? 1.0 : 0.72;
    const pulse = 1 + Math.sin(tick * 0.55) * 0.09;
    const cx = Math.round(drawX);
    const cy = Math.round(drawY - 102);

    ctx.save();
    if (isBack) {
      // Soft blazing crimson radial aura glow behind Yujiro
      const grad = ctx.createRadialGradient(cx, cy, 12, cx, cy, 138 * pulse);
      grad.addColorStop(0, `rgba(255, 70, 70, ${0.58 * intensity})`);
      grad.addColorStop(0.5, `rgba(220, 38, 38, ${0.36 * intensity})`);
      grad.addColorStop(1, 'rgba(127, 29, 29, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(cx, cy, 138 * pulse, 0, Math.PI * 2);
      ctx.fill();

      // Rising jagged red flame tongues around silhouette
      const tongues = 9;
      for (let i = 0; i < tongues; i++) {
        const angle = (i / (tongues - 1)) * Math.PI - Math.PI;
        const spreadX = Math.cos(angle) * 58;
        const wave = Math.sin(tick * 0.45 + i * 1.7) * 18;
        const height = (155 + (i % 2 === 0 ? 48 : 16) + wave) * (isCharging ? 1.12 : 0.9);
        const baseX = cx + spreadX;
        const baseY = drawY - 10;

        ctx.fillStyle = i % 2 === 0 ? `rgba(220, 38, 38, ${0.62 * intensity})` : `rgba(239, 68, 68, ${0.48 * intensity})`;
        ctx.beginPath();
        ctx.moveTo(baseX - 20, baseY);
        ctx.quadraticCurveTo(
          baseX + Math.sin(tick * 0.6 + i) * 16,
          baseY - height * 0.55,
          baseX + spreadX * 0.25 + wave * 0.4,
          baseY - height
        );
        ctx.quadraticCurveTo(
          baseX + 20 + Math.cos(tick * 0.5 + i) * 10,
          baseY - height * 0.45,
          baseX + 20,
          baseY
        );
        ctx.closePath();
        ctx.fill();
      }
    } else {
      // Crackling jagged RED LIGHTNING bolts snapping around Yujiro's body!
      const boltCount = isCharging ? 5 : 3;
      const seed = Math.floor(tick / 2);
      for (let b = 0; b < boltCount; b++) {
        const a0 = ((seed * 2.3 + b * 1.9) % (Math.PI * 2));
        const rStart = 42 + ((seed + b * 7) % 24);
        let px = cx + Math.cos(a0) * rStart;
        let py = cy + Math.sin(a0) * (rStart * 1.45);

        ctx.beginPath();
        ctx.moveTo(px, py);
        const pts: Array<[number, number]> = [[px, py]];
        for (let s = 0; s < 4; s++) {
          const jx = Math.sin(seed * 3.1 + b * 5.7 + s * 2.9) * 28;
          const jy = -18 + Math.cos(seed * 2.4 + b * 4.3 + s * 3.7) * 22;
          px += jx;
          py += jy;
          pts.push([px, py]);
          ctx.lineTo(px, py);
        }

        // Outer glowing red bolt
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.95 * intensity})`;
        ctx.lineWidth = isCharging ? 4.5 : 3.5;
        ctx.lineJoin = 'miter';
        ctx.stroke();

        // Crisp hot white-pink lightning core
        ctx.beginPath();
        pts.forEach(([lx, ly], idx) => (idx === 0 ? ctx.moveTo(lx, ly) : ctx.lineTo(lx, ly)));
        ctx.strokeStyle = `rgba(255, 228, 230, ${0.9 * intensity})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  private drawSpeechBubble(f: FighterRuntime, sb: SpeechBubble): void {
    const ctx = this.ctx;
    const fadeIn = Math.min(1, sb.age / 6);
    const fadeOut = sb.age > sb.duration - 16 ? Math.max(0, (sb.duration - sb.age) / 16) : 1;
    const alpha = fadeIn * fadeOut;
    if (alpha <= 0.02) return;

    const fontSize = 8;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `${fontSize}px "Press Start 2P", monospace`;
    const textW = Math.ceil(ctx.measureText(sb.text).width);
    const padX = 10;
    const boxW = textW + padX * 2;
    const boxH = 26;

    // Keep speech bubble cleanly inside the arena horizontal bounds
    const desiredX = f.x + f.facing * 26;
    const cx = Math.max(boxW / 2 + 16, Math.min(STAGE_WIDTH - boxW / 2 - 16, desiredX));
    const popY = Math.max(0, 8 - sb.age * 1.4);
    const topY = Math.max(114, FLOOR_Y + f.y - 238 - popY);
    const bx = Math.round(cx - boxW / 2);
    const by = Math.round(topY);

    // Comic white pixel bubble with crisp colored accent border
    ctx.fillStyle = '#fefce8';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.fillRect(bx, by, boxW, boxH);
    ctx.strokeRect(bx, by, boxW, boxH);

    // Thin inner accent highlight bar along the top edge
    ctx.fillStyle = sb.accentColor;
    ctx.fillRect(bx + 2, by + 2, boxW - 4, 3);

    // Pointer triangle pointing down toward fighter's head
    const tailX = Math.max(bx + 12, Math.min(bx + boxW - 12, Math.round(f.x)));
    ctx.fillStyle = '#fefce8';
    ctx.beginPath();
    ctx.moveTo(tailX - 6, by + boxH - 1);
    ctx.lineTo(tailX + 6, by + boxH - 1);
    ctx.lineTo(tailX, by + boxH + 9);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(tailX - 6, by + boxH);
    ctx.lineTo(tailX, by + boxH + 9);
    ctx.lineTo(tailX + 6, by + boxH);
    ctx.stroke();

    // Text inside bubble
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#0f172a';
    ctx.fillText(sb.text, Math.round(cx), by + boxH / 2 + 1.5);
    ctx.restore();
  }

  private drawParticle(p: Particle): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = p.alpha;
    if (p.kind === 'ring') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.stroke();
    } else if (p.kind === 'lightning') {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(p.x - p.size * 0.5, p.y - 6);
      ctx.lineTo(p.x, p.y + 4);
      ctx.lineTo(p.x + p.size * 0.5, p.y - 5);
      ctx.stroke();
    } else if (p.kind === 'slash') {
      // Razor-sharp Dismantle / Cleave anime slash arc!
      ctx.translate(Math.round(p.x), Math.round(p.y));
      ctx.rotate(p.angle ?? 0);
      const half = p.size / 2;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(2, 6 * p.alpha);
      ctx.beginPath();
      ctx.moveTo(-half, 0);
      ctx.lineTo(half, 0);
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1, 2.5 * p.alpha);
      ctx.beginPath();
      ctx.moveTo(-half * 0.72, 0);
      ctx.lineTo(half * 0.72, 0);
      ctx.stroke();
    } else if (p.kind === 'brass') {
      ctx.translate(Math.round(p.x), Math.round(p.y));
      ctx.rotate(p.angle ?? 0);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-4, -2.5, 8, 5);
      ctx.fillStyle = '#facc15';
      ctx.fillRect(-3, -1.5, 6, 3);
      ctx.fillStyle = '#fef9c3';
      ctx.fillRect(-3, -1.5, 6, 1);
    } else {
      ctx.fillStyle = p.color;
      ctx.fillRect(
        Math.round(p.x - p.size / 2),
        Math.round(p.y - p.size / 2),
        Math.round(p.size),
        Math.round(p.size)
      );
    }
    ctx.restore();
  }

  private drawHud(
    sim: FightSimulation,
    inputHistoryP1: InputHistoryEntry[],
    muted: boolean,
    tick: number,
    onlinePingMs?: number
  ): void {
    const ctx = this.ctx;
    const [p1, p2] = sim.fighters;

    const barW = 370;
    const barH = 26;
    const barY = 26;
    const p1X = 34;
    const p2X = STAGE_WIDTH - 34 - barW;

    // P1 Health Bar (drains right-to-left)
    this.drawHealthBar(p1, p1X, barY, barW, barH, true);
    // P2 Health Bar (drains left-to-right)
    this.drawHealthBar(p2, p2X, barY, barW, barH, false);

    // Center Timer Box
    ctx.save();
    ctx.fillStyle = '#0f172a';
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 3;
    ctx.fillRect(STAGE_WIDTH / 2 - 42, 16, 84, 48);
    ctx.strokeRect(STAGE_WIDTH / 2 - 42, 16, 84, 48);
    const secs =
      sim.mode === 'training'
        ? '∞'
        : String(Math.ceil(sim.roundTimerFrames / 60)).padStart(2, '0');
    this.drawText(secs, STAGE_WIDTH / 2, 42, 24, '#fde047', 'center', '#000', 4);
    ctx.restore();

    // Round Win Orbs
    if (sim.mode !== 'training') {
      for (let i = 0; i < 2; i++) {
        this.drawOrb(p1X + barW - 14 - i * 24, barY + barH + 16, p1.roundsWon > i, '#fde047');
        this.drawOrb(p2X + 14 + i * 24, barY + barH + 16, p2.roundsWon > i, '#fde047');
      }
    }

    // Names
    this.drawText(p1.config.name, p1X + 4, barY + barH + 17, 12, '#ffffff', 'left', '#000', 3);
    this.drawText(
      sim.mode === 'cpu' ? `${p2.config.name} (CPU)` : sim.mode === 'training' ? `${p2.config.name} (TREINO)` : p2.config.name,
      p2X + barW - 4,
      barY + barH + 17,
      12,
      '#ffffff',
      'right',
      '#000',
      3
    );

    // Combo Callouts
    if (p1.comboCount >= 2) {
      this.drawText(`${p1.comboCount} HITS!`, 110, 146, 20, '#fde047', 'left', '#000', 5);
    }
    if (p2.comboCount >= 2) {
      this.drawText(`${p2.comboCount} HITS!`, STAGE_WIDTH - 110, 146, 20, '#38bdf8', 'right', '#000', 5);
    }

    // Top-HUD Special Meters (placed cleanly under HP bars so mobile analog stick & buttons never cover them!)
    this.drawSpecialMeter(p1, 34, 86, 236, 13, true, tick);
    this.drawSpecialMeter(p2, STAGE_WIDTH - 34 - 236, 86, 236, 13, false, tick);

    // Training Mode Input History + Hint
    if (sim.mode === 'training') {
      ctx.save();
      ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
      ctx.fillRect(14, 96, 132, 240);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.strokeRect(14, 96, 132, 240);
      this.drawText('INPUTS', 80, 112, 9, '#38bdf8', 'center', '#000', 2);

      inputHistoryP1.slice(0, 9).forEach((entry, idx) => {
        const ry = 134 + idx * 22;
        const arrow = DIR_ARROWS[entry.dir] || '•';
        const btns = entry.buttons.join('+');
        const col = entry.specialTriggered ? '#fde047' : '#e2e8f0';
        this.drawText(
          `${arrow} ${btns}${entry.specialTriggered ? ' ★' : ''}`,
          24,
          ry,
          10,
          col,
          'left',
          '#000',
          2
        );
      });
      ctx.restore();

      this.drawText(
        `[H] HITBOXES: ${sim.showHitboxes ? 'ON' : 'OFF'}  |  ESPECIAL: ↓↘→ + U/I/J/K  |  [ESC] MENU`,
        STAGE_WIDTH / 2,
        STAGE_HEIGHT - 12,
        8,
        '#cbd5e1',
        'center',
        '#000',
        2
      );
    } else {
      const onlineTag =
        sim.mode === 'online'
          ? `ONLINE • PING ${onlinePingMs ?? 0}ms  |  `
          : '';
      const hasSukuna = p1.config.id === 'sukuna' || p2.config.id === 'sukuna';
      const hasLight = p1.config.id === 'light' || p2.config.id === 'light';
      const hasMadara = p1.config.id === 'madara' || p2.config.id === 'madara';
      const customHint = hasMadara
        ? '[L] SHARINGAN  •  [M] JUUBI (MADARA)'
        : hasLight
          ? '[M] NOTA DE SANGUE (LIGHT)'
          : hasSukuna
            ? '[M] BLACK FLASH (SUKUNA)'
            : `[M] SOM: ${muted ? 'OFF' : 'ON'}`;
      this.drawText(
        `${onlineTag}${customHint}  |  [ESC] MENU`,
        STAGE_WIDTH / 2,
        STAGE_HEIGHT - 12,
        8,
        hasMadara ? '#93c5fd' : hasLight || hasSukuna ? '#fca5a5' : sim.mode === 'online' ? '#38bdf8' : '#cbd5e1',
        'center',
        '#000',
        2
      );
    }
  }

  private drawHealthBar(
    f: FighterRuntime,
    x: number,
    y: number,
    w: number,
    h: number,
    isP1: boolean
  ): void {
    const ctx = this.ctx;
    const hpRatio = Math.max(0, f.hp / f.config.maxHp);
    const trailRatio = Math.max(0, f.displayHp / f.config.maxHp);

    ctx.save();
    // Background
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(x, y, w, h);

    // Delayed red damage trail
    const trailW = Math.round(w * trailRatio);
    ctx.fillStyle = '#dc2626';
    if (isP1) {
      ctx.fillRect(x + (w - trailW), y, trailW, h);
    } else {
      ctx.fillRect(x, y, trailW, h);
    }

    // Active HP fill
    const fillW = Math.round(w * hpRatio);
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    if (hpRatio < 0.25) {
      grad.addColorStop(0, '#fb923c');
      grad.addColorStop(1, '#ea580c');
    } else {
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(1, '#eab308');
    }
    ctx.fillStyle = grad;
    if (isP1) {
      ctx.fillRect(x + (w - fillW), y, fillW, h);
    } else {
      ctx.fillRect(x, y, fillW, h);
    }

    // Crisp arcade border
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 3;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
  }

  private drawOrb(cx: number, cy: number, filled: boolean, color: string): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fillStyle = filled ? color : '#1e293b';
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawSpecialMeter(
    f: FighterRuntime,
    x: number,
    y: number,
    w: number,
    h: number,
    isP1: boolean,
    tick: number
  ): void {
    const ctx = this.ctx;
    const ready = f.meter >= 100;
    const ratio = Math.min(1, f.meter / 100);

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x, y, w, h);

    const fillW = Math.round(w * ratio);
    ctx.fillStyle = ready
      ? tick % 16 < 8
        ? '#fde047'
        : f.config.secondaryColor
      : f.config.secondaryColor;

    if (isP1) {
      ctx.fillRect(x, y, fillW, h);
    } else {
      ctx.fillRect(x + (w - fillW), y, fillW, h);
    }

    ctx.strokeStyle = ready ? '#fde047' : '#94a3b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);

    const label = ready ? 'ESPECIAL PRONTO!' : `ESP ${Math.floor(f.meter)}%`;
    this.drawText(
      label,
      isP1 ? x + 4 : x + w - 4,
      y + h + 11,
      7,
      ready ? '#fde047' : '#e2e8f0',
      isP1 ? 'left' : 'right',
      '#000',
      3
    );
    if (f.config.id === 'jotaro') {
      const on = Boolean(f.standOn);
      this.drawText(
        `STAND: ${on ? 'ON' : 'OFF'} [L]`,
        isP1 ? x + w - 4 : x + 4,
        y + h + 11,
        6.5,
        on ? '#a5b4fc' : '#64748b',
        isP1 ? 'right' : 'left',
        '#000',
        2.5
      );
    } else if (f.config.id === 'sukuna') {
      this.drawText(
        'BLACK FLASH [M]',
        isP1 ? x + w - 4 : x + 4,
        y + h + 11,
        6.5,
        '#f87171',
        isP1 ? 'right' : 'left',
        '#000',
        2.5
      );
    } else if (f.config.id === 'light') {
      this.drawText(
        'NOTA DE SANGUE [M]',
        isP1 ? x + w - 4 : x + 4,
        y + h + 11,
        6.5,
        '#f87171',
        isP1 ? 'right' : 'left',
        '#000',
        2.5
      );
    } else if (f.config.id === 'madara') {
      const sus = f.susanooFrames ?? 0;
      const shOn = Boolean(f.sharinganOn);
      const badge =
        sus > 0
          ? `SUSANOO ${(sus / 60).toFixed(1)}s`
          : `SHAR:${shOn ? 'ON' : 'OFF'}[L] JUUBI[M]`;
      this.drawText(
        badge,
        isP1 ? x + w - 4 : x + 4,
        y + h + 11,
        6.0,
        sus > 0 ? '#38bdf8' : shOn ? '#ef4444' : '#94a3b8',
        isP1 ? 'right' : 'left',
        '#000',
        2.5
      );
    }
    ctx.restore();
  }

  public renderTitle(selectedIdx: number, tick: number): void {
    const ctx = this.ctx;
    const dojo = this.assets.arenas.dojo;
    if (dojo) {
      ctx.drawImage(dojo, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    }
    ctx.fillStyle = 'rgba(10, 14, 28, 0.62)';
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

    // Showcase Kenji & Kuro sprites on sides
    const bob = Math.sin(tick * 0.08) * 3;
    this.drawFighterSprite('kenji', 'idle_1', 165, 455 + bob, 1, 1.35);
    this.drawFighterSprite('kuro', 'idle_1', STAGE_WIDTH - 165, 455 - bob, -1, 1.45);

    this.drawText('RICHA', STAGE_WIDTH / 2, 92, 54, '#fde047', 'center', '#7f1d1d', 10);
    this.drawText('ARCADE 16-BIT', STAGE_WIDTH / 2, 140, 18, '#38bdf8', 'center', '#000', 5);
    this.drawText('SPRITES GERADAS COM NANO BANANA 3', STAGE_WIDTH / 2, 168, 9, '#cbd5e1', 'center', '#000', 3);

    const items = [
      { label: '1P VS CPU', desc: 'LUTE CONTRA A INTELIGÊNCIA ARTIFICIAL' },
      { label: '2P LOCAL', desc: 'MESMO TECLADO (WASD VS SETAS)' },
      { label: 'ONLINE (SALA)', desc: 'CRIE UMA SALA OU ENTRE COM CÓDIGO' },
      { label: 'MODO TREINO', desc: 'HISTÓRICO DE INPUTS E HITBOXES' },
    ];

    items.forEach((item, idx) => {
      const y = 216 + idx * 46;
      const active = idx === selectedIdx;
      ctx.save();
      ctx.fillStyle = active ? 'rgba(250, 204, 21, 0.22)' : 'rgba(15, 23, 42, 0.72)';
      ctx.strokeStyle = active ? '#fde047' : '#475569';
      ctx.lineWidth = active ? 3 : 2;
      ctx.fillRect(STAGE_WIDTH / 2 - 175, y - 18, 350, 36);
      ctx.strokeRect(STAGE_WIDTH / 2 - 175, y - 18, 350, 36);
      ctx.restore();

      this.drawText(
        `${active ? '▶ ' : ''}${item.label}`,
        STAGE_WIDTH / 2,
        y,
        14,
        active ? '#fde047' : '#f8fafc',
        'center',
        '#000',
        4
      );
    });

    this.drawText(
      items[selectedIdx].desc,
      STAGE_WIDTH / 2,
      416,
      9,
      '#94a3b8',
      'center',
      '#000',
      3
    );

    this.drawText(
      '↑/↓ ESCOLHER   •   ENTER / ESPAÇO CONFIRMAR',
      STAGE_WIDTH / 2,
      485,
      10,
      tick % 40 < 24 ? '#ffffff' : '#94a3b8',
      'center',
      '#000',
      3
    );

    this.drawText(
      'P1: WASD + U(SF) I(SFrt) J(CF) K(CFrt)   |   P2: SETAS + NUM 4/5/1/2 (OU N/M/,/.)',
      STAGE_WIDTH / 2,
      516,
      8,
      '#cbd5e1',
      'center',
      '#000',
      2
    );

    this.drawScanlines();
  }

  public renderSelect(
    mode: GameMode,
    p1Id: FighterId,
    p2Id: FighterId,
    arenaId: ArenaId,
    step: 'p1' | 'p2' | 'arena',
    tick: number
  ): void {
    const ctx = this.ctx;
    const bg = this.assets.arenas[arenaId];
    if (bg) {
      ctx.drawImage(bg, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);
    }
    ctx.fillStyle = 'rgba(8, 12, 24, 0.78)';
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

    const modeTitle =
      mode === 'cpu' ? '1P VS CPU' : mode === 'versus' ? '2P LOCAL' : 'MODO TREINO';
    this.drawText(`SELEÇÃO — ${modeTitle}`, STAGE_WIDTH / 2, 38, 18, '#fde047', 'center', '#000', 4);

    // P1 Preview Card
    this.drawFighterCard(p1Id, 34, 72, 270, 310, 'PLAYER 1', step === 'p1', '#fde047', 1);
    // P2 Preview Card
    this.drawFighterCard(
      p2Id,
      STAGE_WIDTH - 34 - 270,
      72,
      270,
      310,
      mode === 'cpu' ? 'CPU' : mode === 'training' ? 'DUMMY' : 'PLAYER 2',
      step === 'p2',
      '#38bdf8',
      -1
    );

    // Center Fighter Roster & Arena Selector
    const cx = STAGE_WIDTH / 2;
    this.drawText(
      step === 'p1'
        ? 'ESCOLHA O LUTADOR P1'
        : step === 'p2'
        ? 'ESCOLHA O OPONENTE'
        : 'ESCOLHA A ARENA',
      cx,
      96,
      11,
      '#ffffff',
      'center',
      '#000',
      3
    );

    // Fighter buttons (14 fighters in clean centered 5 + 5 + 4 arcade grid!)
    const roster: FighterId[] = ['kenji', 'kuro', 'lula', 'bolsonaro', 'goku', 'khazan', 'vegeta', 'orlando', 'yujiro', 'jotaro', 'gojo', 'sukuna', 'light', 'madara'];
    roster.forEach((fid, idx) => {
      const boxW = 64;
      const boxH = 33;
      const gapX = 4;
      const gapY = 5;
      const row = Math.floor(idx / 5);
      const col = idx % 5;
      const rowCount = row < 2 ? 5 : 4;
      const rowW = rowCount * boxW + (rowCount - 1) * gapX;
      const bx = Math.round(cx - rowW / 2 + col * (boxW + gapX));
      const by = 112 + row * (boxH + gapY);
      const isP1 = p1Id === fid;
      const isP2 = p2Id === fid;
      ctx.save();
      ctx.fillStyle = 'rgba(30, 41, 59, 0.9)';
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeStyle = isP1 ? '#fde047' : isP2 ? '#38bdf8' : '#475569';
      ctx.lineWidth = isP1 || isP2 ? 3 : 2;
      ctx.strokeRect(bx, by, boxW, boxH);
      ctx.restore();

      const labelName = FIGHTERS[fid].name;
      this.drawText(
        labelName,
        bx + boxW / 2,
        by + 12,
        labelName.length > 7 ? 5.2 : 6.2,
        '#ffffff',
        'center',
        '#000',
        2.5
      );
      this.drawText(
        isP1 && isP2 ? 'P1/P2' : isP1 ? 'P1' : isP2 ? 'P2' : '',
        bx + boxW / 2,
        by + 25,
        6.5,
        isP1 ? '#fde047' : '#38bdf8',
        'center',
        '#000',
        2
      );
    });

    // Arena selector cards
    this.drawText('ARENA DE COMBATE', cx, 236, 10, '#cbd5e1', 'center', '#000', 3);
    ARENAS.forEach((arena, idx) => {
      const ay = 252 + idx * 66;
      const selected = arena.id === arenaId;
      ctx.save();
      ctx.fillStyle = selected ? 'rgba(250, 204, 21, 0.2)' : 'rgba(15, 23, 42, 0.85)';
      ctx.strokeStyle = selected && step === 'arena' ? '#fde047' : selected ? '#38bdf8' : '#475569';
      ctx.lineWidth = selected ? 3 : 2;
      ctx.fillRect(cx - 135, ay, 270, 54);
      ctx.strokeRect(cx - 135, ay, 270, 54);
      ctx.restore();

      this.drawText(arena.name, cx, ay + 20, 9, selected ? '#fde047' : '#f1f5f9', 'center', '#000', 2);
      this.drawText(arena.subtitle, cx, ay + 39, 7, '#94a3b8', 'center', '#000', 2);
    });

    // Controls Reference Footer
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
    ctx.fillRect(34, 404, STAGE_WIDTH - 68, 92);
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 2;
    ctx.strokeRect(34, 404, STAGE_WIDTH - 68, 92);
    ctx.restore();

    this.drawText('CONTROLES DE COMBATE', STAGE_WIDTH / 2, 422, 10, '#fde047', 'center', '#000', 3);
    this.drawText(
      'P1: WASD Mover/Pular/Agachar  •  U Soco Fraco  •  I Soco Forte  •  J Chute Fraco  •  K Chute Forte',
      STAGE_WIDTH / 2,
      446,
      8,
      '#f8fafc',
      'center',
      '#000',
      2
    );
    this.drawText(
      'P2: SETAS Mover  •  Numpad 4/5/1/2 (ou N/M/,/.)  •  DEFESA: Segurar p/ Trás  •  ESPECIAL: ↓↘→ + Ataque',
      STAGE_WIDTH / 2,
      470,
      8,
      '#38bdf8',
      'center',
      '#000',
      2
    );

    this.drawText(
      '←/→ TROCAR   •   ENTER CONFIRMAR   •   ESC VOLTAR',
      STAGE_WIDTH / 2,
      518,
      9,
      tick % 40 < 24 ? '#ffffff' : '#94a3b8',
      'center',
      '#000',
      3
    );

    this.drawScanlines();
  }

  private drawFighterCard(
    id: FighterId,
    x: number,
    y: number,
    w: number,
    h: number,
    tag: string,
    active: boolean,
    color: string,
    facing: 1 | -1
  ): void {
    const ctx = this.ctx;
    const cfg = FIGHTERS[id];
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = active ? color : '#475569';
    ctx.lineWidth = active ? 4 : 2;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();

    this.drawText(tag, x + w / 2, y + 22, 11, color, 'center', '#000', 3);
    this.drawFighterSprite(id, 'idle_1', x + w / 2, y + 235, facing, 1.05);
    this.drawText(cfg.name, x + w / 2, y + 258, 16, '#ffffff', 'center', '#000', 4);
    this.drawText(cfg.title, x + w / 2, y + 279, 8, cfg.accentColor, 'center', '#000', 2);
    this.drawText(cfg.specialName, x + w / 2, y + 297, 7, '#cbd5e1', 'center', '#000', 2);
  }

  public renderVsSplash(p1Id: FighterId, p2Id: FighterId, arenaId: ArenaId): void {
    const ctx = this.ctx;
    const bg = this.assets.arenas[arenaId];
    if (bg) ctx.drawImage(bg, 0, 0, STAGE_WIDTH, STAGE_HEIGHT);

    ctx.fillStyle = 'rgba(5, 8, 22, 0.72)';
    ctx.fillRect(0, 0, STAGE_WIDTH, STAGE_HEIGHT);

    // Diagonal lightning split
    ctx.save();
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.moveTo(STAGE_WIDTH / 2 + 60, 0);
    ctx.lineTo(STAGE_WIDTH / 2 - 60, STAGE_HEIGHT);
    ctx.stroke();
    ctx.restore();

    this.drawFighterSprite(p1Id, p1Id === 'gojo' || p1Id === 'sukuna' || p1Id === 'light' || p1Id === 'madara' ? 'special_2' : 'special_1', 235, 425, 1, 1.45);
    this.drawFighterSprite(p2Id, p2Id === 'gojo' || p2Id === 'sukuna' || p2Id === 'light' || p2Id === 'madara' ? 'special_2' : 'special_1', STAGE_WIDTH - 235, 425, -1, 1.55);

    this.drawText(FIGHTERS[p1Id].name, 235, 468, 24, '#fde047', 'center', '#000', 6);
    this.drawText(FIGHTERS[p2Id].name, STAGE_WIDTH - 235, 468, 24, '#38bdf8', 'center', '#000', 6);
    this.drawText('VS', STAGE_WIDTH / 2, STAGE_HEIGHT / 2, 62, '#ff3b30', 'center', '#ffffff', 10);

    this.drawScanlines();
  }

  public renderResultOverlay(
    sim: FightSimulation,
    selectedIdx: number
  ): void {
    const ctx = this.ctx;
    const winner = sim.winnerSlot !== null ? sim.fighters[sim.winnerSlot] : sim.fighters[0];

    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.72)';
    ctx.fillRect(STAGE_WIDTH / 2 - 240, 120, 480, 300);
    ctx.strokeStyle = '#fde047';
    ctx.lineWidth = 4;
    ctx.strokeRect(STAGE_WIDTH / 2 - 240, 120, 480, 300);
    ctx.restore();

    this.drawText(
      `${winner.config.name} VENCEU A LUTA!`,
      STAGE_WIDTH / 2,
      168,
      20,
      '#fde047',
      'center',
      '#000',
      5
    );
    this.drawText(
      `PLACAR: ${sim.fighters[0].roundsWon} x ${sim.fighters[1].roundsWon}`,
      STAGE_WIDTH / 2,
      204,
      12,
      '#cbd5e1',
      'center',
      '#000',
      3
    );

    const opts = ['REVANCHE', 'TROCAR PERSONAGEM / ARENA', 'MENU PRINCIPAL'];
    opts.forEach((label, idx) => {
      const y = 262 + idx * 48;
      const active = idx === selectedIdx;
      this.drawText(
        `${active ? '▶ ' : ''}${label}`,
        STAGE_WIDTH / 2,
        y,
        13,
        active ? '#fde047' : '#f1f5f9',
        'center',
        '#000',
        4
      );
    });
  }

  private drawScanlines(): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.08)';
    for (let y = 0; y < STAGE_HEIGHT; y += 4) {
      ctx.fillRect(0, y, STAGE_WIDTH, 1);
    }
    ctx.restore();
  }
}
