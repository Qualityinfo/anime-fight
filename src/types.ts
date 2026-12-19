export type FighterId = 'kenji' | 'kuro' | 'lula' | 'bolsonaro' | 'goku' | 'khazan' | 'vegeta' | 'orlando' | 'yujiro' | 'jotaro' | 'gojo' | 'sukuna' | 'light' | 'madara';
export type ArenaId = 'dojo' | 'rooftop';
export type GameMode = 'cpu' | 'versus' | 'training' | 'online';
export type ScreenState = 'title' | 'select' | 'lobby' | 'vs' | 'fight' | 'result';

export type AttackButton = 'LP' | 'HP' | 'LK' | 'HK';

export const REQUIRED_FIGHTER_POSES = [
  'idle_1',
  'idle_2',
  'walk_1',
  'walk_2',
  'walk_3',
  'walk_4',
  'walk_5',
  'walk_6',
  'jump',
  'crouch',
  'guard',
  'crouch_guard',
  'hit',
  'ko',
  'victory',
  'light_punch',
  'heavy_punch',
  'light_kick',
  'heavy_kick',
  'crouch_punch',
  'crouch_kick',
  'jump_punch',
  'jump_kick',
  'special_1',
  'special_2',
] as const;

export type FighterPose = (typeof REQUIRED_FIGHTER_POSES)[number];

export type StandingMoveType =
  | 'light_punch'
  | 'heavy_punch'
  | 'light_kick'
  | 'heavy_kick'
  | 'special';

export type CrouchMoveType =
  | 'crouch_lp'
  | 'crouch_hp'
  | 'crouch_lk'
  | 'crouch_hk';

export type JumpMoveType =
  | 'jump_lp'
  | 'jump_hp'
  | 'jump_lk'
  | 'jump_hk';

export type MoveType = StandingMoveType | CrouchMoveType | JumpMoveType;

export type HitHeight = 'mid' | 'low' | 'overhead';

export type FighterAction =
  | 'idle'
  | 'walk_fwd'
  | 'walk_back'
  | 'jump'
  | 'crouch'
  | 'guard'
  | 'crouch_guard'
  | 'hitstun'
  | 'knockdown'
  | 'ko'
  | 'victory'
  | 'black_flash'
  | 'blood_note'
  | 'juubi_summon'
  | MoveType;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MoveData {
  id: MoveType;
  label: string;
  spritePose: FighterPose;
  hitHeight: HitHeight;
  startup: number;
  active: number;
  recovery: number;
  damage: number;
  chipDamage: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  pushback: number;
  meterGainHit: number;
  meterGainBlock: number;
  meterCost: number;
  /** Offset relative to fighter (x, y = feet), facing right */
  hitbox: { ox: number; oy: number; w: number; h: number };
  cancelableInto: MoveType[];
  isProjectile?: boolean;
  isBeam?: boolean;
  isComboRush?: boolean;
  isBulletRush?: boolean;
  isOgreRush?: boolean;
  isTimeStopRush?: boolean;
  isStarFinger?: boolean;
  isHollowPurple?: boolean;
  isDomainExpansion?: boolean;
  isFireArrow?: boolean;
  isMalevolentShrine?: boolean;
  isRyukSummon?: boolean;
  isDeathNote?: boolean;
  isMeteor?: boolean;
  isSusanooMode?: boolean;
  totalShots?: number;
  dashSpeed?: number;
  knockdown?: boolean;
  isCrouch?: boolean;
  isAir?: boolean;
}

export interface FighterConfig {
  id: FighterId;
  name: string;
  title: string;
  specialName: string;
  accentColor: string;
  secondaryColor: string;
  maxHp: number;
  walkSpeed: number;
  backWalkSpeed: number;
  jumpVelocity: number;
  gravity: number;
  scale: number;
  /** Strict contract: EVERY fighter must implement all 13 moves */
  moves: Record<MoveType, MoveData>;
}

export interface SpriteEntry {
  src: string;
  w: number;
  h: number;
  anchorX: number;
  footY: number;
}

export type SpriteManifest = Record<FighterId, Record<string, SpriteEntry>> & {
  vfx?: Record<string, SpriteEntry>;
};

export interface InputSnapshot {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  lp: boolean;
  hp: boolean;
  lk: boolean;
  hk: boolean;
  /** Newly pressed this frame */
  lpPressed: boolean;
  hpPressed: boolean;
  lkPressed: boolean;
  hkPressed: boolean;
  upPressed: boolean;
  standPressed?: boolean;
  blackFlashPressed?: boolean;
}

export interface InputHistoryEntry {
  dir: number; // numpad notation 1..9 (5 = neutral)
  buttons: AttackButton[];
  specialTriggered?: boolean;
  age: number;
}

export interface Afterimage {
  x: number;
  y: number;
  facing: 1 | -1;
  pose: string;
  alpha: number;
  tint: string;
}

export interface FighterRuntime {
  slot: 0 | 1;
  config: FighterConfig;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  displayHp: number;
  meter: number; // 0..100
  roundsWon: number;
  action: FighterAction;
  actionFrame: number;
  stunFrames: number;
  moveHasHit: boolean;
  moveHasSpawnedProjectile: boolean;
  airAttackUsed: boolean;
  walkDistance: number;
  comboCount: number;
  comboTimer: number;
  flashFrames: number;
  afterimages: Afterimage[];
  m16ShotsFired?: number;
  muzzleFlashFrames?: number;
  ogreComboStep?: number;
  redAuraFrames?: number;
  standOn?: boolean;
  standAttackPose?: string;
  standAttackX?: number;
  standAttackTimer?: number;
  oraCount?: number;
  blackFlashPhase?: 'dash' | 'hit' | 'whiff';
  blackFlashHit?: boolean;
  bloodNotePhase?: 'dash' | 'write' | 'whiff';
  sharinganOn?: boolean;
  susanooFrames?: number;
}

export interface Projectile {
  id: number;
  ownerSlot: 0 | 1;
  spritePrefix: 'hadou' | 'imposto' | 'crimson' | 'knife' | 'cloroquina' | 'bullet' | 'airwave' | 'purple' | 'firearrow' | 'ryuk' | 'meteor';
  x: number;
  y: number;
  vx: number;
  radius: number;
  damage: number;
  chipDamage: number;
  hitstun: number;
  blockstun: number;
  hitstop: number;
  pushback: number;
  color: string;
  age: number;
  active: boolean;
  knockdown?: boolean;
  isFinisher?: boolean;
}

export interface BeamEffect {
  ownerSlot: 0 | 1;
  beamPrefix: 'kame' | 'bigbang' | 'starfinger';
  x: number;
  y: number;
  facing: 1 | -1;
  length: number;
  maxLength: number;
  height: number;
  age: number;
  duration: number;
  hitCooldown: number;
  hitsRemaining: number;
  damagePerHit: number;
  chipPerHit: number;
  active: boolean;
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  kind: 'spark' | 'ring' | 'dust' | 'lightning' | 'slash' | 'brass';
  angle?: number;
}

export interface SpeechBubble {
  id: number;
  ownerSlot: 0 | 1;
  text: string;
  age: number;
  duration: number;
  accentColor: string;
}
