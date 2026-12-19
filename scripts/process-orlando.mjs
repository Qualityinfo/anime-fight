import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const ARTIFACT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\brain\\8e90dcb5-8bfd-4901-978c-2c171c7f5dcc';
const UPLOADED_IDLE = path.join(
  ARTIFACT_DIR,
  '.user_uploaded',
  'media_1797624155187_d812af29.png'
);
const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const ORLANDO_DIR = path.join(SPRITES_DIR, 'orlando');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

fs.mkdirSync(ORLANDO_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

function isMagentaBg(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  if (r > 165 && b > 165 && g < 135 && rg > 50 && bg > 50) return true;
  if (r > 120 && b > 120 && g < 90 && rg > 48 && bg > 48 && Math.abs(r - b) < 60) return true;
  return false;
}

function isMagentaFringe(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  return rg > 22 && bg > 22 && Math.abs(r - b) < 70 && r > 70 && b > 70;
}

function processCell(rawData, imgW, cellX, cellY, cellW, cellH, targetScale, torsoAnchor = false) {
  const rgba = new Uint8Array(cellW * cellH * 4);
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const sIdx = ((cellY + y) * imgW + (cellX + x)) * 4;
      const dIdx = (y * cellW + x) * 4;
      const r = rawData[sIdx];
      const g = rawData[sIdx + 1];
      const b = rawData[sIdx + 2];
      if (isMagentaBg(r, g, b)) {
        rgba[dIdx + 3] = 0;
      } else {
        rgba[dIdx] = r;
        rgba[dIdx + 1] = g;
        rgba[dIdx + 2] = b;
        rgba[dIdx + 3] = 255;
      }
    }
  }

  for (let iter = 0; iter < 2; iter++) {
    const toClear = [];
    for (let y = 1; y < cellH - 1; y++) {
      for (let x = 1; x < cellW - 1; x++) {
        const idx = (y * cellW + x) * 4;
        if (rgba[idx + 3] === 0) continue;
        const adjTransparent =
          rgba[((y - 1) * cellW + x) * 4 + 3] === 0 ||
          rgba[((y + 1) * cellW + x) * 4 + 3] === 0 ||
          rgba[(y * cellW + (x - 1)) * 4 + 3] === 0 ||
          rgba[(y * cellW + (x + 1)) * 4 + 3] === 0;
        if (adjTransparent) {
          const r = rgba[idx];
          const g = rgba[idx + 1];
          const b = rgba[idx + 2];
          if (isMagentaFringe(r, g, b)) {
            if (r + b - 2 * g > 75) {
              toClear.push(idx);
            } else {
              const target = Math.min(r, b, g + 12);
              rgba[idx] = Math.min(r, target);
              rgba[idx + 2] = Math.min(b, target);
            }
          }
        }
      }
    }
    for (const idx of toClear) rgba[idx + 3] = 0;
  }

  let minX = cellW, minY = cellH, maxX = -1, maxY = -1;
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const idx = (y * cellW + x) * 4;
      if (rgba[idx + 3] > 0) {
        let neighbors = 0;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && nx < cellW && ny >= 0 && ny < cellH) {
              if (rgba[(ny * cellW + nx) * 4 + 3] > 0) neighbors++;
            }
          }
        }
        if (neighbors <= 2) {
          rgba[idx + 3] = 0;
        } else {
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
        }
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const pad = 2;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(cellW - 1, maxX + pad);
  maxY = Math.min(cellH - 1, maxY + pad);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const outW = Math.max(1, Math.round(cropW * targetScale));
  const outH = Math.max(1, Math.round(cropH * targetScale));
  const png = new PNG({ width: outW, height: outH });

  let sumX = 0, count = 0;
  const topY = Math.floor(outH * (torsoAnchor ? 0.14 : 0.25));
  const botY = Math.floor(outH * (torsoAnchor ? 0.50 : 0.85));

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(cropH - 1, Math.floor(y / targetScale));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(cropW - 1, Math.floor(x / targetScale));
      const sIdx = ((minY + sy) * cellW + (minX + sx)) * 4;
      const dIdx = (y * outW + x) * 4;
      png.data[dIdx] = rgba[sIdx];
      png.data[dIdx + 1] = rgba[sIdx + 1];
      png.data[dIdx + 2] = rgba[sIdx + 2];
      png.data[dIdx + 3] = rgba[sIdx + 3];
      if (rgba[sIdx + 3] > 0 && y >= topY && y <= botY) {
        sumX += x;
        count++;
      }
    }
  }

  const anchorX = count > 0 ? Math.round(sumX / count) : Math.round(outW / 2);
  return { png, w: outW, h: outH, anchorX, footY: outH - 1 };
}

const orlandoManifest = {};

// 1. Slice all 4 Nano Banana 3 sheets (24 poses!)
const sheets = [
  {
    file: 'walk_cycle_sheet_v3_1797624462356.jpg',
    poses: ['walk_1', 'walk_2', 'walk_3', 'walk_4', 'walk_5', 'walk_6'],
    torsoAnchor: true,
  },
  {
    file: 'fighter_crouch_jump_sheet_v3_1797624356071.jpg',
    poses: ['crouch', 'crouch_punch', 'crouch_kick', 'jump', 'jump_punch', 'jump_kick'],
    torsoAnchor: false,
  },
  {
    file: 'fighter_sprite_sheet_6poses_v2_1797624326690.jpg',
    poses: ['guard', 'crouch_guard', 'hit', 'light_punch', 'heavy_punch', 'light_kick'],
    torsoAnchor: false,
  },
  {
    file: 'fighter_sprite_sheet_actions_1797624289428.jpg',
    poses: ['idle_2', 'heavy_kick', 'special_1', 'special_2', 'ko', 'victory'],
    torsoAnchor: false,
  },
];

for (const s of sheets) {
  const decoded = jpeg.decode(fs.readFileSync(path.join(ARTIFACT_DIR, s.file)), { useTArray: true });
  const cols = 3;
  const rows = 2;
  const cellW = Math.floor(decoded.width / cols);
  const cellH = Math.floor(decoded.height / rows);
  const targetScale = 0.5 * (416 / cellH);

  console.log(`Processing orlando/${s.file} (${decoded.width}x${decoded.height})`);

  for (let i = 0; i < s.poses.length; i++) {
    const pose = s.poses[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const res = processCell(decoded.data, decoded.width, col * cellW, row * cellH, cellW, cellH, targetScale, s.torsoAnchor);
    if (!res) continue;
    const outPath = path.join(ORLANDO_DIR, `${pose}.png`);
    fs.writeFileSync(outPath, PNG.sync.write(res.png));
    orlandoManifest[pose] = {
      src: `./assets/sprites/orlando/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved orlando/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 2. Import user's original crisp uploaded Orlando PNG as idle_1 (scaled to match idle_2 height!)
const idleSrc = PNG.sync.read(fs.readFileSync(UPLOADED_IDLE));
const idleTargetH = orlandoManifest.idle_2?.h ?? 182;
const idleRes = processCell(
  idleSrc.data,
  idleSrc.width,
  0,
  0,
  idleSrc.width,
  idleSrc.height,
  idleTargetH / (idleSrc.height * 0.92),
  true
);
if (idleRes) {
  fs.writeFileSync(path.join(ORLANDO_DIR, 'idle_1.png'), PNG.sync.write(idleRes.png));
  orlandoManifest.idle_1 = {
    src: './assets/sprites/orlando/idle_1.png',
    w: idleRes.w,
    h: idleRes.h,
    anchorX: idleRes.anchorX,
    footY: idleRes.footY,
  };
  console.log(`  Saved orlando/idle_1.png (${idleRes.w}x${idleRes.h}, anchorX=${idleRes.anchorX})`);
}

// 3. Generate crisp 16-bit Throwing Knife VFX sprites (vfx/knife_1.png, knife_2.png)
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function makeKnifeFrame(frameIdx) {
  const W = 38;
  const H = 14;
  const sc = 2;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const cy = 7;

  // Motion speed streak behind knife
  const streakLen = frameIdx === 0 ? 11 : 14;
  for (let x = 1; x < streakLen; x++) {
    grid[cy][x] = [226, 232, 240, 175];
    if (x > 4) grid[cy - 1][x] = [148, 163, 184, 130];
  }

  // Dark tactical handle (x = 12..19)
  for (let x = 12; x <= 18; x++) {
    grid[cy - 1][x] = [30, 41, 59, 255];
    grid[cy][x] = x % 2 === 0 ? [51, 65, 85, 255] : [30, 41, 59, 255];
    grid[cy + 1][x] = [15, 23, 42, 255];
  }
  // Red pommel accent
  grid[cy][11] = [239, 68, 68, 255];
  // Crossguard (x = 19..20)
  for (let y = cy - 3; y <= cy + 3; y++) {
    grid[y][19] = [71, 85, 105, 255];
    grid[y][20] = [148, 163, 184, 255];
  }
  // Gleaming steel blade (x = 21..36, tapering to razor point!)
  for (let x = 21; x <= 35; x++) {
    const t = (x - 21) / 14;
    const half = Math.max(0, Math.round((1 - t) * 2.2));
    for (let dy = -half; dy <= half; dy++) {
      const shine = dy <= 0 ? (frameIdx === 0 ? [255, 255, 255, 255] : [226, 232, 240, 255]) : [148, 163, 184, 255];
      grid[cy + dy][x] = shine;
    }
  }
  grid[cy][36] = [255, 255, 255, 255];

  // Crisp 1px black outline around blade & handle
  const out = grid.map((r) => r.slice());
  for (let y = 1; y < H - 1; y++) {
    for (let x = 10; x < W - 1; x++) {
      if (grid[y][x]) continue;
      if (grid[y - 1][x] || grid[y + 1][x] || grid[y][x - 1] || grid[y][x + 1]) {
        out[y][x] = [15, 23, 42, 240];
      }
    }
  }

  const png = new PNG({ width: W * sc, height: H * sc });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const col = out[y][x];
      if (!col) continue;
      for (let sy = 0; sy < sc; sy++) {
        for (let sx = 0; sx < sc; sx++) {
          setPx(png, x * sc + sx, y * sc + sy, col[0], col[1], col[2], col[3]);
        }
      }
    }
  }
  return png;
}

manifest.vfx = manifest.vfx || {};
for (let i = 0; i < 2; i++) {
  const name = `knife_${i + 1}`;
  const png = makeKnifeFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: Math.round(png.width * 0.65),
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

manifest.orlando = orlandoManifest;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with all 25 Orlando sprites + Throwing Knife VFX!');
