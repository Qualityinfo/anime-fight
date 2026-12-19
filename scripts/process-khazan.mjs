import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const RAW_KHAZAN = path.join(PROJECT_DIR, 'raw_assets', 'khazan');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const KHAZAN_DIR = path.join(SPRITES_DIR, 'khazan');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

fs.mkdirSync(KHAZAN_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// Careful magenta key: preserves Khazan's dark crimson arm & red-purple aura!
function isMagentaBg(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  if (r > 180 && b > 180 && g < 120 && rg > 75 && bg > 75 && Math.abs(r - b) < 55) return true;
  if (r > 150 && b > 150 && g < 70 && rg > 85 && bg > 85 && Math.abs(r - b) < 45) return true;
  return false;
}

function isMagentaFringe(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  return rg > 35 && bg > 35 && Math.abs(r - b) < 55 && r > 100 && b > 100 && g < 95;
}

function processCell(rawData, imgW, cellX, cellY, cellW, cellH, targetScale, torsoAnchor = false) {
  const rgba = new Uint8Array(cellW * cellH * 4);

  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const srcIdx = ((cellY + y) * imgW + (cellX + x)) * 4;
      const dstIdx = (y * cellW + x) * 4;
      const r = rawData[srcIdx];
      const g = rawData[srcIdx + 1];
      const b = rawData[srcIdx + 2];
      if (isMagentaBg(r, g, b)) {
        rgba[dstIdx + 3] = 0;
      } else {
        rgba[dstIdx] = r;
        rgba[dstIdx + 1] = g;
        rgba[dstIdx + 2] = b;
        rgba[dstIdx + 3] = 255;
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
            if (r + b - 2 * g > 110) {
              toClear.push(idx);
            } else {
              const target = Math.min(r, b, g + 16);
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
  const topY = Math.floor(outH * (torsoAnchor ? 0.16 : 0.25));
  const botY = Math.floor(outH * (torsoAnchor ? 0.52 : 0.85));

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

const sheets = [
  {
    file: 'caminhadas.jpeg',
    poses: ['walk_1', 'walk_2', 'walk_3', 'walk_4', 'walk_5', 'walk_6'],
    torsoAnchor: true,
    scaleMult: 1.0,
  },
  {
    file: 'socos_e_chutes.jpeg',
    poses: ['crouch', 'crouch_punch', 'crouch_kick', 'jump', 'jump_punch', 'jump_kick'],
    torsoAnchor: false,
    scaleMult: 0.96,
  },
  {
    file: 'socos_e_hit.jpeg',
    poses: ['idle_1', 'guard', 'hit', 'light_punch', 'heavy_punch', 'light_kick'],
    torsoAnchor: true,
    scaleMult: 0.955,
  },
  {
    file: 'soltando_poder.jpeg',
    poses: ['_unused_idle', 'heavy_kick', 'special_1', 'special_2', 'ko', 'victory'],
    torsoAnchor: false,
    scaleMult: 0.97,
  },
];

const khazanManifest = {};

for (const s of sheets) {
  const decoded = jpeg.decode(fs.readFileSync(path.join(RAW_KHAZAN, s.file)), { useTArray: true });
  const cols = 3;
  const rows = 2;
  const cellW = Math.floor(decoded.width / cols);
  const cellH = Math.floor(decoded.height / rows);
  const targetScale = 0.5 * (416 / cellH) * s.scaleMult;

  console.log(`Processing khazan/${s.file} (${decoded.width}x${decoded.height}, scale=${targetScale.toFixed(3)})`);

  for (let i = 0; i < s.poses.length; i++) {
    const pose = s.poses[i];
    if (pose.startsWith('_')) continue;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const res = processCell(decoded.data, decoded.width, col * cellW, row * cellH, cellW, cellH, targetScale, s.torsoAnchor);
    if (!res) continue;
    const outPath = path.join(KHAZAN_DIR, `${pose}.png`);
    fs.writeFileSync(outPath, PNG.sync.write(res.png));
    khazanManifest[pose] = {
      src: `./assets/sprites/khazan/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved khazan/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// Keep idle_2 identical to idle_1 (driven by smooth breathing bob in renderer) to eliminate idle flicker!
fs.copyFileSync(path.join(KHAZAN_DIR, 'idle_1.png'), path.join(KHAZAN_DIR, 'idle_2.png'));
khazanManifest.idle_2 = {
  ...khazanManifest.idle_1,
  src: './assets/sprites/khazan/idle_2.png',
};

// crouch_guard uses the crisp tight guard pose from socos_e_hit
fs.copyFileSync(path.join(KHAZAN_DIR, 'guard.png'), path.join(KHAZAN_DIR, 'crouch_guard.png'));
khazanManifest.crouch_guard = {
  ...khazanManifest.guard,
  src: './assets/sprites/khazan/crouch_guard.png',
};

// Generate 3-frame 16-bit Crimson Curse Energy Projectile for Khazan's Special!
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function createCrimsonFrame(frameIdx) {
  const W = 56;
  const H = 36;
  const sc = 2;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const cx = 38;
  const cy = 18;
  const phase = frameIdx * ((Math.PI * 2) / 3);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const headDist = Math.hypot(dx * 0.9, dy * 1.15);
      let tailField = 999;
      if (dx < 0) {
        const t = -dx / 35;
        const wave = Math.sin(t * 8.5 + phase) * 2.5 + Math.cos(y * 0.7 + phase) * 1.2;
        const maxHalfH = Math.max(0.5, (1 - t * 0.9) * 13);
        const normY = Math.abs(dy + wave * t) / maxHalfH;
        const fork = Math.sin(y * 1.2 + phase * 1.6) * 0.25;
        if (t <= 1.0 && normY + fork < 1.0) {
          tailField = normY * 11 + t * 5.2;
        }
      }
      const d = Math.min(headDist, tailField);
      if (d < 5.0 + Math.sin(phase) * 0.6) {
        grid[y][x] = [255, 228, 230, 255]; // white-pink hot core
      } else if (d < 8.8) {
        grid[y][x] = [244, 63, 94, 255]; // blazing crimson
      } else if (d < 12.4) {
        grid[y][x] = [159, 18, 57, 255]; // deep blood red
      } else if (d < 15.2) {
        grid[y][x] = [59, 7, 46, 240]; // dark cursed purple-black aura
      }
    }
  }

  const outlined = grid.map((r) => r.slice());
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x]) continue;
      if (grid[y - 1][x] || grid[y + 1][x] || grid[y][x - 1] || grid[y][x + 1]) {
        outlined[y][x] = [20, 6, 18, 240];
      }
    }
  }

  const png = new PNG({ width: W * sc, height: H * sc });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const col = outlined[y][x];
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
for (let i = 0; i < 3; i++) {
  const name = `crimson_${i + 1}`;
  const png = createCrimsonFrame(i);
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

manifest.khazan = khazanManifest;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with all 25 Khazan sprites + Crimson Curse VFX!');
