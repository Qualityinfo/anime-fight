import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const LULA_DIR = path.join(SPRITES_DIR, 'lula');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');

fs.mkdirSync(LULA_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// 16-bit Arcade Palette for Lula (matching uploaded photo)
const PAL = {
  outline: [18, 20, 32, 255],
  suitDark: [10, 42, 92, 255],
  suitMid: [18, 68, 134, 255],
  suitLight: [36, 98, 174, 255],
  pantsDark: [8, 34, 76, 255],
  shirt: [244, 246, 250, 255],
  tie: [216, 48, 128, 255],
  tieDark: [158, 24, 92, 255],
  sashGreen: [34, 156, 68, 255],
  sashGreenDark: [20, 112, 48, 255],
  sashYellow: [250, 212, 24, 255],
  gold: [242, 186, 36, 255],
  goldDark: [176, 124, 18, 255],
  skin: [236, 174, 140, 255],
  skinShade: [204, 134, 102, 255],
  hair: [228, 232, 238, 255],
  hairShade: [182, 188, 198, 255],
  beard: [236, 238, 242, 255],
  beardShade: [192, 196, 204, 255],
  shoe: [28, 28, 36, 255],
  shoeHi: [72, 74, 88, 255],
  eye: [24, 24, 32, 255],
  teeth: [255, 255, 255, 255],
  auraGold: [255, 224, 72, 255],
  auraRed: [239, 68, 68, 255],
};

class PixelGrid {
  constructor(w, h) {
    this.w = w;
    this.h = h;
    this.data = Array.from({ length: h }, () => Array(w).fill(null));
  }

  px(x, y, col) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix >= 0 && iy >= 0 && ix < this.w && iy < this.h) {
      this.data[iy][ix] = col;
    }
  }

  rect(x, y, w, h, col) {
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        this.px(x + dx, y + dy, col);
      }
    }
  }

  circle(cx, cy, r, col) {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r2) {
          this.px(x, y, col);
        }
      }
    }
  }

  capsule(x1, y1, x2, y2, r, col, shadeCol = null) {
    const steps = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) * 1.5));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const x = x1 + (x2 - x1) * t;
      const y = y1 + (y2 - y1) * t;
      this.circle(x, y, r, col);
      if (shadeCol) {
        this.circle(x - 0.6, y + 0.7, Math.max(1, r - 1.2), shadeCol);
      }
    }
  }

  addOutline(outlineCol = PAL.outline) {
    const copy = this.data.map((row) => row.slice());
    for (let y = 1; y < this.h - 1; y++) {
      for (let x = 1; x < this.w - 1; x++) {
        if (this.data[y][x]) continue;
        if (
          this.data[y - 1][x] ||
          this.data[y + 1][x] ||
          this.data[y][x - 1] ||
          this.data[y][x + 1]
        ) {
          copy[y][x] = outlineCol;
        }
      }
    }
    this.data = copy;
  }

  toTrimmedPng(pixelScale = 3) {
    let minX = this.w,
      minY = this.h,
      maxX = -1,
      maxY = -1;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.data[y][x]) {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
    const pad = 1;
    minX = Math.max(0, minX - pad);
    minY = Math.max(0, minY - pad);
    maxX = Math.min(this.w - 1, maxX + pad);
    maxY = Math.min(this.h - 1, maxY + pad);

    const cw = maxX - minX + 1;
    const ch = maxY - minY + 1;
    const outW = cw * pixelScale;
    const outH = ch * pixelScale;
    const png = new PNG({ width: outW, height: outH });

    let sumX = 0;
    let count = 0;
    const bodyTop = Math.floor(ch * 0.25);
    const bodyBot = Math.floor(ch * 0.85);

    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const col = this.data[minY + y][minX + x];
        if (!col) continue;
        if (y >= bodyTop && y <= bodyBot) {
          sumX += x;
          count++;
        }
        for (let sy = 0; sy < pixelScale; sy++) {
          for (let sx = 0; sx < pixelScale; sx++) {
            const idx = ((y * pixelScale + sy) * outW + (x * pixelScale + sx)) * 4;
            png.data[idx] = col[0];
            png.data[idx + 1] = col[1];
            png.data[idx + 2] = col[2];
            png.data[idx + 3] = col[3];
          }
        }
      }
    }

    const anchorX = count > 0 ? Math.round((sumX / count) * pixelScale) : Math.round(outW / 2);
    return { png, w: outW, h: outH, anchorX, footY: outH - 1 };
  }
}

/**
 * Draws an articulated 16-bit pixel-art fighter (Lula in navy suit + green/yellow presidential sash)
 */
function drawLulaPose(poseCfg) {
  const g = new PixelGrid(76, 72);
  const cx = poseCfg.cx ?? 34;
  const hipY = poseCfg.hipY ?? 42;
  const leanX = poseCfg.leanX ?? 0;
  const torsoH = poseCfg.torsoH ?? 17;
  const shoulderY = hipY - torsoH;
  const shoulderX = cx + leanX;

  // Back leg
  const blKnee = poseCfg.blKnee ?? [cx - 6, hipY + 10];
  const blFoot = poseCfg.blFoot ?? [cx - 9, 63];
  g.capsule(cx - 3, hipY, blKnee[0], blKnee[1], 3.4, PAL.pantsDark);
  g.capsule(blKnee[0], blKnee[1], blFoot[0], blFoot[1], 3.1, PAL.pantsDark);
  // Back shoe
  g.capsule(blFoot[0] - 1, blFoot[1] + 1, blFoot[0] + 4, blFoot[1] + 1, 2.2, PAL.shoe);
  g.px(blFoot[0] + 2, blFoot[1], PAL.shoeHi);

  // Back arm
  const baElbow = poseCfg.baElbow ?? [shoulderX + 6, shoulderY + 7];
  const baHand = poseCfg.baHand ?? [shoulderX + 12, shoulderY + 3];
  g.capsule(shoulderX + 3, shoulderY + 2, baElbow[0], baElbow[1], 2.9, PAL.suitDark);
  g.capsule(baElbow[0], baElbow[1], baHand[0], baHand[1], 2.7, PAL.suitDark);
  g.circle(baHand[0], baHand[1], 2.5, PAL.skinShade);

  // Front leg
  const flKnee = poseCfg.flKnee ?? [cx + 6, hipY + 10];
  const flFoot = poseCfg.flFoot ?? [cx + 9, 63];
  g.capsule(cx + 3, hipY, flKnee[0], flKnee[1], 3.6, PAL.suitMid, PAL.suitDark);
  g.capsule(flKnee[0], flKnee[1], flFoot[0], flFoot[1], 3.2, PAL.suitMid, PAL.suitDark);
  // Front shoe
  g.capsule(flFoot[0] - 1, flFoot[1] + 1, flFoot[0] + 5, flFoot[1] + 1, 2.3, PAL.shoe);
  g.px(flFoot[0] + 3, flFoot[1], PAL.shoeHi);

  // Suit jacket torso
  for (let y = shoulderY; y <= hipY + 3; y++) {
    const t = (y - shoulderY) / (torsoH + 3);
    const tx = shoulderX + (cx - shoulderX) * t;
    const halfW = 7.5 + Math.sin(t * Math.PI) * 1.5;
    for (let x = Math.round(tx - halfW); x <= Math.round(tx + halfW); x++) {
      const col = x < tx - 2 ? PAL.suitDark : x > tx + 3 ? PAL.suitLight : PAL.suitMid;
      g.px(x, y, col);
    }
  }

  // White dress shirt V-neck & pink tie
  for (let i = 0; i < 7; i++) {
    const w = Math.max(1, 3 - Math.floor(i / 2));
    for (let dx = -w; dx <= w; dx++) {
      g.px(shoulderX + 2 + dx, shoulderY + i, PAL.shirt);
    }
    g.px(shoulderX + 2, shoulderY + 1 + i, i % 2 === 0 ? PAL.tie : PAL.tieDark);
  }

  // Green & Yellow Presidential Sash (Faixa Presidencial!) diagonal across chest
  for (let i = 0; i <= 17; i++) {
    const t = i / 17;
    const sx = shoulderX - 5 + t * 12;
    const sy = shoulderY + 1 + t * 17;
    g.px(sx - 1, sy, PAL.sashGreenDark);
    g.px(sx, sy, PAL.sashGreen);
    g.px(sx + 1, sy, PAL.sashYellow);
    g.px(sx + 2, sy, PAL.sashGreen);
  }
  // Golden rosette & medallion at waist
  g.circle(cx + 5, hipY - 1, 3.0, PAL.sashGreen);
  g.circle(cx + 5, hipY - 1, 2.0, PAL.sashYellow);
  g.circle(cx + 5, hipY - 1, 1.0, PAL.gold);
  g.px(cx + 5, hipY + 3, PAL.gold);
  g.px(cx + 5, hipY + 4, PAL.goldDark);
  // Chest coat-of-arms emblem on sash
  g.circle(shoulderX - 1, shoulderY + 6, 1.6, PAL.gold);

  // Head (warm skin face with trimmed white hair on top/sides and neat white beard on jaw/chin)
  const headX = shoulderX + (poseCfg.headOffX ?? 1);
  const headY = shoulderY - 6 + (poseCfg.headOffY ?? 0);
  // Base warm skin face
  g.circle(headX, headY, 5.6, PAL.skin);
  g.circle(headX - 1.5, headY + 0.5, 4.4, PAL.skinShade);
  g.circle(headX + 1.0, headY - 0.5, 4.4, PAL.skin);
  // Short white hair only on crown & back of head (leaving forehead & cheeks clearly visible!)
  g.circle(headX - 1.2, headY - 4.4, 3.6, PAL.hair);
  g.rect(headX - 5, headY - 5, 4, 4, PAL.hair);
  g.rect(headX - 5, headY - 2, 2, 3, PAL.hairShade);
  // Ear
  g.px(headX - 3, headY, PAL.skinShade);
  // Neat trimmed white beard along lower jaw & mustache (keeping cheeks & nose warm skin)
  g.rect(headX - 2, headY + 3, 6, 3, PAL.beard);
  g.rect(headX - 1, headY + 5, 5, 1, PAL.beardShade);
  g.rect(headX + 1, headY + 1, 4, 1, PAL.beard); // mustache
  // Friendly smile / battle shout
  if (poseCfg.shout) {
    g.rect(headX + 2, headY + 2, 3, 2, PAL.outline);
    g.px(headX + 3, headY + 2, PAL.teeth);
  } else {
    g.rect(headX + 2, headY + 2, 3, 1, PAL.teeth);
  }
  // Eyes & white eyebrows
  g.px(headX + 1, headY - 1, PAL.eye);
  g.px(headX + 4, headY - 1, PAL.eye);
  g.rect(headX + 1, headY - 2, 4, 1, PAL.hair);

  // Front arm
  const faElbow = poseCfg.faElbow ?? [shoulderX - 4, shoulderY + 9];
  const faHand = poseCfg.faHand ?? [shoulderX + 6, shoulderY + 7];
  g.capsule(shoulderX - 4, shoulderY + 2, faElbow[0], faElbow[1], 3.1, PAL.suitMid, PAL.suitDark);
  g.capsule(faElbow[0], faElbow[1], faHand[0], faHand[1], 2.9, PAL.suitLight, PAL.suitMid);
  // White shirt cuff
  g.circle(faHand[0] - 1, faHand[1], 2.1, PAL.shirt);
  // Fist/hand
  g.circle(faHand[0] + 1, faHand[1], 2.6, PAL.skin);

  // Optional charging energy orb for special_1
  if (poseCfg.chargeOrb) {
    g.circle(faHand[0] + 3, faHand[1], 4.5, PAL.auraRed);
    g.circle(faHand[0] + 3, faHand[1], 2.8, PAL.auraGold);
    g.circle(faHand[0] + 3, faHand[1], 1.2, PAL.teeth);
  }

  g.addOutline(PAL.outline);
  return g;
}

function drawKoPose() {
  const g = new PixelGrid(76, 40);
  // Lying flat on back (head left, feet right)
  g.capsule(16, 26, 42, 26, 5.5, PAL.suitMid, PAL.suitDark);
  // Sash across torso
  g.capsule(22, 22, 34, 30, 1.8, PAL.sashYellow);
  g.capsule(23, 21, 35, 29, 1.2, PAL.sashGreen);
  // Legs & shoes
  g.capsule(42, 26, 62, 27, 3.6, PAL.pantsDark);
  g.circle(65, 25, 2.8, PAL.shoe);
  // Head on left
  g.circle(11, 25, 5.4, PAL.skin);
  g.circle(8, 24, 4.2, PAL.hair);
  g.circle(13, 27, 3.6, PAL.beard);
  g.px(12, 23, PAL.eye);
  // Arm slumped
  g.capsule(24, 28, 36, 32, 2.7, PAL.suitLight);
  g.circle(38, 32, 2.3, PAL.skin);
  g.addOutline(PAL.outline);
  return g;
}

const POSES = {
  idle_1: () => drawLulaPose({}),
  idle_2: () =>
    drawLulaPose({
      hipY: 43,
      faHand: [40, 34],
      baHand: [46, 30],
    }),
  walk_1: () =>
    drawLulaPose({
      leanX: 2,
      flKnee: [42, 51],
      flFoot: [47, 63],
      blKnee: [28, 52],
      blFoot: [22, 62],
      faHand: [42, 33],
    }),
  walk_2: () =>
    drawLulaPose({
      leanX: 2,
      flKnee: [32, 52],
      flFoot: [29, 63],
      blKnee: [40, 52],
      blFoot: [42, 62],
      faHand: [38, 35],
    }),
  jump: () =>
    drawLulaPose({
      hipY: 36,
      leanX: 2,
      flKnee: [42, 43],
      flFoot: [38, 51],
      blKnee: [26, 44],
      blFoot: [24, 52],
      faHand: [42, 24],
      baHand: [46, 20],
    }),
  crouch: () =>
    drawLulaPose({
      hipY: 50,
      torsoH: 15,
      leanX: 3,
      flKnee: [44, 56],
      flFoot: [44, 63],
      blKnee: [26, 58],
      blFoot: [23, 63],
      faHand: [44, 42],
      baHand: [47, 39],
    }),
  guard: () =>
    drawLulaPose({
      leanX: -2,
      faElbow: [36, 35],
      faHand: [41, 25],
      baElbow: [40, 34],
      baHand: [44, 24],
    }),
  hit: () =>
    drawLulaPose({
      leanX: -6,
      headOffX: -3,
      shout: true,
      faElbow: [22, 34],
      faHand: [18, 39],
      baElbow: [38, 30],
      baHand: [44, 26],
    }),
  ko: () => drawKoPose(),
  light_punch: () =>
    drawLulaPose({
      leanX: 4,
      faElbow: [44, 30],
      faHand: [57, 29],
      baElbow: [36, 34],
      baHand: [40, 31],
    }),
  heavy_punch: () =>
    drawLulaPose({
      leanX: 7,
      shout: true,
      flKnee: [44, 51],
      flFoot: [48, 63],
      blKnee: [24, 52],
      blFoot: [18, 63],
      faElbow: [49, 29],
      faHand: [65, 28],
      baElbow: [30, 34],
      baHand: [26, 36],
    }),
  light_kick: () =>
    drawLulaPose({
      leanX: -2,
      blKnee: [31, 52],
      blFoot: [30, 63],
      flKnee: [46, 44],
      flFoot: [59, 43],
      faHand: [38, 32],
    }),
  heavy_kick: () =>
    drawLulaPose({
      leanX: -5,
      shout: true,
      blKnee: [30, 52],
      blFoot: [29, 63],
      flKnee: [46, 36],
      flFoot: [63, 27],
      faElbow: [24, 33],
      faHand: [20, 29],
    }),
  special_1: () =>
    drawLulaPose({
      hipY: 45,
      leanX: -4,
      shout: true,
      faElbow: [24, 38],
      faHand: [29, 36],
      baElbow: [32, 39],
      baHand: [33, 36],
      chargeOrb: true,
    }),
  special_2: () =>
    drawLulaPose({
      hipY: 44,
      leanX: 7,
      shout: true,
      flKnee: [45, 52],
      flFoot: [49, 63],
      blKnee: [23, 53],
      blFoot: [17, 63],
      faElbow: [49, 31],
      faHand: [61, 30],
      baElbow: [47, 35],
      baHand: [59, 34],
    }),
  victory: () =>
    drawLulaPose({
      leanX: 0,
      faElbow: [40, 22],
      faHand: [44, 11],
      baElbow: [26, 35],
      baHand: [25, 42],
    }),
};

// 5x7 crisp arcade pixel font for "IMPOSTO"
const FONT_5X7 = {
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
};

function createImpostoFrame(frameIdx) {
  const word = 'IMPOSTO';
  const charW = 5;
  const gap = 1;
  const textW = word.length * (charW + gap) - gap; // 41px
  const padX = 12;
  const padY = 8;
  const W = textW + padX * 2; // 65
  const H = 7 + padY * 2; // 23
  const g = new PixelGrid(W, H);

  // Fiery energy speed-lines / aura behind the word
  const phase = frameIdx * 2;
  for (let y = 3; y < H - 3; y++) {
    const trailLen = 6 + ((y * 3 + phase) % 7);
    for (let x = 2; x < padX + 2; x++) {
      if (x > padX - trailLen) {
        g.px(x, y, (x + y + frameIdx) % 2 === 0 ? PAL.auraRed : PAL.auraGold);
      }
    }
  }

  // Glowing banner pill behind text
  for (let y = padY - 3; y <= padY + 9; y++) {
    for (let x = padX - 4; x <= W - padX + 3; x++) {
      const edge =
        y === padY - 3 || y === padY + 9 || x === padX - 4 || x === W - padX + 3;
      g.px(
        x,
        y,
        edge
          ? frameIdx % 2 === 0
            ? PAL.auraGold
            : PAL.auraRed
          : [130, 18, 24, 240]
      );
    }
  }

  // Draw crisp 16-bit "IMPOSTO" letters with gold/yellow gradient & shadow
  let cursorX = padX;
  for (const ch of word) {
    const glyph = FONT_5X7[ch];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === '1') {
          // Drop shadow
          g.px(cursorX + col + 1, padY + row + 1, PAL.outline);
          // Gradient fill (white highlight top -> bright yellow -> gold bottom)
          const c =
            row <= 1
              ? frameIdx === 1
                ? PAL.teeth
                : PAL.sashYellow
              : row <= 4
              ? PAL.sashYellow
              : PAL.gold;
          g.px(cursorX + col, padY + row, c);
        }
      }
    }
    cursorX += charW + gap;
  }

  g.addOutline(PAL.outline);
  return g.toTrimmedPng(3); // ~195x69 crisp arcade projectile!
}

// 1. Generate all 16 Lula poses
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.lula = {};

for (const [pose, builder] of Object.entries(POSES)) {
  const g = builder();
  const res = g.toTrimmedPng(3);
  const outPath = path.join(LULA_DIR, `${pose}.png`);
  fs.writeFileSync(outPath, PNG.sync.write(res.png));
  manifest.lula[pose] = {
    src: `./assets/sprites/lula/${pose}.png`,
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved lula/${pose}.png (${res.w}x${res.h})`);
}

// 2. Generate 3 animated frames of "IMPOSTO" projectile
manifest.vfx = manifest.vfx || {};
for (let i = 0; i < 3; i++) {
  const name = `imposto_${i + 1}`;
  const res = createImpostoFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(res.png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: res.w,
    h: res.h,
    anchorX: Math.round(res.w / 2),
    footY: Math.round(res.h / 2),
  };
  console.log(`Saved vfx/${name}.png (${res.w}x${res.h})`);
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with Lula + IMPOSTO projectile!');
