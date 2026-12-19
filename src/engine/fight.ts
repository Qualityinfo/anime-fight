import { FIGHTERS, FIGHTER_QUOTES, FLOOR_Y, QuoteCategory, STAGE_LEFT, STAGE_RIGHT } from "../data/fighters";
import {
  AttackButton,
  BeamEffect,
  FighterAction,
  FighterId,
  FighterRuntime,
  GameMode,
  InputSnapshot,
  MoveData,
  MoveType,
  Particle,
  Projectile,
  Rect,
  SpeechBubble,
} from "../types";
import { CpuAI } from "./ai";
import { ArcadeAudio } from "./audio";
import { InputManager } from "./input";
import { NetworkFightState } from "./online";

export type RoundPhase =
  | "intro"
  | "fighting"
  | "ko_slowmo"
  | "round_over"
  | "match_over";

const ATTACK_ACTIONS: MoveType[] = [
  "light_punch",
  "heavy_punch",
  "light_kick",
  "heavy_kick",
  "crouch_lp",
  "crouch_hp",
  "crouch_lk",
  "crouch_hk",
  "jump_lp",
  "jump_hp",
  "jump_lk",
  "jump_hk",
  "special",
];

function isAttackAction(a: FighterAction): a is MoveType {
  return (ATTACK_ACTIONS as string[]).includes(a);
}

function isCrouchAction(a: FighterAction): boolean {
  return (
    a === "crouch" ||
    a === "crouch_guard" ||
    a === "crouch_lp" ||
    a === "crouch_hp" ||
    a === "crouch_lk" ||
    a === "crouch_hk"
  );
}

function rectsOverlap(a: Rect, b: Rect): boolean {
  return (
    a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y
  );
}

export class FightSimulation {
  public fighters: [FighterRuntime, FighterRuntime];
  public projectiles: Projectile[] = [];
  public beams: BeamEffect[] = [];
  public particles: Particle[] = [];
  public speechBubbles: SpeechBubble[] = [];
  public mode: GameMode;
  public roundNumber = 1;
  public phase: RoundPhase = "intro";
  public phaseTimer = 95;
  public roundTimerFrames = 99 * 60;
  public hitstopFrames = 0;
  public superFlashFrames = 0;
  public superFlashSlot: 0 | 1 | null = null;
  public timeStopFrames = 0;
  public timeStopSlot: 0 | 1 | null = null;
  public domainFrames = 0;
  public domainSlot: 0 | 1 | null = null;
  public shakeFrames = 0;
  public shakeIntensity = 0;
  public bannerText = "ROUND 1";
  public bannerSubtext = "";
  public winnerSlot: 0 | 1 | null = null;
  public showHitboxes = false;

  private nextProjectileId = 1;
  private nextBubbleId = 1;
  private quoteCooldown: [number, number] = [0, 0];
  private ogreNextHitFrame: [number, number] = [0, 0];
  private ai = new CpuAI();
  private koSlowCounter = 0;
  private trainingHealDelay = 0;
  private remoteP2Snap: InputSnapshot | null = null;
  private remoteP2Special = false;
  private sfxQueue: string[] = [];

  constructor(
    p1Id: FighterId,
    p2Id: FighterId,
    mode: GameMode,
    private audio: ArcadeAudio,
  ) {
    this.mode = mode;
    this.fighters = [this.createFighter(0, p1Id), this.createFighter(1, p2Id)];
    this.startRound(1);
  }

  private createFighter(slot: 0 | 1, id: FighterId): FighterRuntime {
    const config = FIGHTERS[id];
    return {
      slot,
      config,
      x: slot === 0 ? 290 : 670,
      y: 0,
      vx: 0,
      vy: 0,
      facing: slot === 0 ? 1 : -1,
      hp: config.maxHp,
      displayHp: config.maxHp,
      meter: this.mode === "training" ? 100 : 0,
      roundsWon: 0,
      action: "idle",
      actionFrame: 0,
      stunFrames: 0,
      moveHasHit: false,
      moveHasSpawnedProjectile: false,
      airAttackUsed: false,
      walkDistance: 0,
      comboCount: 0,
      comboTimer: 0,
      flashFrames: 0,
      afterimages: [],
      m16ShotsFired: 0,
      muzzleFlashFrames: 0,
      ogreComboStep: 0,
      redAuraFrames: 0,
      standOn: false,
      standAttackPose: "",
      standAttackX: 0,
      standAttackTimer: 0,
      oraCount: 0,
      blackFlashPhase: undefined,
      blackFlashHit: false,
      bloodNotePhase: undefined,
      sharinganOn: false,
      susanooFrames: 0,
    };
  }

  public startRound(num: number): void {
    this.roundNumber = num;
    this.projectiles = [];
    this.beams = [];
    this.particles = [];
    this.speechBubbles = [];
    this.quoteCooldown = [0, 0];
    this.hitstopFrames = 0;
    this.superFlashFrames = 0;
    this.superFlashSlot = null;
    this.timeStopFrames = 0;
    this.timeStopSlot = null;
    this.domainFrames = 0;
    this.domainSlot = null;
    this.shakeFrames = 0;
    this.roundTimerFrames = 99 * 60;

    for (const f of this.fighters) {
      f.x = f.slot === 0 ? 290 : 670;
      f.y = 0;
      f.vx = 0;
      f.vy = 0;
      f.facing = f.slot === 0 ? 1 : -1;
      f.hp = f.config.maxHp;
      f.displayHp = f.config.maxHp;
      f.action = "idle";
      f.actionFrame = 0;
      f.stunFrames = 0;
      f.moveHasHit = false;
      f.moveHasSpawnedProjectile = false;
      f.airAttackUsed = false;
      f.walkDistance = 0;
      f.comboCount = 0;
      f.comboTimer = 0;
      f.flashFrames = 0;
      f.afterimages = [];
      f.m16ShotsFired = 0;
      f.muzzleFlashFrames = 0;
      f.ogreComboStep = 0;
      f.redAuraFrames = 0;
      f.standAttackPose = "";
      f.standAttackTimer = 0;
      f.oraCount = 0;
      f.blackFlashPhase = undefined;
      f.blackFlashHit = false;
      f.bloodNotePhase = undefined;
      f.susanooFrames = 0;
      if (this.mode === "training") {
        f.meter = 100;
      }
    }
    this.ogreNextHitFrame = [0, 0];

    if (this.mode === "training") {
      this.phase = "fighting";
      this.bannerText = "";
      this.bannerSubtext = "";
    } else {
      this.phase = "intro";
      this.phaseTimer = 105;
      this.bannerText = `ROUND ${num}`;
      this.bannerSubtext = "PREPARE-SE";
      this.audio.roundStart();
    }
  }

  public getHurtbox(f: FighterRuntime): Rect {
    if (f.action === "knockdown" || f.action === "ko") {
      return { x: f.x - 50, y: FLOOR_Y + f.y - 42, w: 100, h: 42 };
    }
    const crouched = isCrouchAction(f.action);
    const w = 68;
    const h = crouched ? 112 : 168;
    return {
      x: f.x - w / 2,
      y: FLOOR_Y + f.y - h,
      w,
      h,
    };
  }

  public getActiveHitbox(f: FighterRuntime): Rect | null {
    if (!isAttackAction(f.action)) return null;
    const move = f.config.moves[f.action];
    if (move.isProjectile || move.isBeam) return null;
    if (
      f.actionFrame >= move.startup &&
      f.actionFrame < move.startup + move.active
    ) {
      const hb = move.hitbox;
      const standBonus =
        f.config.id === "jotaro" &&
        f.standOn &&
        !move.isStarFinger &&
        !move.isTimeStopRush
          ? 48
          : f.config.id === "madara" && (f.susanooFrames ?? 0) > 0 && !move.isMeteor && !move.isSusanooMode
            ? 74
            : 0;
      const w = hb.w + standBonus;
      const x = f.facing === 1 ? f.x + hb.ox : f.x - hb.ox - w;
      return {
        x,
        y: FLOOR_Y + f.y + hb.oy,
        w,
        h: hb.h,
      };
    }
    return null;
  }

  public setRemoteP2Input(snap: InputSnapshot, specialPressed: boolean): void {
    if (!this.remoteP2Snap) {
      this.remoteP2Snap = { ...snap };
    } else {
      // Preserve edge-triggered button presses until Host consumes them
      this.remoteP2Snap = {
        ...snap,
        lpPressed: this.remoteP2Snap.lpPressed || snap.lpPressed,
        hpPressed: this.remoteP2Snap.hpPressed || snap.hpPressed,
        lkPressed: this.remoteP2Snap.lkPressed || snap.lkPressed,
        hkPressed: this.remoteP2Snap.hkPressed || snap.hkPressed,
        upPressed: this.remoteP2Snap.upPressed || snap.upPressed,
        standPressed: this.remoteP2Snap.standPressed || snap.standPressed,
        blackFlashPressed: this.remoteP2Snap.blackFlashPressed || snap.blackFlashPressed,
      };
    }
    if (specialPressed) this.remoteP2Special = true;
  }

  public exportNetworkState(): NetworkFightState {
    const sfxEvents = this.sfxQueue.splice(0, this.sfxQueue.length);
    return {
      fighters: [
        {
          x: this.fighters[0].x,
          y: this.fighters[0].y,
          vx: this.fighters[0].vx,
          vy: this.fighters[0].vy,
          facing: this.fighters[0].facing,
          hp: this.fighters[0].hp,
          displayHp: this.fighters[0].displayHp,
          meter: this.fighters[0].meter,
          roundsWon: this.fighters[0].roundsWon,
          action: this.fighters[0].action,
          actionFrame: this.fighters[0].actionFrame,
          stunFrames: this.fighters[0].stunFrames,
          walkDistance: this.fighters[0].walkDistance,
          comboCount: this.fighters[0].comboCount,
          flashFrames: this.fighters[0].flashFrames,
          m16ShotsFired: this.fighters[0].m16ShotsFired,
          muzzleFlashFrames: this.fighters[0].muzzleFlashFrames,
          ogreComboStep: this.fighters[0].ogreComboStep,
          redAuraFrames: this.fighters[0].redAuraFrames,
          standOn: this.fighters[0].standOn,
          standAttackPose: this.fighters[0].standAttackPose,
          standAttackX: this.fighters[0].standAttackX,
          standAttackTimer: this.fighters[0].standAttackTimer,
          oraCount: this.fighters[0].oraCount,
          blackFlashPhase: this.fighters[0].blackFlashPhase,
          blackFlashHit: this.fighters[0].blackFlashHit,
          bloodNotePhase: this.fighters[0].bloodNotePhase,
          sharinganOn: this.fighters[0].sharinganOn,
          susanooFrames: this.fighters[0].susanooFrames,
        },
        {
          x: this.fighters[1].x,
          y: this.fighters[1].y,
          vx: this.fighters[1].vx,
          vy: this.fighters[1].vy,
          facing: this.fighters[1].facing,
          hp: this.fighters[1].hp,
          displayHp: this.fighters[1].displayHp,
          meter: this.fighters[1].meter,
          roundsWon: this.fighters[1].roundsWon,
          action: this.fighters[1].action,
          actionFrame: this.fighters[1].actionFrame,
          stunFrames: this.fighters[1].stunFrames,
          walkDistance: this.fighters[1].walkDistance,
          comboCount: this.fighters[1].comboCount,
          flashFrames: this.fighters[1].flashFrames,
          m16ShotsFired: this.fighters[1].m16ShotsFired,
          muzzleFlashFrames: this.fighters[1].muzzleFlashFrames,
          ogreComboStep: this.fighters[1].ogreComboStep,
          redAuraFrames: this.fighters[1].redAuraFrames,
          standOn: this.fighters[1].standOn,
          standAttackPose: this.fighters[1].standAttackPose,
          standAttackX: this.fighters[1].standAttackX,
          standAttackTimer: this.fighters[1].standAttackTimer,
          oraCount: this.fighters[1].oraCount,
          blackFlashPhase: this.fighters[1].blackFlashPhase,
          blackFlashHit: this.fighters[1].blackFlashHit,
          bloodNotePhase: this.fighters[1].bloodNotePhase,
          sharinganOn: this.fighters[1].sharinganOn,
          susanooFrames: this.fighters[1].susanooFrames,
        },
      ],
      projectiles: this.projectiles.map((p) => ({ ...p })),
      beams: this.beams.map((b) => ({ ...b })),
      speechBubbles: this.speechBubbles.map((sb) => ({ ...sb })),
      roundNumber: this.roundNumber,
      phase: this.phase,
      roundTimerFrames: this.roundTimerFrames,
      bannerText: this.bannerText,
      bannerSubtext: this.bannerSubtext,
      winnerSlot: this.winnerSlot,
      superFlashFrames: this.superFlashFrames,
      timeStopFrames: this.timeStopFrames,
      timeStopSlot: this.timeStopSlot,
      domainFrames: this.domainFrames,
      domainSlot: this.domainSlot,
      shakeFrames: this.shakeFrames,
      shakeIntensity: this.shakeIntensity,
      sfxEvents,
    };
  }

  public applyNetworkState(state: NetworkFightState): void {
    this.updateParticles();
    for (let i = 0; i < 2; i++) {
      const f = this.fighters[i];
      const nf = state.fighters[i];
      if (nf.hp < f.hp) {
        this.spawnHitSparks(nf.x, FLOOR_Y + nf.y - 110, "#fde047", 10);
      }
      f.x = nf.x;
      f.y = nf.y;
      f.vx = nf.vx;
      f.vy = nf.vy;
      f.facing = nf.facing;
      f.hp = nf.hp;
      f.displayHp = nf.displayHp;
      f.meter = nf.meter;
      f.roundsWon = nf.roundsWon;
      f.action = nf.action;
      f.actionFrame = nf.actionFrame;
      f.stunFrames = nf.stunFrames;
      f.walkDistance = nf.walkDistance;
      f.comboCount = nf.comboCount;
      f.flashFrames = nf.flashFrames;
      f.m16ShotsFired = nf.m16ShotsFired ?? 0;
      f.muzzleFlashFrames = nf.muzzleFlashFrames ?? 0;
      f.ogreComboStep = nf.ogreComboStep ?? 0;
      f.redAuraFrames = nf.redAuraFrames ?? 0;
      f.standOn = Boolean(nf.standOn);
      f.standAttackPose = nf.standAttackPose ?? "";
      f.standAttackX = nf.standAttackX ?? 0;
      f.standAttackTimer = nf.standAttackTimer ?? 0;
      f.oraCount = nf.oraCount ?? 0;
      f.blackFlashPhase = nf.blackFlashPhase;
      f.blackFlashHit = nf.blackFlashHit;
      f.bloodNotePhase = nf.bloodNotePhase;
      f.sharinganOn = Boolean(nf.sharinganOn);
      f.susanooFrames = nf.susanooFrames ?? 0;
    }

    this.projectiles = state.projectiles;
    this.beams = state.beams;
    if (state.speechBubbles) this.speechBubbles = state.speechBubbles;
    this.roundNumber = state.roundNumber;
    this.phase = state.phase;
    this.roundTimerFrames = state.roundTimerFrames;
    this.bannerText = state.bannerText;
    this.bannerSubtext = state.bannerSubtext;
    this.winnerSlot = state.winnerSlot;
    this.superFlashFrames = state.superFlashFrames;
    this.timeStopFrames = state.timeStopFrames ?? 0;
    this.timeStopSlot = state.timeStopSlot ?? null;
    this.domainFrames = state.domainFrames ?? 0;
    this.domainSlot = state.domainSlot ?? null;
    this.shakeFrames = state.shakeFrames;
    this.shakeIntensity = state.shakeIntensity;

    for (const sfx of state.sfxEvents) {
      if (sfx === "hit_heavy") this.audio.hit(true);
      else if (sfx === "hit_light") this.audio.hit(false);
      else if (sfx === "block") this.audio.block();
      else if (sfx === "ko") this.audio.ko();
      else if (sfx === "round") this.audio.roundStart();
      else if (sfx === "victory") this.audio.victory();
      else if (sfx === "sp_fire") this.audio.specialFireball();
      else if (sfx === "sp_thunder") this.audio.specialThunder();
      else if (sfx === "sp_kame") this.audio.specialKamehameha();
      else if (sfx === "cloroquina") this.audio.cloroquinaThrow();
      else if (sfx === "m16_cock") this.audio.m16Cock();
      else if (sfx === "m16_shot") this.audio.m16Shot(Math.floor(Math.random() * 3));
      else if (sfx === "air_punch") this.audio.airPressurePunch();
      else if (sfx === "sp_ogre") this.audio.specialOgreAura();
      else if (sfx === "stand_on") this.audio.standToggle(true);
      else if (sfx === "stand_off") this.audio.standToggle(false);
      else if (sfx === "star_finger") this.audio.starFinger();
      else if (sfx === "sp_timestop") this.audio.specialTimeStop();
      else if (sfx === "ora") this.audio.oraPunch(Math.floor(Math.random() * 4));
      else if (sfx === "purple_charge") this.audio.hollowPurpleCharge();
      else if (sfx === "purple_launch") this.audio.hollowPurpleLaunch();
      else if (sfx === "sp_domain") this.audio.domainExpansion();
      else if (sfx === "domain_tick") this.audio.domainTick(Math.floor(Math.random() * 4));
      else if (sfx === "fire_charge") this.audio.fireArrowCharge();
      else if (sfx === "fire_launch") this.audio.fireArrowLaunch();
      else if (sfx === "sp_shrine") this.audio.malevolentShrine();
      else if (sfx === "dismantle") this.audio.dismantleSlash(Math.floor(Math.random() * 4));
      else if (sfx === "black_flash") this.audio.blackFlash();
      else if (sfx === "ryuk_summon") this.audio.ryukSummon();
      else if (sfx === "sp_deathnote") this.audio.deathNoteChime();
      else if (sfx === "pen_scratch") this.audio.penScratch();
      else if (sfx === "heart_attack") this.audio.heartAttack();
      else if (sfx === "light_laugh") this.audio.lightLaugh();
      else if (sfx === "sharingan_on") this.audio.sharinganToggle(true);
      else if (sfx === "sharingan_off") this.audio.sharinganToggle(false);
      else if (sfx === "susanoo_awaken") this.audio.susanooAwaken();
      else if (sfx === "susanoo_slash") this.audio.susanooSlash();
      else if (sfx === "meteor_launch") this.audio.meteorLaunch();
      else if (sfx === "juubi_roar") this.audio.juubiRoar();
    }
  }

  public update(input: InputManager): void {
    // Update particles, speech bubbles & smooth HP bars always
    this.updateParticles();
    for (const sb of this.speechBubbles) sb.age++;
    this.speechBubbles = this.speechBubbles.filter((sb) => sb.age < sb.duration);
    if (this.quoteCooldown[0] > 0) this.quoteCooldown[0]--;
    if (this.quoteCooldown[1] > 0) this.quoteCooldown[1]--;

    for (const f of this.fighters) {
      if (f.displayHp > f.hp) {
        f.displayHp = Math.max(f.hp, f.displayHp - 5.5);
      } else if (f.displayHp < f.hp) {
        f.displayHp = f.hp;
      }
      if (f.flashFrames > 0) f.flashFrames--;
      if (f.muzzleFlashFrames && f.muzzleFlashFrames > 0) f.muzzleFlashFrames--;
      if (f.redAuraFrames && f.redAuraFrames > 0) f.redAuraFrames--;
      if (f.standAttackTimer && f.standAttackTimer > 0) {
        f.standAttackTimer--;
        if (f.standAttackTimer === 0) f.standAttackPose = "";
      }
      if (f.susanooFrames && f.susanooFrames > 0) f.susanooFrames--;
      for (const ai of f.afterimages) ai.alpha -= 0.08;
      f.afterimages = f.afterimages.filter((ai) => ai.alpha > 0.02);
    }

    if (this.shakeFrames > 0) this.shakeFrames--;
    if (this.timeStopFrames > 0) this.timeStopFrames--;
    if (this.domainFrames > 0) {
      this.domainFrames--;
      if (this.domainFrames === 0) this.domainSlot = null;
    }

    // Super flash dramatic pause
    if (this.superFlashFrames > 0) {
      this.superFlashFrames--;
      return;
    }

    // Hitstop impact freeze
    if (this.hitstopFrames > 0) {
      this.hitstopFrames--;
      return;
    }

    // KO slow-motion
    if (this.phase === "ko_slowmo") {
      this.koSlowCounter++;
      this.phaseTimer--;
      if (this.phaseTimer <= 0) {
        this.finishRound();
        return;
      }
      if (this.koSlowCounter % 3 !== 0) {
        return;
      }
    }

    // Round intro countdown
    if (this.phase === "intro") {
      this.phaseTimer--;
      if (this.phaseTimer === 40) {
        this.bannerText = "FIGHT!";
        this.bannerSubtext = "";
        for (const f of this.fighters) {
          this.sayQuote(f, "intro", true);
        }
      }
      if (this.phaseTimer <= 0) {
        this.phase = "fighting";
        this.bannerText = "";
        this.bannerSubtext = "";
      }
      return;
    }

    if (this.phase === "round_over") {
      this.phaseTimer--;
      for (const f of this.fighters) {
        f.actionFrame++;
      }
      if (this.phaseTimer <= 0) {
        if (
          this.fighters[0].roundsWon >= 2 ||
          this.fighters[1].roundsWon >= 2
        ) {
          this.phase = "match_over";
          this.winnerSlot = this.fighters[0].roundsWon >= 2 ? 0 : 1;
          this.audio.victory();
        } else {
          this.startRound(this.roundNumber + 1);
        }
      }
      return;
    }

    if (this.phase === "match_over") {
      for (const f of this.fighters) f.actionFrame++;
      return;
    }

    // Round timer (skip in training or while Time Stop / Domain Expansion is active!)
    if (this.phase === "fighting" && this.mode !== "training" && this.timeStopFrames <= 0 && this.domainFrames <= 0) {
      this.roundTimerFrames = Math.max(0, this.roundTimerFrames - 1);
      if (this.roundTimerFrames === 0) {
        this.bannerText = "TIME OVER";
        this.phase = "round_over";
        this.phaseTimer = 110;
        const p1Pct = this.fighters[0].hp / this.fighters[0].config.maxHp;
        const p2Pct = this.fighters[1].hp / this.fighters[1].config.maxHp;
        if (p1Pct >= p2Pct) {
          this.fighters[0].roundsWon++;
          this.fighters[0].action = "victory";
          this.bannerSubtext = `${this.fighters[0].config.name} VENCEU!`;
        } else {
          this.fighters[1].roundsWon++;
          this.fighters[1].action = "victory";
          this.bannerSubtext = `${this.fighters[1].config.name} VENCEU!`;
        }
        return;
      }
    }

    // Read inputs for P1 and P2 (reserve M for Sukuna/Light/Madara special moves!)
    const reserveM =
      this.fighters[0].config.id === "sukuna" ||
      this.fighters[1].config.id === "sukuna" ||
      this.fighters[0].config.id === "light" ||
      this.fighters[1].config.id === "light" ||
      this.fighters[0].config.id === "madara" ||
      this.fighters[1].config.id === "madara";
    const p1Snap = input.getSnapshot(0, this.mode !== "versus", reserveM);
    const p1Rec = input.recordPlayerInput(0, p1Snap, this.fighters[0].facing);

    let p2Snap = input.getSnapshot(1, false, reserveM);
    let p2Rec = {
      dir: 5,
      attackPressed: null as AttackButton | null,
      qcfDetected: false,
    };

    if (this.mode === "versus") {
      p2Rec = input.recordPlayerInput(1, p2Snap, this.fighters[1].facing);
    } else if (this.mode === "online") {
      if (this.remoteP2Snap) {
        p2Snap = { ...this.remoteP2Snap };
        // Clear consumed edge flags
        this.remoteP2Snap.lpPressed = false;
        this.remoteP2Snap.hpPressed = false;
        this.remoteP2Snap.lkPressed = false;
        this.remoteP2Snap.hkPressed = false;
        this.remoteP2Snap.upPressed = false;
        this.remoteP2Snap.standPressed = false;
        this.remoteP2Snap.blackFlashPressed = false;
      } else {
        p2Snap = {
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
      }
      p2Rec = input.recordPlayerInput(1, p2Snap, this.fighters[1].facing);
      if (this.remoteP2Special) {
        p2Rec.qcfDetected = true;
        this.remoteP2Special = false;
      }
    } else if (this.mode === "cpu") {
      const aiOut = this.ai.computeInput(
        this.fighters[1],
        this.fighters[0],
        this.projectiles,
      );
      p2Snap = aiOut.snap;
      let btn: AttackButton | null = null;
      if (p2Snap.lpPressed) btn = "LP";
      else if (p2Snap.hpPressed) btn = "HP";
      else if (p2Snap.lkPressed) btn = "LK";
      else if (p2Snap.hkPressed) btn = "HK";
      p2Rec = {
        dir: 5,
        attackPressed: btn,
        qcfDetected: aiOut.triggerSpecial,
      };
    } else {
      // Training dummy: stands & auto-recovers
      p2Snap = {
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
    }

    // Update each fighter (freeze the victim during Jotaro's Time Stop or Gojo's Domain Expansion!)
    const freezeSlot = (slot: 0 | 1) =>
      (this.timeStopFrames > 0 && this.timeStopSlot === (slot === 0 ? 1 : 0)) ||
      (this.domainFrames > 0 && this.domainSlot === (slot === 0 ? 1 : 0));

    if (this.phase === "fighting") {
      if (!freezeSlot(0)) {
        this.updateFighter(
          this.fighters[0],
          this.fighters[1],
          p1Snap,
          p1Rec.attackPressed,
          p1Rec.qcfDetected,
        );
      }
      if (!freezeSlot(1)) {
        this.updateFighter(
          this.fighters[1],
          this.fighters[0],
          p2Snap,
          p2Rec.attackPressed,
          p2Rec.qcfDetected,
        );
      }
    } else {
      // ko_slowmo physics only
      for (const f of this.fighters) {
        this.applyPhysics(f);
        f.actionFrame++;
      }
    }

    // Resolve pushbox collision so fighters don't overlap
    this.resolvePushboxes();

    // Update projectiles & continuous beams (freeze enemy projectiles during Time Stop!)
    if (this.timeStopFrames <= 0) {
      this.updateProjectiles();
    }
    this.updateBeams(p1Snap, p2Snap);

    // Check melee & projectile hits
    if (this.phase === "fighting") {
      this.checkMeleeHit(this.fighters[0], this.fighters[1], p2Snap);
      this.checkMeleeHit(this.fighters[1], this.fighters[0], p1Snap);
      this.checkProjectileHits(p1Snap, p2Snap);
    }

    // Training mode auto-heal & meter refill
    if (this.mode === "training") {
      this.fighters[0].meter = Math.min(100, this.fighters[0].meter + 0.6);
      const dummy = this.fighters[1];
      if (dummy.stunFrames > 0) {
        this.trainingHealDelay = 75;
      } else if (this.trainingHealDelay > 0) {
        this.trainingHealDelay--;
      } else if (dummy.hp < dummy.config.maxHp) {
        dummy.hp = Math.min(dummy.config.maxHp, dummy.hp + 20);
      }
    }
  }

  private updateFighter(
    f: FighterRuntime,
    opp: FighterRuntime,
    snap: ReturnType<InputManager["getSnapshot"]>,
    attackBtn: AttackButton | null,
    qcfDetected: boolean,
  ): void {
    f.actionFrame++;

    if (f.comboTimer > 0) {
      f.comboTimer--;
      if (f.comboTimer === 0) f.comboCount = 0;
    }

    const onGround = f.y === 0;

    // Auto-face opponent when grounded & neutral/walking/crouching
    if (
      onGround &&
      (f.action === "idle" ||
        f.action === "walk_fwd" ||
        f.action === "walk_back" ||
        f.action === "crouch")
    ) {
      f.facing = opp.x >= f.x ? 1 : -1;
    }

    // Handle hitstun / guardstun / knockdown
    if (
      f.action === "hitstun" ||
      f.action === "guard" ||
      f.action === "crouch_guard"
    ) {
      f.stunFrames--;
      f.vx *= 0.82;
      this.applyPhysics(f);
      if (f.stunFrames <= 0) {
        f.action = f.action === "crouch_guard" && snap.down ? "crouch" : "idle";
        f.actionFrame = 0;
        f.vx = 0;
      }
      return;
    }

    if (f.action === "knockdown") {
      f.stunFrames--;
      f.vx *= 0.86;
      this.applyPhysics(f);
      if (f.y === 0 && f.actionFrame === 12) {
        this.spawnDust(f.x, FLOOR_Y, 6);
      }
      if (f.stunFrames <= 0 && f.y === 0) {
        f.action = "idle";
        f.actionFrame = 0;
        f.vx = 0;
      }
      return;
    }

    if (f.action === "ko" || f.action === "victory") {
      f.vx *= 0.85;
      this.applyPhysics(f);
      return;
    }

    // Toggle Jotaro Kujo's Star Platinum Stand mode with [L] key (or P2 [O]/Num3)!
    if (
      f.config.id === "jotaro" &&
      snap.standPressed &&
      f.action !== "special"
    ) {
      f.standOn = !f.standOn;
      this.audio.standToggle(f.standOn);
      this.sfxQueue.push(f.standOn ? "stand_on" : "stand_off");
      this.particles.push({
        x: f.x,
        y: FLOOR_Y + f.y - 108,
        vx: 0,
        vy: 0,
        size: f.standOn ? 14 : 60,
        color: f.standOn ? "#818cf8" : "#94a3b8",
        alpha: 0.95,
        life: 0,
        maxLife: 16,
        kind: "ring",
      });
      if (f.standOn) {
        this.spawnHitSparks(f.x - f.facing * 26, FLOOR_Y + f.y - 115, "#facc15", 8);
      }
    }

    // Toggle Madara Uchiha's Sharingan speed-boost mode with [L] key (or P2 [O]/Num3)!
    if (
      f.config.id === "madara" &&
      snap.standPressed &&
      f.action !== "special"
    ) {
      f.sharinganOn = !f.sharinganOn;
      this.audio.sharinganToggle(f.sharinganOn);
      this.sfxQueue.push(f.sharinganOn ? "sharingan_on" : "sharingan_off");
      this.particles.push({
        x: f.x,
        y: FLOOR_Y + f.y - 142,
        vx: 0,
        vy: 0,
        size: f.sharinganOn ? 10 : 54,
        color: f.sharinganOn ? "#dc2626" : "#64748b",
        alpha: 0.95,
        life: 0,
        maxLife: 16,
        kind: "ring",
      });
      if (f.sharinganOn) {
        this.spawnHitSparks(f.x, FLOOR_Y + f.y - 142, "#ef4444", 10);
      }
    }

    // Sukuna's Black Flash [M] short-range running command grab!
    if (f.action === "black_flash") {
      if (f.blackFlashPhase === "dash") {
        f.vx = f.facing * 13.8;
        this.applyPhysics(f);
        if (f.actionFrame % 2 === 0) {
          f.afterimages.push({
            x: f.x,
            y: f.y,
            facing: f.facing,
            pose: "walk_1",
            alpha: 0.65,
            tint: "#991b1b",
          });
          this.particles.push({
            x: f.x - f.facing * 18,
            y: FLOOR_Y + f.y - 90 + (Math.random() - 0.5) * 60,
            vx: -f.facing * 2.5,
            vy: (Math.random() - 0.5) * 2,
            size: 3 + Math.random() * 4,
            color: Math.random() < 0.45 ? "#09090b" : "#dc2626",
            alpha: 0.95,
            life: 0,
            maxLife: 10,
            kind: "spark",
          });
        }
        const dist = Math.abs(opp.x - f.x);
        const canGrab =
          dist <= 96 &&
          opp.action !== "knockdown" &&
          opp.action !== "ko" &&
          opp.y > -78;
        if (canGrab) {
          // GRAB CONNECT -> devastating BLACK FLASH (KOKUSEN)!
          f.blackFlashPhase = "hit";
          f.blackFlashHit = true;
          f.actionFrame = 0;
          f.vx = 0;
          opp.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x + f.facing * 78));
          const bfMove: MoveData = {
            ...f.config.moves.heavy_punch,
            id: "heavy_punch",
            label: "KOKUSEN!",
            damage: 145,
            chipDamage: 0,
            hitstun: 40,
            blockstun: 0,
            hitstop: 12,
            pushback: 32,
            knockdown: true,
            isFireArrow: false,
            isProjectile: false,
          };
          this.audio.blackFlash();
          this.sfxQueue.push("black_flash");
          this.shakeFrames = 22;
          this.shakeIntensity = 13;
          // Custom Black Flash speech bubble
          this.speechBubbles = this.speechBubbles.filter((b) => b.ownerSlot !== f.slot);
          this.speechBubbles.push({
            id: this.nextBubbleId++,
            ownerSlot: f.slot,
            text: "KOKUSEN!! BLACK FLASH!",
            age: 0,
            duration: 90,
            accentColor: "#dc2626",
          });
          const ix = f.x + f.facing * 76;
          const iy = FLOOR_Y + f.y - 122;
          this.spawnLightning(ix, iy, "#dc2626", 8);
          this.spawnLightning(ix, iy, "#09090b", 6);
          this.spawnHitSparks(ix, iy, "#ef4444", 24);
          this.particles.push({
            x: ix,
            y: iy,
            vx: 0,
            vy: 0,
            size: 16,
            color: "#dc2626",
            alpha: 1,
            life: 0,
            maxLife: 22,
            kind: "ring",
          });
          this.particles.push({
            x: ix,
            y: iy,
            vx: 0,
            vy: 0,
            size: 28,
            color: "#09090b",
            alpha: 0.95,
            life: 0,
            maxLife: 18,
            kind: "ring",
          });
          this.applyHit(f, opp, bfMove, false, false, ix, iy);
        } else if (f.actionFrame >= 13) {
          // Short range reached without catching opponent -> whiff recovery!
          f.blackFlashPhase = "whiff";
          f.actionFrame = 0;
          f.vx = f.facing * 2.2;
        }
      } else if (f.blackFlashPhase === "hit") {
        f.vx *= 0.72;
        this.applyPhysics(f);
        if (f.actionFrame >= 24) {
          f.action = "idle";
          f.actionFrame = 0;
          f.blackFlashPhase = undefined;
          f.blackFlashHit = false;
        }
      } else {
        f.vx *= 0.76;
        this.applyPhysics(f);
        if (f.actionFrame >= 16) {
          f.action = "idle";
          f.actionFrame = 0;
          f.blackFlashPhase = undefined;
          f.blackFlashHit = false;
        }
      }
      return;
    }

    if (
      f.config.id === "sukuna" &&
      snap.blackFlashPressed &&
      onGround &&
      (!isAttackAction(f.action) || (f.moveHasHit && (f.action === "light_punch" || f.action === "light_kick")))
    ) {
      f.facing = opp.x >= f.x ? 1 : -1;
      f.action = "black_flash";
      f.actionFrame = 0;
      f.blackFlashPhase = "dash";
      f.blackFlashHit = false;
      f.vx = f.facing * 13.8;
      this.audio.whoosh(true);
      this.spawnDust(f.x, FLOOR_Y, 6);
      return;
    }

    // Light Yagami's BLOOD NOTE [M] short-range grab: takes opponent's blood, writes their name & laughs maniacally!
    if (f.action === "blood_note") {
      if (f.bloodNotePhase === "dash") {
        f.vx = f.facing * 11.8;
        this.applyPhysics(f);
        const dist = Math.abs(opp.x - f.x);
        const canGrab =
          dist <= 92 &&
          opp.action !== "knockdown" &&
          opp.action !== "ko" &&
          opp.y > -78;
        if (canGrab) {
          f.bloodNotePhase = "write";
          f.actionFrame = 0;
          f.vx = 0;
          opp.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, f.x + f.facing * 78));
          opp.stunFrames = Math.max(opp.stunFrames, 62);
          opp.action = "hitstun";
          opp.actionFrame = 0;
          this.audio.penScratch();
          this.sfxQueue.push("pen_scratch");
          this.audio.lightLaugh();
          this.sfxQueue.push("light_laugh");
          // Blood splatter flying from opponent to Light's Death Note sheet!
          this.spawnHitSparks(opp.x, FLOOR_Y + opp.y - 122, "#dc2626", 18);
          this.shakeFrames = 10;
          this.shakeIntensity = 6;
          this.speechBubbles = this.speechBubbles.filter((b) => b.ownerSlot !== f.slot);
          this.speechBubbles.push({
            id: this.nextBubbleId++,
            ownerSlot: f.slot,
            text: "KUKUKU... HAHAHAHAHA!!",
            age: 0,
            duration: 92,
            accentColor: "#dc2626",
          });
        } else if (f.actionFrame >= 10) {
          f.bloodNotePhase = "whiff";
          f.actionFrame = 0;
          f.vx = f.facing * 1.8;
        }
      } else if (f.bloodNotePhase === "write") {
        f.vx = 0;
        if (f.actionFrame === 14 || f.actionFrame === 26 || f.actionFrame === 38) {
          this.audio.penScratch();
          this.sfxQueue.push("pen_scratch");
          this.particles.push({
            x: opp.x + (Math.random() - 0.5) * 32,
            y: FLOOR_Y + opp.y - 118 + (Math.random() - 0.5) * 40,
            vx: -f.facing * (3 + Math.random() * 2),
            vy: -2 - Math.random() * 2,
            size: 5 + Math.random() * 4,
            color: "#dc2626",
            alpha: 0.95,
            life: 0,
            maxLife: 18,
            kind: "spark",
          });
        }
        if (f.actionFrame === 48) {
          // Finish writing name in blood -> fatal shock burst!
          const bnMove: MoveData = {
            ...f.config.moves.heavy_punch,
            id: "heavy_punch",
            label: "NOTA DE SANGUE!",
            damage: 138,
            chipDamage: 0,
            hitstun: 40,
            blockstun: 0,
            hitstop: 12,
            pushback: 28,
            knockdown: true,
            isRyukSummon: false,
            isProjectile: false,
          };
          const ox = opp.x;
          const oy = FLOOR_Y + opp.y - 122;
          this.audio.heartAttack();
          this.sfxQueue.push("heart_attack");
          this.shakeFrames = 20;
          this.shakeIntensity = 12;
          this.spawnHitSparks(ox, oy, "#dc2626", 26);
          this.particles.push({
            x: ox, y: oy, vx: 0, vy: 0, size: 18, color: "#dc2626", alpha: 1, life: 0, maxLife: 24, kind: "ring",
          });
          this.applyHit(f, opp, bnMove, false, false, ox, oy);
        }
        if (f.actionFrame >= 60) {
          f.action = "idle";
          f.actionFrame = 0;
          f.bloodNotePhase = undefined;
        }
      } else {
        f.vx *= 0.76;
        this.applyPhysics(f);
        if (f.actionFrame >= 16) {
          f.action = "idle";
          f.actionFrame = 0;
          f.bloodNotePhase = undefined;
        }
      }
      return;
    }

    if (
      f.config.id === "light" &&
      snap.blackFlashPressed &&
      onGround &&
      (!isAttackAction(f.action) || (f.moveHasHit && (f.action === "light_punch" || f.action === "light_kick")))
    ) {
      f.facing = opp.x >= f.x ? 1 : -1;
      f.action = "blood_note";
      f.actionFrame = 0;
      f.bloodNotePhase = "dash";
      f.vx = f.facing * 11.8;
      this.audio.whoosh(false);
      this.spawnDust(f.x, FLOOR_Y, 5);
      return;
    }

    // Madara Uchiha: TEN-TAILS (JUUBI) SUMMON [M]!
    if (f.action === "juubi_summon") {
      f.vx = 0;
      const hitFrames = [20, 32, 46];
      if (hitFrames.includes(f.actionFrame) && opp.action !== "ko") {
        const isLast = f.actionFrame === 46;
        const dist = Math.abs(opp.x - f.x);
        if (dist <= 390) {
          const jMove: MoveData = {
            ...f.config.moves.heavy_punch,
            id: "heavy_punch",
            label: isLast ? "JUUBI SLAM!" : "DEZ CAUDAS!",
            damage: isLast ? 78 : 42,
            chipDamage: isLast ? 16 : 8,
            hitstun: isLast ? 38 : 24,
            blockstun: isLast ? 20 : 12,
            hitstop: isLast ? 12 : 5,
            pushback: isLast ? 34 : 14,
            knockdown: isLast,
            isMeteor: false,
            isProjectile: false,
          };
          const ox = opp.x;
          const oy = FLOOR_Y + opp.y - 122;
          this.shakeFrames = isLast ? 22 : 10;
          this.shakeIntensity = isLast ? 14 : 7;
          this.spawnHitSparks(ox, oy, isLast ? "#dc2626" : "#d6c3a5", isLast ? 28 : 16);
          this.particles.push({
            x: ox, y: oy, vx: 0, vy: 0, size: isLast ? 24 : 14, color: "#dc2626", alpha: 0.95, life: 0, maxLife: 20, kind: "ring",
          });
          this.applyHit(f, opp, jMove, false, false, ox, oy);
        }
      }
      if (f.actionFrame >= 62) {
        f.action = "idle";
        f.actionFrame = 0;
      }
      return;
    }

    if (
      f.config.id === "madara" &&
      snap.blackFlashPressed &&
      onGround &&
      (!isAttackAction(f.action) || (f.moveHasHit && (f.action === "light_punch" || f.action === "light_kick")))
    ) {
      f.facing = opp.x >= f.x ? 1 : -1;
      f.action = "juubi_summon";
      f.actionFrame = 0;
      f.vx = 0;
      this.audio.juubiRoar();
      this.sfxQueue.push("juubi_roar");
      this.shakeFrames = 14;
      this.shakeIntensity = 9;
      this.spawnDust(f.x + f.facing * 120, FLOOR_Y, 12);
      this.speechBubbles = this.speechBubbles.filter((b) => b.ownerSlot !== f.slot);
      this.speechBubbles.push({
        id: this.nextBubbleId++,
        ownerSlot: f.slot,
        text: "DESPERTE, DEZ CAUDAS (JUUBI)!",
        age: 0,
        duration: 85,
        accentColor: "#b91c1c",
      });
      return;
    }

    // Determine requested attack (standing, crouching, or jumping!)
    let requestedMove: MoveType | null = null;
    if (qcfDetected && f.meter >= 100 && onGround) {
      requestedMove = "special";
    } else if (attackBtn) {
      if (!onGround && !f.airAttackUsed) {
        if (attackBtn === "LP") requestedMove = "jump_lp";
        else if (attackBtn === "HP") requestedMove = "jump_hp";
        else if (attackBtn === "LK") requestedMove = "jump_lk";
        else if (attackBtn === "HK") requestedMove = "jump_hk";
      } else if (onGround && snap.down) {
        if (attackBtn === "LP") requestedMove = "crouch_lp";
        else if (attackBtn === "HP") requestedMove = "crouch_hp";
        else if (attackBtn === "LK") requestedMove = "crouch_lk";
        else if (attackBtn === "HK") requestedMove = "crouch_hk";
      } else if (onGround) {
        if (attackBtn === "LP") requestedMove = "light_punch";
        else if (attackBtn === "HP") requestedMove = "heavy_punch";
        else if (attackBtn === "LK") requestedMove = "light_kick";
        else if (attackBtn === "HK") requestedMove = "heavy_kick";
      }
    }

    // Currently performing an attack?
    if (isAttackAction(f.action)) {
      const move = f.config.moves[f.action];
      // Madara Sharingan [L]: accelerates normal attacks by ~50%!
      if (
        f.config.id === "madara" &&
        f.sharinganOn &&
        !move.isSusanooMode &&
        !move.isMeteor &&
        f.actionFrame % 2 === 1
      ) {
        f.actionFrame++;
      }
      const total = move.startup + move.active + move.recovery;

      // Landing Cancel for air attacks (standard arcade jump-in combo!)
      if (move.isAir) {
        this.applyPhysics(f);
        if (f.y === 0) {
          f.action = snap.down ? "crouch" : "idle";
          f.actionFrame = 0;
          f.vx = 0;
          f.airAttackUsed = false;
          this.spawnDust(f.x, FLOOR_Y, 5);
          return;
        }
        if (f.actionFrame >= total) {
          f.action = "jump";
          f.actionFrame = 0;
        }
        return;
      }

      // Combo cancel window (only after connecting on hit or block)
      if (
        requestedMove &&
        f.moveHasHit &&
        move.cancelableInto.includes(requestedMove)
      ) {
        this.startAttack(f, requestedMove);
        return;
      }

      // Special projectile spawn (Kenji / Lula / Bolsonaro Cloroquina / Gojo Hollow Purple) or continuous beam spawn
      if (
        (move.isProjectile || move.isBeam) &&
        !f.moveHasSpawnedProjectile &&
        f.actionFrame >= move.startup
      ) {
        f.moveHasSpawnedProjectile = true;
        if (move.isBeam) {
          this.spawnBeam(f, move);
        } else {
          this.spawnProjectile(f, move);
        }
      }

      // Gojo's Hollow Purple charging sparks (Blue + Red spiraling together!)
      if (move.isHollowPurple && f.actionFrame < move.startup) {
        f.vx *= 0.65;
        if (f.actionFrame % 2 === 0) {
          const t = f.actionFrame / Math.max(1, move.startup);
          const cx = f.x + f.facing * 92;
          const cy = FLOOR_Y + f.y - 142;
          const dist = 42 * (1 - t);
          const ang = t * Math.PI * 3.4;
          this.particles.push({
            x: cx + Math.cos(ang) * dist,
            y: cy + Math.sin(ang) * dist * 0.72,
            vx: -Math.cos(ang) * 1.4,
            vy: -Math.sin(ang) * 1.0,
            size: 3 + Math.random() * 3,
            color: t > 0.78 ? "#e879f9" : "#38bdf8",
            alpha: 0.95,
            life: 0,
            maxLife: 10,
            kind: "spark",
          });
          this.particles.push({
            x: cx - Math.cos(ang) * dist,
            y: cy - Math.sin(ang) * dist * 0.72,
            vx: Math.cos(ang) * 1.4,
            vy: Math.sin(ang) * 1.0,
            size: 3 + Math.random() * 3,
            color: t > 0.78 ? "#c084fc" : "#ef4444",
            alpha: 0.95,
            life: 0,
            maxLife: 10,
            kind: "spark",
          });
        }
      }

      // Sukuna's Fire Arrow (Fūga) drawing ember sparks!
      if (move.isFireArrow && f.actionFrame < move.startup) {
        f.vx *= 0.65;
        if (f.actionFrame % 2 === 0) {
          const cx = f.x + f.facing * 88;
          const cy = FLOOR_Y + f.y - 140;
          this.particles.push({
            x: cx + (Math.random() - 0.5) * 44,
            y: cy + (Math.random() - 0.5) * 44,
            vx: -f.facing * (1.2 + Math.random() * 1.5),
            vy: -1.5 - Math.random() * 2.5,
            size: 3 + Math.random() * 4,
            color: Math.random() < 0.4 ? "#fef08a" : Math.random() < 0.75 ? "#f97316" : "#dc2626",
            alpha: 0.95,
            life: 0,
            maxLife: 11,
            kind: "spark",
          });
        }
      }

      // Bolsonaro's M16 — 22-SHOT MACHINE GUN BARRAGE!
      if (move.isBulletRush) {
        const totalShots = move.totalShots ?? 22;
        const shotsFired = f.m16ShotsFired ?? 0;
        if (
          f.actionFrame >= move.startup &&
          shotsFired < totalShots &&
          (f.actionFrame - move.startup) % 3 === 0
        ) {
          const nextShot = shotsFired + 1;
          f.m16ShotsFired = nextShot;
          this.spawnM16Bullet(f, move, nextShot, totalShots);
        }
        f.vx *= 0.72;
      } else if (move.isTimeStopRush) {
        // Jotaro Kujo: STAR PLATINUM — THE WORLD! (Time Stop + ORA ORA ORA Rush!)
        f.vx = 0;
        const activeStart = move.startup;
        const barrageEnd = activeStart + 76;
        const finisherFrame = barrageEnd + 8;

        if (f.actionFrame < activeStart) {
          // Iconic cap-tip pose & expanding golden time-stop ripples!
          if (f.actionFrame % 6 === 1) {
            this.particles.push({
              x: f.x,
              y: FLOOR_Y + f.y - 115,
              vx: 0,
              vy: 0,
              size: 18,
              color: f.actionFrame % 12 === 1 ? "#facc15" : "#6366f1",
              alpha: 0.95,
              life: 0,
              maxLife: 24,
              kind: "ring",
            });
          }
        } else if (f.actionFrame >= activeStart && f.actionFrame < barrageEnd) {
          // Keep Star Platinum locked right in front of the frozen enemy!
          f.facing = opp.x >= f.x ? 1 : -1;
          f.standAttackX = opp.x - f.facing * 94;
          f.standAttackPose =
            Math.floor(f.actionFrame / 2) % 2 === 0 ? "stand_ora_1" : "stand_ora_2";
          f.standAttackTimer = 8;

          // Land 11 rapid ORA ORA punches directly on the frozen target!
          if ((f.actionFrame - activeStart) % 7 === 1) {
            const count = (f.oraCount ?? 0) + 1;
            f.oraCount = count;
            if (opp.action !== "ko") {
              const oraMove: MoveData = {
                ...move,
                damage: 14,
                chipDamage: 3,
                hitstun: 26,
                blockstun: 16,
                hitstop: 1,
                pushback: 0,
              };
              const impactX = opp.x + (Math.random() - 0.5) * 44;
              const impactY = FLOOR_Y + opp.y - 95 + (Math.random() - 0.5) * 65;
              this.applyHit(f, opp, oraMove, false, false, impactX, impactY);
              this.audio.oraPunch(count);
              this.sfxQueue.push("ora");
            }
          }
        } else if (f.actionFrame === finisherFrame) {
          // Time resumes! Star Platinum uppercut/finisher launches the enemy flying!
          this.timeStopFrames = 0;
          this.timeStopSlot = null;
          f.standAttackX = opp.x - f.facing * 88;
          f.standAttackPose = "stand_upper";
          f.standAttackTimer = 24;
          this.shakeFrames = 18;
          this.shakeIntensity = 11;
          if (opp.action !== "ko") {
            const finishMove: MoveData = {
              ...move,
              damage: 64,
              chipDamage: 14,
              hitstun: 38,
              blockstun: 20,
              hitstop: 12,
              pushback: 30,
              knockdown: true,
            };
            this.applyHit(f, opp, finishMove, false, false, opp.x, FLOOR_Y + opp.y - 122);
            this.spawnHitSparks(opp.x, FLOOR_Y + opp.y - 122, "#facc15", 24);
          }
        }
      } else if (move.isDomainExpansion) {
        // Satoru Gojo: EXPANSÃO DE DOMÍNIO — MURYŌ KŪSHO (Infinite Void!)
        f.vx = 0;
        const activeStart = move.startup;
        const tickEnd = activeStart + 114;
        const shatterFrame = activeStart + 120;

        if (f.actionFrame < activeStart) {
          // Blindfold pull cut-in + expanding cyan singularity ring!
          if (f.actionFrame % 8 === 2) {
            this.particles.push({
              x: f.x,
              y: FLOOR_Y + f.y - 118,
              vx: 0,
              vy: 0,
              size: 16,
              color: "#38bdf8",
              alpha: 0.95,
              life: 0,
              maxLife: 24,
              kind: "ring",
            });
          }
        } else if (f.actionFrame >= activeStart && f.actionFrame < tickEnd) {
          // Periodic infinite-information overload hits on the paralyzed opponent!
          if ((f.actionFrame - activeStart) % 14 === 2 && opp.action !== "ko") {
            const idx = Math.floor((f.actionFrame - activeStart) / 14);
            const tickMove: MoveData = {
              ...move,
              damage: 14,
              chipDamage: 6,
              hitstun: 28,
              blockstun: 16,
              hitstop: 1,
              pushback: 0,
            };
            const ix = opp.x + (Math.random() - 0.5) * 34;
            const iy = FLOOR_Y + opp.y - 135 + (Math.random() - 0.5) * 36;
            this.applyHit(f, opp, tickMove, false, false, ix, iy);
            this.audio.domainTick(idx);
            this.sfxQueue.push("domain_tick");
            this.particles.push({
              x: opp.x,
              y: FLOOR_Y + opp.y - 148,
              vx: 0,
              vy: 0,
              size: 12,
              color: idx % 2 === 0 ? "#e0f2fe" : "#c084fc",
              alpha: 0.95,
              life: 0,
              maxLife: 22,
              kind: "ring",
            });
          }
        } else if (f.actionFrame === shatterFrame) {
          // Infinite Void shatters outward in a blinding cosmic blast!
          this.domainFrames = 0;
          this.domainSlot = null;
          this.shakeFrames = 22;
          this.shakeIntensity = 12;
          if (opp.action !== "ko") {
            const shatterMove: MoveData = {
              ...move,
              damage: 88,
              chipDamage: 22,
              hitstun: 40,
              blockstun: 22,
              hitstop: 12,
              pushback: 32,
              knockdown: true,
            };
            this.applyHit(f, opp, shatterMove, false, false, opp.x, FLOOR_Y + opp.y - 122);
            this.spawnHitSparks(opp.x, FLOOR_Y + opp.y - 122, "#38bdf8", 30);
            this.spawnHitSparks(opp.x, FLOOR_Y + opp.y - 122, "#c084fc", 20);
          }
        }
      } else if (move.isMalevolentShrine) {
        // Ryomen Sukuna: EXPANSÃO DE DOMÍNIO — FUKUMA MIZUSHI (Malevolent Shrine!)
        f.vx = 0;
        const activeStart = move.startup;
        const slashEnd = activeStart + 132;
        const climaxFrame = activeStart + 138;

        if (f.actionFrame < activeStart) {
          if (f.actionFrame % 8 === 2) {
            this.particles.push({
              x: f.x,
              y: FLOOR_Y + f.y - 118,
              vx: 0,
              vy: 0,
              size: 16,
              color: "#dc2626",
              alpha: 0.95,
              life: 0,
              maxLife: 24,
              kind: "ring",
            });
          }
        } else if (f.actionFrame >= activeStart && f.actionFrame < slashEnd) {
          // Rapid Dismantle & Cleave slashes tearing apart the trapped opponent while Sukuna sits on his throne!
          if ((f.actionFrame - activeStart) % 9 === 1 && opp.action !== "ko") {
            const idx = Math.floor((f.actionFrame - activeStart) / 9);
            const slashMove: MoveData = {
              ...move,
              damage: 10,
              chipDamage: 5,
              hitstun: 26,
              blockstun: 16,
              hitstop: 1,
              pushback: 0,
            };
            const ix = opp.x + (Math.random() - 0.5) * 60;
            const iy = FLOOR_Y + opp.y - 108 + (Math.random() - 0.5) * 90;
            this.applyHit(f, opp, slashMove, false, false, ix, iy);
            this.audio.dismantleSlash(idx);
            this.sfxQueue.push("dismantle");
            this.particles.push({
              x: ix,
              y: iy,
              vx: 0,
              vy: 0,
              size: 72 + Math.random() * 44,
              color: idx % 2 === 0 ? "#ffffff" : "#ef4444",
              alpha: 1,
              life: 0,
              maxLife: 10,
              kind: "slash",
              angle: (Math.random() - 0.5) * Math.PI,
            });
            this.shakeFrames = Math.max(this.shakeFrames, 4);
            this.shakeIntensity = 5;
          }
        } else if (f.actionFrame === climaxFrame) {
          // Colossal cross-slash detonation ends Malevolent Shrine!
          this.domainFrames = 0;
          this.domainSlot = null;
          this.shakeFrames = 24;
          this.shakeIntensity = 14;
          if (opp.action !== "ko") {
            const finishMove: MoveData = {
              ...move,
              damage: 76,
              chipDamage: 20,
              hitstun: 40,
              blockstun: 22,
              hitstop: 12,
              pushback: 32,
              knockdown: true,
            };
            const ox = opp.x;
            const oy = FLOOR_Y + opp.y - 118;
            this.applyHit(f, opp, finishMove, false, false, ox, oy);
            this.particles.push({
              x: ox, y: oy, vx: 0, vy: 0, size: 190, color: "#ffffff", alpha: 1, life: 0, maxLife: 16, kind: "slash", angle: Math.PI / 4,
            });
            this.particles.push({
              x: ox, y: oy, vx: 0, vy: 0, size: 190, color: "#dc2626", alpha: 1, life: 0, maxLife: 16, kind: "slash", angle: -Math.PI / 4,
            });
            this.spawnHitSparks(ox, oy, "#dc2626", 32);
            this.audio.dismantleSlash(3);
          }
        }
      } else if (move.isDeathNote) {
        // Light Yagami: DEATH NOTE — writes opponent's name & kills with heart attack!
        f.vx = 0;
        const activeStart = move.startup;
        const writeEnd = activeStart + 120;
        const climaxFrame = activeStart + 128;

        if (f.actionFrame < activeStart) {
          if (f.actionFrame % 10 === 2) {
            this.particles.push({
              x: f.x,
              y: FLOOR_Y + f.y - 118,
              vx: 0,
              vy: 0,
              size: 16,
              color: "#dc2626",
              alpha: 0.9,
              life: 0,
              maxLife: 22,
              kind: "ring",
            });
          }
        } else if (f.actionFrame >= activeStart && f.actionFrame < writeEnd) {
          if ((f.actionFrame - activeStart) % 15 === 1 && opp.action !== "ko") {
            const tickMove: MoveData = {
              ...move,
              damage: 14,
              chipDamage: 6,
              hitstun: 28,
              blockstun: 16,
              hitstop: 1,
              pushback: 0,
            };
            const ix = opp.x;
            const iy = FLOOR_Y + opp.y - 118;
            this.applyHit(f, opp, tickMove, false, false, ix, iy);
            this.audio.penScratch();
            this.sfxQueue.push("pen_scratch");
            this.audio.heartAttack();
            this.sfxQueue.push("heart_attack");
            this.particles.push({
              x: ix,
              y: iy,
              vx: 0,
              vy: 0,
              size: 20,
              color: "#dc2626",
              alpha: 0.92,
              life: 0,
              maxLife: 18,
              kind: "ring",
            });
            this.shakeFrames = Math.max(this.shakeFrames, 6);
            this.shakeIntensity = 6;
          }
        } else if (f.actionFrame === climaxFrame) {
          this.domainFrames = 0;
          this.domainSlot = null;
          this.shakeFrames = 26;
          this.shakeIntensity = 15;
          this.audio.heartAttack();
          this.sfxQueue.push("heart_attack");
          this.audio.lightLaugh();
          this.sfxQueue.push("light_laugh");
          if (opp.action !== "ko") {
            const finishMove: MoveData = {
              ...move,
              damage: 96,
              chipDamage: 22,
              hitstun: 42,
              blockstun: 22,
              hitstop: 14,
              pushback: 30,
              knockdown: true,
            };
            const ox = opp.x;
            const oy = FLOOR_Y + opp.y - 122;
            this.applyHit(f, opp, finishMove, false, false, ox, oy);
            this.spawnHitSparks(ox, oy, "#dc2626", 34);
            this.spawnLightning(ox, oy, "#dc2626", 7);
            this.particles.push({
              x: ox, y: oy, vx: 0, vy: 0, size: 28, color: "#000000", alpha: 0.95, life: 0, maxLife: 24, kind: "ring",
            });
          }
        }
      } else if (move.isOgreRush) {
        const activeStart = move.startup;
        const activeEnd = activeStart + move.active;
        const step = f.ogreComboStep ?? 0;

        if (f.actionFrame < activeStart) {
          // Red aura & red lightning charging phase before dashing at target!
          f.vx = 0;
          if (f.actionFrame % 3 === 0) {
            this.spawnLightning(f.x, FLOOR_Y + f.y - 108, "#ef4444", 3);
            this.particles.push({
              x: f.x + (Math.random() - 0.5) * 90,
              y: FLOOR_Y + f.y - 12 - Math.random() * 30,
              vx: (Math.random() - 0.5) * 1.4,
              vy: -5.5 - Math.random() * 3.5,
              size: 4 + Math.random() * 4,
              color: Math.random() < 0.35 ? "#fee2e2" : "#dc2626",
              alpha: 0.95,
              life: 0,
              maxLife: 16,
              kind: "spark",
            });
          }
        } else if (f.actionFrame < activeEnd) {
          const distToOpp = Math.abs(opp.x - f.x);
          if (step === 0) {
            // Dash furiously straight toward the target with crimson afterimages & lightning!
            f.facing = opp.x >= f.x ? 1 : -1;
            f.vx = f.facing * (move.dashSpeed ?? 17.5);
            if (f.actionFrame % 2 === 0) {
              f.afterimages.push({
                x: f.x,
                y: f.y,
                facing: f.facing,
                pose: "special_1",
                alpha: 0.65,
                tint: "#dc2626",
              });
              this.spawnLightning(f.x, FLOOR_Y + f.y - 100, "#ef4444", 2);
            }
            if (distToOpp <= 98 || f.actionFrame >= activeStart + 18) {
              f.ogreComboStep = 1;
              f.moveHasHit = false;
              this.ogreNextHitFrame[f.slot] = f.actionFrame + 6;
              f.vx = f.facing * 4.5;
              this.audio.whoosh(false);
            }
          } else {
            // 7-hit Super Combo: Punch -> Heavy Punch -> Knee -> Kick -> Knee -> Heavy Punch -> Brutal High Kick!
            f.vx = distToOpp > 76 ? f.facing * 5.2 : f.facing * 1.4;
            if (f.actionFrame % 4 === 0) {
              this.spawnLightning(f.x, FLOOR_Y + f.y - 108, "#dc2626", 2);
            }
            if (step < 7 && f.actionFrame >= this.ogreNextHitFrame[f.slot]) {
              const nextStep = step + 1;
              f.ogreComboStep = nextStep;
              f.moveHasHit = false;
              this.ogreNextHitFrame[f.slot] = f.actionFrame + (nextStep === 7 ? 12 : 6);
              const isHeavyHit = nextStep === 2 || nextStep === 3 || nextStep === 5 || nextStep === 6 || nextStep === 7;
              this.audio.whoosh(isHeavyHit);
              if (nextStep === 3 || nextStep === 5 || nextStep === 7) {
                f.afterimages.push({
                  x: f.x,
                  y: f.y,
                  facing: f.facing,
                  pose: nextStep === 7 ? "heavy_kick" : "special_2",
                  alpha: 0.6,
                  tint: "#ef4444",
                });
              }
            }
          }
        } else {
          f.vx *= 0.76;
        }
      } else if (move.isComboRush) {
        const activeStart = move.startup;
        const flurryEnd = activeStart + 20;
        const finisherStart = flurryEnd + 2;
        const finisherEnd = activeStart + move.active;

        if (f.actionFrame >= activeStart && f.actionFrame < flurryEnd) {
          // Dash in during first 8 frames or until close to opponent
          const distToOpp = Math.abs(opp.x - f.x);
          f.vx = distToOpp > 88 ? f.facing * (move.dashSpeed ?? 12) : f.facing * 2.2;
          if (f.actionFrame % 3 === 0) {
            f.afterimages.push({
              x: f.x,
              y: f.y,
              facing: f.facing,
              pose: 'special_2',
              alpha: 0.6,
              tint: '#ef4444',
            });
          }
          // Reset moveHasHit every 5 frames to deliver 4 rapid knife slashes!
          if ((f.actionFrame - activeStart) % 5 === 0) {
            f.moveHasHit = false;
          }
        } else if (f.actionFrame === finisherStart) {
          // Launch the BRUTAL FINISHER KICK!
          f.moveHasHit = false;
          f.vx = f.facing * 7.5;
          this.audio.whoosh(true);
        } else if (f.actionFrame > finisherStart && f.actionFrame < finisherEnd) {
          f.vx *= 0.84;
        } else {
          f.vx *= 0.72;
        }
      } else if (move.dashSpeed) {
        if (
          f.actionFrame >= move.startup &&
          f.actionFrame < move.startup + move.active
        ) {
          f.vx = f.facing * move.dashSpeed;
          if (f.actionFrame % 2 === 0) {
            f.afterimages.push({
              x: f.x,
              y: f.y,
              facing: f.facing,
              pose: "special_2",
              alpha: 0.65,
              tint: "#00e5ff",
            });
            this.spawnLightning(f.x, FLOOR_Y + f.y - 90, "#00e5ff", 3);
          }
        } else {
          f.vx *= 0.72;
        }
      } else {
        f.vx *= 0.78;
      }

      this.applyPhysics(f);

      if (f.actionFrame >= total) {
        f.action = move.isCrouch && snap.down ? "crouch" : "idle";
        f.actionFrame = 0;
        f.vx = 0;
      }
      return;
    }

    // Start new attack from neutral/walk/crouch/air
    if (requestedMove) {
      this.startAttack(f, requestedMove);
      return;
    }

    // Jump
    if (onGround && snap.upPressed) {
      f.vy = f.config.jumpVelocity;
      const moveDir = (snap.right ? 1 : 0) - (snap.left ? 1 : 0);
      f.vx = moveDir * (f.config.walkSpeed * 1.08);
      f.action = "jump";
      f.actionFrame = 0;
      f.airAttackUsed = false;
      this.spawnDust(f.x, FLOOR_Y, 6);
      this.applyPhysics(f);
      return;
    }

    // Airborne
    if (!onGround) {
      this.applyPhysics(f);
      if (f.y === 0) {
        f.action = snap.down ? "crouch" : "idle";
        f.actionFrame = 0;
        f.vx = 0;
        f.airAttackUsed = false;
        this.spawnDust(f.x, FLOOR_Y, 5);
      }
      return;
    }

    // Crouch
    if (snap.down) {
      f.vx = 0;
      if (f.action !== "crouch") {
        f.action = "crouch";
        f.actionFrame = 0;
      }
      return;
    }

    // Walking (distance-synchronized 6-frame stride to eliminate foot sliding!)
    const moveDir = (snap.right ? 1 : 0) - (snap.left ? 1 : 0);
    if (moveDir !== 0) {
      const movingForward = moveDir === f.facing;
      const speed = movingForward ? f.config.walkSpeed : f.config.backWalkSpeed;
      f.vx = moveDir * speed;
      const nextAct: FighterAction = movingForward ? "walk_fwd" : "walk_back";
      if (f.action !== nextAct) {
        f.action = nextAct;
        f.actionFrame = 0;
      }

      const prevX = f.x;
      this.applyPhysics(f);
      const actualDx = f.x - prevX;

      // 1 full 6-frame double-stride = 132px of real ground travel (~22px per frame)
      const prevStep = Math.floor(Math.abs(f.walkDistance) / 66);
      f.walkDistance += actualDx * f.facing;
      const currStep = Math.floor(Math.abs(f.walkDistance) / 66);
      if (currStep !== prevStep && Math.abs(actualDx) > 0.1) {
        this.spawnDust(f.x - moveDir * 16, FLOOR_Y, 2);
      }
    } else {
      f.vx = 0;
      if (f.action !== "idle") {
        f.action = "idle";
        f.actionFrame = 0;
      }
    }
  }

  private startAttack(f: FighterRuntime, moveId: MoveType): void {
    const move = f.config.moves[moveId];
    f.action = moveId;
    f.actionFrame = 0;
    f.moveHasHit = false;
    f.moveHasSpawnedProjectile = false;

    if (move.isAir) {
      f.airAttackUsed = true;
      const heavy = moveId === "jump_hp" || moveId === "jump_hk";
      this.audio.whoosh(heavy);
      return;
    }

    f.vx = 0;

    if (move.meterCost > 0) {
      f.meter = Math.max(0, f.meter - move.meterCost);
      this.superFlashFrames = 14;
      this.superFlashSlot = f.slot;
      this.shakeFrames = 10;
      this.shakeIntensity = 6;
      if (f.config.id === "kuro") {
        this.audio.specialThunder();
        this.sfxQueue.push("sp_thunder");
      } else if (f.config.id === "goku" || f.config.id === "vegeta") {
        this.audio.specialKamehameha();
        this.sfxQueue.push("sp_kame");
      } else if (f.config.id === "bolsonaro") {
        f.m16ShotsFired = 0;
        this.audio.m16Cock();
        this.sfxQueue.push("m16_cock");
        this.sayQuote(f, "special", true);
      } else if (f.config.id === "yujiro") {
        f.ogreComboStep = 0;
        f.redAuraFrames = move.startup + move.active + 10;
        this.ogreNextHitFrame[f.slot] = 0;
        this.audio.specialOgreAura();
        this.sfxQueue.push("sp_ogre");
        this.spawnLightning(f.x, FLOOR_Y + f.y - 108, "#ef4444", 6);
      } else if (f.config.id === "jotaro") {
        f.oraCount = 0;
        this.timeStopFrames = move.startup + 84;
        this.timeStopSlot = f.slot;
        this.audio.specialTimeStop();
        this.sfxQueue.push("sp_timestop");
        this.sayQuote(f, "special", true);
        this.particles.push({
          x: f.x,
          y: FLOOR_Y + f.y - 115,
          vx: 0,
          vy: 0,
          size: 24,
          color: "#facc15",
          alpha: 1,
          life: 0,
          maxLife: 32,
          kind: "ring",
        });
      } else if (f.config.id === "gojo") {
        this.domainFrames = move.startup + 124;
        this.domainSlot = f.slot;
        this.audio.domainExpansion();
        this.sfxQueue.push("sp_domain");
        this.sayQuote(f, "special", true);
        this.particles.push({
          x: f.x,
          y: FLOOR_Y + f.y - 118,
          vx: 0,
          vy: 0,
          size: 28,
          color: "#38bdf8",
          alpha: 1,
          life: 0,
          maxLife: 34,
          kind: "ring",
        });
      } else if (f.config.id === "sukuna") {
        this.domainFrames = move.startup + 148;
        this.domainSlot = f.slot;
        this.audio.malevolentShrine();
        this.sfxQueue.push("sp_shrine");
        this.sayQuote(f, "special", true);
        this.particles.push({
          x: f.x,
          y: FLOOR_Y + f.y - 118,
          vx: 0,
          vy: 0,
          size: 32,
          color: "#dc2626",
          alpha: 1,
          life: 0,
          maxLife: 34,
          kind: "ring",
        });
      } else if (f.config.id === "light") {
        this.domainFrames = move.startup + 136;
        this.domainSlot = f.slot;
        this.audio.deathNoteChime();
        this.sfxQueue.push("sp_deathnote");
        this.sayQuote(f, "special", true);
        this.particles.push({
          x: f.x,
          y: FLOOR_Y + f.y - 118,
          vx: 0,
          vy: 0,
          size: 32,
          color: "#dc2626",
          alpha: 1,
          life: 0,
          maxLife: 34,
          kind: "ring",
        });
      } else if (f.config.id === "madara") {
        // Perfect Blue Susanoo mode lasts 10 FULL SECONDS (600 frames at 60fps)!
        f.susanooFrames = 600;
        this.audio.susanooAwaken();
        this.sfxQueue.push("susanoo_awaken");
        this.sayQuote(f, "special", true);
        this.shakeFrames = 18;
        this.shakeIntensity = 10;
        this.particles.push({
          x: f.x,
          y: FLOOR_Y + f.y - 125,
          vx: 0,
          vy: 0,
          size: 36,
          color: "#2563eb",
          alpha: 1,
          life: 0,
          maxLife: 34,
          kind: "ring",
        });
      } else {
        this.audio.specialFireball();
        this.sfxQueue.push("sp_fire");
      }
      // Dramatic ring burst around fighter
      this.particles.push({
        x: f.x,
        y: FLOOR_Y + f.y - 105,
        vx: 0,
        vy: 0,
        size: 16,
        color: f.config.secondaryColor,
        alpha: 1,
        life: 0,
        maxLife: 22,
        kind: "ring",
      });
    } else {
      const heavy =
        moveId === "heavy_punch" ||
        moveId === "heavy_kick" ||
        moveId === "crouch_hp" ||
        moveId === "crouch_hk";
      if (move.isHollowPurple) {
        this.audio.hollowPurpleCharge();
        this.sfxQueue.push("purple_charge");
        this.sayQuote(f, "projectile", true);
      } else if (move.isFireArrow) {
        this.audio.fireArrowCharge();
        this.sfxQueue.push("fire_charge");
        this.sayQuote(f, "projectile", true);
      } else {
        this.audio.whoosh(heavy);
      }
      if (heavy && !move.isHollowPurple && !move.isFireArrow) {
        f.vx = f.facing * (move.isCrouch ? 3.5 : 4.5);
      }
      // When Jotaro's Stand Mode is ON, alter ALL normal attacks (except Star Finger & Special)!
      if (
        f.config.id === "jotaro" &&
        f.standOn &&
        !move.isStarFinger &&
        !move.isTimeStopRush
      ) {
        if (moveId === "crouch_lp" || moveId === "crouch_hp") {
          f.standAttackPose = "stand_ora_1";
        } else if (moveId === "heavy_kick" || moveId === "jump_hk") {
          f.standAttackPose = "stand_upper";
        } else if (moveId === "light_kick" || moveId === "crouch_lk" || moveId === "crouch_hk" || moveId === "jump_lk") {
          f.standAttackPose = "stand_kick";
        } else {
          f.standAttackPose = "stand_punch";
        }
        f.standAttackX = f.x + f.facing * 64;
        f.standAttackTimer = move.startup + move.active + 6;
      }
    }
  }

  private spawnBeam(f: FighterRuntime, move: MoveData): void {
    if (move.isStarFinger) {
      // Star Finger ALWAYS works identically whether Stand is ON or OFF!
      this.audio.starFinger();
      this.sfxQueue.push("star_finger");
      this.sayQuote(f, "projectile");
      f.standAttackPose = "stand_punch";
      f.standAttackX = f.x + f.facing * 42;
      f.standAttackTimer = 18;
      this.beams.push({
        ownerSlot: f.slot,
        beamPrefix: "starfinger",
        x: f.x + f.facing * 82,
        y: FLOOR_Y + f.y - 134,
        facing: f.facing,
        length: 68,
        maxLength: 278,
        height: 44,
        age: 0,
        duration: 16,
        hitCooldown: 0,
        hitsRemaining: 1,
        damagePerHit: move.damage,
        chipPerHit: move.chipDamage,
        active: true,
      });
      return;
    }

    const isBigBang = f.config.id === "vegeta";
    this.shakeFrames = 28;
    this.shakeIntensity = isBigBang ? 8 : 7;
    this.beams.push({
      ownerSlot: f.slot,
      beamPrefix: isBigBang ? "bigbang" : "kame",
      x: f.x + f.facing * (isBigBang ? 130 : 44),
      y: FLOOR_Y + f.y - (isBigBang ? 130 : 96),
      facing: f.facing,
      length: 52,
      maxLength: 880,
      height: isBigBang ? 70 : 64,
      age: 0,
      duration: move.active,
      hitCooldown: 0,
      hitsRemaining: 10,
      damagePerHit: move.damage,
      chipPerHit: move.chipDamage,
      active: true,
    });
  }

  private updateBeams(
    p1Snap: ReturnType<InputManager["getSnapshot"]>,
    p2Snap: ReturnType<InputManager["getSnapshot"]>,
  ): void {
    for (const b of this.beams) {
      if (!b.active) continue;
      b.age++;
      const isStarFinger = b.beamPrefix === "starfinger";
      if (isStarFinger) {
        if (b.age > b.duration - 6) {
          b.length = Math.max(24, b.length - 44);
        } else {
          b.length = Math.min(b.maxLength, b.length + 68);
        }
      } else {
        b.length = Math.min(b.maxLength, b.length + 46);
      }
      if (b.hitCooldown > 0) b.hitCooldown--;

      // Continuous energy sparks along the beam
      if (b.age % 2 === 0) {
        const isBigBang = b.beamPrefix === "bigbang";
        const rx = b.x + b.facing * (isStarFinger ? b.length : Math.random() * b.length);
        this.particles.push({
          x: rx,
          y: b.y + (Math.random() - 0.5) * b.height * (isStarFinger ? 0.5 : 1),
          vx: b.facing * (3 + Math.random() * 5),
          vy: (Math.random() - 0.5) * 3,
          size: isStarFinger ? 4 + Math.random() * 3 : 4 + Math.random() * 5,
          color: isStarFinger
            ? Math.random() < 0.5
              ? "#fef08a"
              : "#818cf8"
            : isBigBang
              ? Math.random() < 0.45
                ? "#f5d0fe"
                : "#a855f7"
              : Math.random() < 0.5
                ? "#ffffff"
                : "#38bdf8",
          alpha: 0.95,
          life: 0,
          maxLife: 10,
          kind: "spark",
        });
      }

      // Multi-hit collision check
      if (
        this.phase === "fighting" &&
        b.hitsRemaining > 0 &&
        b.hitCooldown === 0
      ) {
        const att = this.fighters[b.ownerSlot];
        const def = this.fighters[b.ownerSlot === 0 ? 1 : 0];
        const defSnap = def.slot === 0 ? p1Snap : p2Snap;

        if (def.action !== "knockdown" && def.action !== "ko") {
          const beamRect: Rect = {
            x: b.facing === 1 ? b.x : b.x - b.length,
            y: b.y - b.height / 2,
            w: b.length,
            h: b.height,
          };
          const hurtbox = this.getHurtbox(def);
          if (rectsOverlap(beamRect, hurtbox)) {
            b.hitsRemaining--;
            b.hitCooldown = 6;
            const move =
              b.beamPrefix === "starfinger"
                ? att.config.moves.heavy_punch
                : att.config.moves.special;
            const guard = this.evaluateBlock(def, defSnap, move.hitHeight);
            this.applyHit(
              att,
              def,
              move,
              guard.blocked,
              guard.crouchBlock,
              def.x,
              b.y,
            );
          }
        }
      }

      if (b.age >= b.duration) {
        b.active = false;
      }
    }
    this.beams = this.beams.filter((b) => b.active);
  }

  private spawnProjectile(f: FighterRuntime, move: MoveData): void {
    const isImposto = f.config.id === "lula";
    const isCrimson = f.config.id === "khazan";
    const isKnife = f.config.id === "orlando" && move.id === "heavy_punch";
    const isCloroquina = f.config.id === "bolsonaro" && move.id === "heavy_punch";
    const isAirwave = f.config.id === "yujiro" && move.id === "heavy_punch";
    const isPurple = Boolean(move.isHollowPurple);
    const isFireArrow = Boolean(move.isFireArrow);
    const isRyuk = Boolean(move.isRyukSummon);
    const isMeteor = Boolean(move.isMeteor);

    if (isMeteor) {
      this.audio.meteorLaunch();
      this.sfxQueue.push("meteor_launch");
      this.sayQuote(f, "projectile", true);
      this.shakeFrames = Math.max(this.shakeFrames, 14);
      this.shakeIntensity = Math.max(this.shakeIntensity, 9);
      this.spawnHitSparks(f.x + f.facing * 92, FLOOR_Y + f.y - 150, "#f97316", 22);
    } else if (isRyuk) {
      this.audio.ryukSummon();
      this.sfxQueue.push("ryuk_summon");
      this.sayQuote(f, "projectile", true);
      this.shakeFrames = Math.max(this.shakeFrames, 8);
      this.shakeIntensity = Math.max(this.shakeIntensity, 6);
      this.spawnHitSparks(f.x + f.facing * 72, FLOOR_Y + f.y - 142, "#1e1b4b", 16);
    } else if (isFireArrow) {
      this.audio.fireArrowLaunch();
      this.sfxQueue.push("fire_launch");
      this.shakeFrames = Math.max(this.shakeFrames, 12);
      this.shakeIntensity = Math.max(this.shakeIntensity, 8);
      this.spawnHitSparks(f.x + f.facing * 98, FLOOR_Y + f.y - 138, "#f97316", 20);
      this.particles.push({
        x: f.x + f.facing * 98,
        y: FLOOR_Y + f.y - 138,
        vx: 0,
        vy: 0,
        size: 20,
        color: "#fb923c",
        alpha: 1,
        life: 0,
        maxLife: 16,
        kind: "ring",
      });
    } else if (isPurple) {
      this.audio.hollowPurpleLaunch();
      this.sfxQueue.push("purple_launch");
      this.shakeFrames = Math.max(this.shakeFrames, 12);
      this.shakeIntensity = Math.max(this.shakeIntensity, 8);
      this.spawnHitSparks(f.x + f.facing * 96, FLOOR_Y + f.y - 142, "#d946ef", 18);
      this.particles.push({
        x: f.x + f.facing * 96,
        y: FLOOR_Y + f.y - 142,
        vx: 0,
        vy: 0,
        size: 20,
        color: "#a855f7",
        alpha: 1,
        life: 0,
        maxLife: 18,
        kind: "ring",
      });
    } else if (isCloroquina) {
      this.audio.cloroquinaThrow();
      this.sfxQueue.push("cloroquina");
      this.sayQuote(f, "projectile");
    } else if (isAirwave) {
      this.audio.airPressurePunch();
      this.sfxQueue.push("air_punch");
      this.shakeFrames = Math.max(this.shakeFrames, 5);
      this.shakeIntensity = Math.max(this.shakeIntensity, 4);
      // Air compression burst ring right in front of Yujiro's fist!
      this.particles.push({
        x: f.x + f.facing * 92,
        y: FLOOR_Y + f.y - 130,
        vx: 0,
        vy: 0,
        size: 12,
        color: "#f8fafc",
        alpha: 0.95,
        life: 0,
        maxLife: 10,
        kind: "ring",
      });
    }

    this.projectiles.push({
      id: this.nextProjectileId++,
      ownerSlot: f.slot,
      spritePrefix: isMeteor
        ? "meteor"
        : isRyuk
          ? "ryuk"
          : isFireArrow
            ? "firearrow"
            : isPurple
              ? "purple"
              : isAirwave
                ? "airwave"
                : isCloroquina
                  ? "cloroquina"
                  : isKnife
                    ? "knife"
                    : isImposto
                      ? "imposto"
                      : isCrimson
                        ? "crimson"
                        : "hadou",
      x: f.x + f.facing * (isMeteor ? 104 : isRyuk ? 96 : isFireArrow ? 104 : isPurple ? 102 : isAirwave ? 94 : isImposto ? 90 : isCloroquina ? 84 : isKnife ? 64 : 76),
      y: FLOOR_Y + f.y - (isMeteor ? 168 : isRyuk ? 148 : isFireArrow ? 138 : isPurple ? 142 : isAirwave ? 130 : isCloroquina ? 132 : isKnife ? 124 : 114),
      vx: f.facing * (isMeteor ? 13.4 : isRyuk ? 15.2 : isFireArrow ? 16.5 : isPurple ? 13.8 : isAirwave ? 15.8 : isKnife ? 14.0 : isCloroquina ? 11.8 : isImposto ? 9.5 : isCrimson ? 11.2 : 10.5),
      radius: isMeteor ? 50 : isRyuk ? 48 : isFireArrow ? 42 : isPurple ? 44 : isAirwave ? 34 : isCloroquina ? 24 : isKnife ? 22 : isImposto ? 42 : 30,
      damage: move.damage,
      chipDamage: move.chipDamage,
      hitstun: move.hitstun,
      blockstun: move.blockstun,
      hitstop: move.hitstop,
      pushback: move.pushback,
      color: isMeteor ? "#f97316" : isRyuk ? "#991b1b" : isFireArrow ? "#f97316" : isPurple ? "#a855f7" : isAirwave ? "#ef4444" : isCloroquina ? "#38bdf8" : isKnife ? "#e2e8f0" : isImposto ? "#facc15" : isCrimson ? "#f43f5e" : "#38bdf8",
      age: 0,
      active: true,
      knockdown: isPurple || isFireArrow || isRyuk || isMeteor ? true : undefined,
    });
  }

  private spawnM16Bullet(
    f: FighterRuntime,
    move: MoveData,
    shotNumber: number,
    totalShots: number,
  ): void {
    const isFinisher = shotNumber >= totalShots;
    const muzzleX = f.x + f.facing * 116;
    const jitterY = Math.sin(shotNumber * 2.1) * 5;
    const muzzleY = FLOOR_Y + f.y - 146 + jitterY;

    f.muzzleFlashFrames = 2;
    this.shakeFrames = Math.max(this.shakeFrames, isFinisher ? 8 : 2);
    this.shakeIntensity = isFinisher ? 7 : 3;
    this.audio.m16Shot(shotNumber);
    this.sfxQueue.push("m16_shot");

    // Eject golden brass shell casing upward & back from M16 receiver!
    this.particles.push({
      x: f.x + f.facing * 32,
      y: FLOOR_Y + f.y - 144,
      vx: -f.facing * (2.6 + Math.random() * 2.2),
      vy: -5.8 - Math.random() * 2.4,
      size: 6,
      color: "#facc15",
      alpha: 1,
      life: 0,
      maxLife: 38,
      kind: "brass",
      angle: Math.random() * Math.PI,
    });

    this.projectiles.push({
      id: this.nextProjectileId++,
      ownerSlot: f.slot,
      spritePrefix: "bullet",
      x: muzzleX,
      y: muzzleY,
      vx: f.facing * 26.0,
      radius: isFinisher ? 18 : 13,
      damage: isFinisher ? 22 : move.damage,
      chipDamage: isFinisher ? 5 : move.chipDamage,
      hitstun: isFinisher ? 34 : move.hitstun,
      blockstun: isFinisher ? 18 : move.blockstun,
      hitstop: isFinisher ? 8 : move.hitstop,
      pushback: isFinisher ? 22 : move.pushback,
      color: "#fde047",
      age: 0,
      active: true,
      knockdown: isFinisher,
      isFinisher,
    });
  }

  public sayQuote(f: FighterRuntime, category: QuoteCategory, force = false): void {
    const bank = FIGHTER_QUOTES[f.config.id];
    if (!bank) return;
    const list = bank[category];
    if (!list || list.length === 0) return;
    if (!force && this.quoteCooldown[f.slot] > 0) return;

    const text = list[Math.floor(Math.random() * list.length)];
    // Remove previous bubble from the same fighter so text never stacks
    this.speechBubbles = this.speechBubbles.filter((b) => b.ownerSlot !== f.slot);
    this.speechBubbles.push({
      id: this.nextBubbleId++,
      ownerSlot: f.slot,
      text,
      age: 0,
      duration: category === "special" || category === "victory" ? 130 : 95,
      accentColor: f.config.accentColor,
    });
    this.quoteCooldown[f.slot] = category === "special" ? 150 : 120;
    this.audio.speak(text, f.config.id);
  }

  private applyPhysics(f: FighterRuntime): void {
    f.x += f.vx;
    f.y += f.vy;

    if (f.y < 0) {
      f.vy += f.config.gravity;
    }
    if (f.y >= 0) {
      f.y = 0;
      f.vy = 0;
    }

    if (f.x < STAGE_LEFT) f.x = STAGE_LEFT;
    if (f.x > STAGE_RIGHT) f.x = STAGE_RIGHT;
  }

  private resolvePushboxes(): void {
    const [a, b] = this.fighters;
    // Allow jumping over each other cleanly
    if (Math.abs(a.y - b.y) > 95) return;

    const minDist = 66;
    const dx = b.x - a.x;
    const absDx = Math.abs(dx);
    if (absDx < minDist) {
      const push = (minDist - absDx) / 2;
      const dir = dx >= 0 ? 1 : -1;
      a.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, a.x - dir * push));
      b.x = Math.max(STAGE_LEFT, Math.min(STAGE_RIGHT, b.x + dir * push));
    }
  }

  /**
   * Classic Arcade High / Low / Overhead Guard Check:
   * - 'low' (crouch kicks) MUST be blocked crouching (↙)
   * - 'overhead' (jump attacks) MUST be blocked standing (←)
   * - 'mid' (standing attacks, crouch punches, projectiles) can be blocked standing or crouching
   */
  private evaluateBlock(
    def: FighterRuntime,
    defSnap: ReturnType<InputManager["getSnapshot"]>,
    hitHeight: MoveData["hitHeight"],
  ): { blocked: boolean; crouchBlock: boolean } {
    if (def.y < 0) return { blocked: false, crouchBlock: false };
    if (isAttackAction(def.action))
      return { blocked: false, crouchBlock: false };
    if (
      def.action === "hitstun" ||
      def.action === "knockdown" ||
      def.action === "ko"
    ) {
      return { blocked: false, crouchBlock: false };
    }
    const holdingBack =
      def.facing === 1
        ? defSnap.left && !defSnap.right
        : defSnap.right && !defSnap.left;
    if (!holdingBack) return { blocked: false, crouchBlock: false };

    const crouching =
      defSnap.down || def.action === "crouch" || def.action === "crouch_guard";
    if (hitHeight === "low" && !crouching) {
      return { blocked: false, crouchBlock: false };
    }
    if (hitHeight === "overhead" && crouching) {
      return { blocked: false, crouchBlock: false };
    }
    return { blocked: true, crouchBlock: crouching };
  }

  private checkMeleeHit(
    att: FighterRuntime,
    def: FighterRuntime,
    defSnap: ReturnType<InputManager["getSnapshot"]>,
  ): void {
    if (att.moveHasHit) return;
    if (def.action === "knockdown" || def.action === "ko") return;
    const hitbox = this.getActiveHitbox(att);
    if (!hitbox) return;
    const hurtbox = this.getHurtbox(def);
    if (!rectsOverlap(hitbox, hurtbox)) return;

    att.moveHasHit = true;
    let move = att.config.moves[att.action as MoveType];
    if (move.isOgreRush) {
      const step = att.ogreComboStep ?? 0;
      if (step === 0) {
        att.moveHasHit = false;
        return;
      }
      if (step >= 7) {
        // Brutal final high-kick finisher with knockdown + crimson lightning burst!
        move = {
          ...move,
          damage: 74,
          chipDamage: 18,
          hitstun: 38,
          blockstun: 20,
          hitstop: 14,
          pushback: 28,
          knockdown: true,
        };
        this.spawnLightning(def.x, FLOOR_Y + def.y - 110, "#ef4444", 7);
      } else if (step === 3 || step === 5) {
        // Flying knee strikes hit slightly heavier!
        move = {
          ...move,
          damage: 30,
          hitstun: 30,
          hitstop: 6,
        };
      }
    } else if (move.isComboRush && att.actionFrame >= move.startup + 22) {
      // Orlando's Super Finisher Kick (final hit of Fúria da Lâmina deals brutal 82 dmg + knockdown!)
      move = {
        ...move,
        damage: 82,
        chipDamage: 18,
        hitstun: 36,
        blockstun: 20,
        hitstop: 12,
        pushback: 26,
        knockdown: true,
      };
    } else if (
      att.config.id === "jotaro" &&
      att.standOn &&
      !move.isStarFinger &&
      !move.isTimeStopRush
    ) {
      // Altered Stand-ON normal attacks hit harder with crisp indigo/gold bursts!
      move = {
        ...move,
        damage: Math.round(move.damage * 1.22),
        hitstun: move.hitstun + 3,
        pushback: move.pushback + 3,
      };
    } else if (
      att.config.id === "madara" &&
      (att.susanooFrames ?? 0) > 0 &&
      !move.isMeteor &&
      !move.isSusanooMode
    ) {
      // Perfect Blue Susanoo attacks hit MUCH harder with giant chakra blade slashes!
      move = {
        ...move,
        damage: Math.round(move.damage * 1.38),
        chipDamage: move.chipDamage + 8,
        hitstun: move.hitstun + 6,
        pushback: move.pushback + 6,
      };
      this.audio.susanooSlash();
      this.sfxQueue.push("susanoo_slash");
      this.spawnHitSparks(def.x, FLOOR_Y + def.y - 122, "#38bdf8", 16);
    }
    const guard = this.evaluateBlock(def, defSnap, move.hitHeight);
    const impactX =
      (Math.max(hitbox.x, hurtbox.x) +
        Math.min(hitbox.x + hitbox.w, hurtbox.x + hurtbox.w)) /
      2;
    const impactY =
      (Math.max(hitbox.y, hurtbox.y) +
        Math.min(hitbox.y + hitbox.h, hurtbox.y + hurtbox.h)) /
      2;

    this.applyHit(
      att,
      def,
      move,
      guard.blocked,
      guard.crouchBlock,
      impactX,
      impactY,
    );
  }

  private updateProjectiles(): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      p.x += p.vx;
      p.age++;

      if (p.age % 2 === 0 && p.spritePrefix !== "bullet") {
        const isImposto = p.spritePrefix === "imposto";
        const isCrimson = p.spritePrefix === "crimson";
        const isCloroquina = p.spritePrefix === "cloroquina";
        const isAirwave = p.spritePrefix === "airwave";
        const isPurple = p.spritePrefix === "purple";
        const isFireArrow = p.spritePrefix === "firearrow";
        const isRyuk = p.spritePrefix === "ryuk";
        const isMeteor = p.spritePrefix === "meteor";
        this.particles.push({
          x: p.x - Math.sign(p.vx) * (isImposto ? 64 : isMeteor ? 62 : isRyuk ? 56 : isFireArrow ? 58 : isPurple ? 32 : isAirwave ? 28 : 16),
          y: p.y + (Math.random() - 0.5) * (isCloroquina ? 18 : isMeteor ? 74 : isRyuk ? 84 : isPurple ? 72 : isFireArrow ? 46 : isAirwave ? 56 : 32),
          vx: -Math.sign(p.vx) * (isPurple || isAirwave || isFireArrow || isRyuk || isMeteor ? 3 + Math.random() * 4 : 1 + Math.random() * 2.5),
          vy: (Math.random() - 0.5) * (isPurple || isFireArrow || isRyuk || isMeteor ? 4 : 2),
          size: isCloroquina ? 3 + Math.random() * 3 : isPurple || isFireArrow || isRyuk || isMeteor ? 5 + Math.random() * 5 : isAirwave ? 3 + Math.random() * 4 : 4 + Math.random() * 5,
          color: isMeteor
            ? Math.random() < 0.35
              ? "#fef08a"
              : Math.random() < 0.72
                ? "#f97316"
                : "#78716c"
            : isRyuk
            ? Math.random() < 0.6
              ? "#09090b"
              : "#dc2626"
            : isFireArrow
              ? Math.random() < 0.35
                ? "#fef08a"
                : Math.random() < 0.72
                  ? "#f97316"
                  : "#dc2626"
              : isPurple
                ? Math.random() < 0.45
                  ? "#d946ef"
                  : Math.random() < 0.65
                    ? "#7e22ce"
                    : "#1e1b4b"
                : isAirwave
                  ? Math.random() < 0.65
                    ? "#f8fafc"
                    : "#ef4444"
                  : isCloroquina
                    ? Math.random() < 0.5
                      ? "#22d3ee"
                      : "#fef08a"
                    : isImposto
                      ? Math.random() < 0.5
                        ? "#facc15"
                        : "#ef4444"
                      : isCrimson
                        ? Math.random() < 0.5
                          ? "#f43f5e"
                          : "#581c87"
                        : Math.random() < 0.5
                          ? "#e0f2fe"
                          : "#38bdf8",
          alpha: 0.9,
          life: 0,
          maxLife: isPurple || isFireArrow || isRyuk || isMeteor ? 15 : isAirwave ? 9 : 12,
          kind: "spark",
        });
      }

      if (p.x < -80 || p.x > 1040) {
        p.active = false;
      }
    }

    // Projectile clash (Hollow Purple, Fire Arrow, Ryuk & Meteor overpower ordinary projectiles!)
    for (let i = 0; i < this.projectiles.length; i++) {
      for (let j = i + 1; j < this.projectiles.length; j++) {
        const a = this.projectiles[i];
        const b = this.projectiles[j];
        if (!a.active || !b.active || a.ownerSlot === b.ownerSlot) continue;
        if (a.spritePrefix === "bullet" && b.spritePrefix === "bullet") continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < a.radius + b.radius) {
          if (a.spritePrefix === "purple" && b.spritePrefix !== "purple") {
            b.active = false;
            this.spawnHitSparks(b.x, b.y, "#c084fc", 14);
          } else if (b.spritePrefix === "purple" && a.spritePrefix !== "purple") {
            a.active = false;
            this.spawnHitSparks(a.x, a.y, "#c084fc", 14);
          } else if (a.spritePrefix === "meteor" && b.spritePrefix !== "meteor") {
            b.active = false;
            this.spawnHitSparks(b.x, b.y, "#f97316", 16);
          } else if (b.spritePrefix === "meteor" && a.spritePrefix !== "meteor") {
            a.active = false;
            this.spawnHitSparks(a.x, a.y, "#f97316", 16);
          } else if (a.spritePrefix === "firearrow" && b.spritePrefix !== "firearrow") {
            b.active = false;
            this.spawnHitSparks(b.x, b.y, "#f97316", 14);
          } else if (b.spritePrefix === "firearrow" && a.spritePrefix !== "firearrow") {
            a.active = false;
            this.spawnHitSparks(a.x, a.y, "#f97316", 14);
          } else if (a.spritePrefix === "ryuk" && b.spritePrefix !== "ryuk") {
            b.active = false;
            this.spawnHitSparks(b.x, b.y, "#dc2626", 14);
          } else if (b.spritePrefix === "ryuk" && a.spritePrefix !== "ryuk") {
            a.active = false;
            this.spawnHitSparks(a.x, a.y, "#dc2626", 14);
          } else if (a.spritePrefix === "bullet") {
            b.active = false;
            this.spawnHitSparks(b.x, b.y, "#fde047", 10);
          } else if (b.spritePrefix === "bullet") {
            a.active = false;
            this.spawnHitSparks(a.x, a.y, "#fde047", 10);
          } else {
            a.active = false;
            b.active = false;
            this.spawnHitSparks((a.x + b.x) / 2, (a.y + b.y) / 2, "#38bdf8", 16);
          }
          this.audio.hit(true);
        }
      }
    }

    this.projectiles = this.projectiles.filter((p) => p.active);
  }

  private checkProjectileHits(
    p1Snap: ReturnType<InputManager["getSnapshot"]>,
    p2Snap: ReturnType<InputManager["getSnapshot"]>,
  ): void {
    for (const p of this.projectiles) {
      if (!p.active) continue;
      const att = this.fighters[p.ownerSlot];
      const def = this.fighters[p.ownerSlot === 0 ? 1 : 0];
      const defSnap = def.slot === 0 ? p1Snap : p2Snap;

      const projRect: Rect = {
        x: p.x - p.radius,
        y: p.y - p.radius,
        w: p.radius * 2,
        h: p.radius * 2,
      };
      const hurtbox = this.getHurtbox(def);

      if (
        rectsOverlap(projRect, hurtbox) &&
        def.action !== "knockdown" &&
        def.action !== "ko"
      ) {
        p.active = false;
        const move: MoveData =
          p.spritePrefix === "bullet"
            ? {
                ...att.config.moves.special,
                damage: p.damage,
                chipDamage: p.chipDamage,
                hitstun: p.hitstun,
                blockstun: p.blockstun,
                hitstop: p.hitstop,
                pushback: p.pushback,
                knockdown: p.knockdown,
              }
            : p.spritePrefix === "knife" ||
                p.spritePrefix === "cloroquina" ||
                p.spritePrefix === "airwave" ||
                p.spritePrefix === "purple" ||
                p.spritePrefix === "firearrow" ||
                p.spritePrefix === "ryuk" ||
                p.spritePrefix === "meteor"
              ? att.config.moves.heavy_punch
              : att.config.moves.special;
        const guard = this.evaluateBlock(def, defSnap, move.hitHeight);
        this.applyHit(
          att,
          def,
          move,
          guard.blocked,
          guard.crouchBlock,
          p.x,
          p.y,
        );
      }
    }
  }

  private applyHit(
    att: FighterRuntime,
    def: FighterRuntime,
    move: MoveData,
    blocked: boolean,
    crouchBlock: boolean,
    impactX: number,
    impactY: number,
  ): void {
    const heavy =
      move.id === "heavy_punch" ||
      move.id === "heavy_kick" ||
      move.id === "crouch_hp" ||
      move.id === "crouch_hk" ||
      move.id === "jump_hp" ||
      move.id === "jump_hk" ||
      move.id === "special";

    this.hitstopFrames = move.hitstop;
    this.shakeFrames = heavy ? 10 : 4;
    this.shakeIntensity = move.id === "special" ? 9 : heavy ? 5 : 2;

    if (blocked) {
      def.action = crouchBlock ? "crouch_guard" : "guard";
      def.actionFrame = 0;
      def.stunFrames = move.blockstun;
      def.vx = att.facing * (move.pushback * 0.7);
      if (move.chipDamage > 0) {
        def.hp = Math.max(1, def.hp - move.chipDamage);
      }
      att.meter = Math.min(100, att.meter + move.meterGainBlock);
      def.meter = Math.min(100, def.meter + 6);
      this.audio.block();
      this.sfxQueue.push("block");
      this.spawnBlockSparks(impactX, impactY);
    } else {
      // Combo scaling
      if (def.action === "hitstun") {
        att.comboCount++;
      } else {
        att.comboCount = 1;
      }
      att.comboTimer = 90;
      const scale = Math.max(0.55, 1 - (att.comboCount - 1) * 0.12);
      const dmg = Math.round(move.damage * scale);

      def.hp = Math.max(0, def.hp - dmg);
      def.flashFrames = 6;

      if (move.knockdown && def.hp > 0) {
        def.action = "knockdown";
        def.actionFrame = 0;
        def.stunFrames = 38;
        def.vx = att.facing * (move.pushback * 0.75);
        def.vy = -6.5;
      } else {
        def.action = "hitstun";
        def.actionFrame = 0;
        def.stunFrames = move.hitstun;
        def.vx = att.facing * move.pushback;
      }

      att.meter = Math.min(100, att.meter + move.meterGainHit);
      def.meter = Math.min(100, def.meter + Math.round(dmg * 0.1));

      this.audio.hit(heavy);
      this.sfxQueue.push(heavy ? "hit_heavy" : "hit_light");
      this.spawnHitSparks(
        impactX,
        impactY,
        move.id === "special"
          ? att.config.secondaryColor
          : heavy
            ? "#ff9500"
            : "#fde047",
        move.isBulletRush ? 8 : heavy ? 18 : 10,
      );

      if ((heavy || move.knockdown) && def.hp > 0) {
        this.sayQuote(def, "hit");
      }

      // KO check (skip KO in training mode)
      if (def.hp <= 0) {
        if (this.mode === "training") {
          def.hp = 1;
        } else {
          def.action = "ko";
          def.actionFrame = 0;
          def.vx = att.facing * 10;
          def.vy = -8;
          this.phase = "ko_slowmo";
          this.phaseTimer = 75;
          this.koSlowCounter = 0;
          this.bannerText = "K.O.!";
          this.bannerSubtext = "";
          this.shakeFrames = 20;
          this.shakeIntensity = 12;
          this.audio.ko();
          this.sfxQueue.push("ko");
        }
      }
    }
  }

  private finishRound(): void {
    this.phase = "round_over";
    this.phaseTimer = 110;
    const p1Alive = this.fighters[0].hp > 0;
    const p2Alive = this.fighters[1].hp > 0;

    if (p1Alive && !p2Alive) {
      this.fighters[0].roundsWon++;
      this.fighters[0].action = "victory";
      this.fighters[0].actionFrame = 0;
      this.sayQuote(this.fighters[0], "victory", true);
      this.bannerText = `${this.fighters[0].config.name} WINS!`;
      this.bannerSubtext =
        this.fighters[0].hp === this.fighters[0].config.maxHp ? "PERFECT!" : "";
    } else if (p2Alive && !p1Alive) {
      this.fighters[1].roundsWon++;
      this.fighters[1].action = "victory";
      this.fighters[1].actionFrame = 0;
      this.sayQuote(this.fighters[1], "victory", true);
      this.bannerText = `${this.fighters[1].config.name} WINS!`;
      this.bannerSubtext =
        this.fighters[1].hp === this.fighters[1].config.maxHp ? "PERFECT!" : "";
    } else {
      this.bannerText = "DOUBLE K.O.";
      this.bannerSubtext = "";
    }
  }

  private spawnHitSparks(
    x: number,
    y: number,
    color: string,
    count: number,
  ): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 10,
      color,
      alpha: 1,
      life: 0,
      maxLife: 12,
      kind: "ring",
    });
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 9;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 5,
        color: i % 3 === 0 ? "#ffffff" : color,
        alpha: 1,
        life: 0,
        maxLife: 10 + Math.floor(Math.random() * 10),
        kind: "spark",
      });
    }
  }

  private spawnBlockSparks(x: number, y: number): void {
    this.particles.push({
      x,
      y,
      vx: 0,
      vy: 0,
      size: 14,
      color: "#60a5fa",
      alpha: 0.95,
      life: 0,
      maxLife: 10,
      kind: "ring",
    });
    for (let i = 0; i < 8; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 2 + Math.random() * 5;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        size: 3 + Math.random() * 3,
        color: "#bae6fd",
        alpha: 1,
        life: 0,
        maxLife: 10,
        kind: "spark",
      });
    }
  }

  private spawnDust(x: number, y: number, count: number): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 32,
        y: y - 4,
        vx: (Math.random() - 0.5) * 3.5,
        vy: -0.8 - Math.random() * 2,
        size: 5 + Math.random() * 5,
        color: "rgba(235, 225, 210, 0.7)",
        alpha: 0.75,
        life: 0,
        maxLife: 16,
        kind: "dust",
      });
    }
  }

  private spawnLightning(
    x: number,
    y: number,
    color: string,
    count: number,
  ): void {
    for (let i = 0; i < count; i++) {
      this.particles.push({
        x: x + (Math.random() - 0.5) * 50,
        y: y + (Math.random() - 0.5) * 60,
        vx: (Math.random() - 0.5) * 4,
        vy: (Math.random() - 0.5) * 4,
        size: 16 + Math.random() * 14,
        color,
        alpha: 1,
        life: 0,
        maxLife: 8,
        kind: "lightning",
        angle: Math.random() * Math.PI * 2,
      });
    }
  }

  private updateParticles(): void {
    for (const p of this.particles) {
      p.life++;
      p.x += p.vx;
      p.y += p.vy;
      if (p.kind === "ring") {
        p.size += 5.5;
      } else if (p.kind === "brass") {
        p.vy += 0.48;
        p.angle = (p.angle ?? 0) + 0.42;
        if (p.y >= FLOOR_Y - 2) {
          p.y = FLOOR_Y - 2;
          p.vy *= -0.42;
          p.vx *= 0.72;
        }
      } else {
        p.vx *= 0.9;
        p.vy *= 0.9;
      }
      p.alpha = p.kind === "brass" ? Math.max(0, 1 - Math.max(0, p.life - 22) / 16) : Math.max(0, 1 - p.life / p.maxLife);
    }
    this.particles = this.particles.filter((p) => p.life < p.maxLife);
  }
}
