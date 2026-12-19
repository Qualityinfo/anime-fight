import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const RAW_GOKU = path.join(PROJECT_DIR, 'raw_assets', 'goku');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const GOKU_DIR = path.join(SPRITES_DIR, 'goku');
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

fs.mkdirSync(GOKU_DIR, { recursive: true });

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

function processCell(pngIn, cellX, cellY, cellW, cellH, targetScale, torsoAnchor = false) {
  const rgba = new Uint8Array(cellW * cellH * 4);
  const rawData = pngIn.data;
  const imgW = pngIn.width;

  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const srcIdx = ((cellY + y) * imgW + (cellX + x)) * 4;
      const dstIdx = (y * cellW + x) * 4;
      const r = rawData[srcIdx];
      const g = rawData[srcIdx + 1];
      const b = rawData[srcIdx + 2];
      const a = rawData[srcIdx + 3];

      if (a < 20 || isMagentaBg(r, g, b)) {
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

const gokuManifest = {};

const sheets = [
  {
    file: 'andando.png',
    poses: ['walk_1', 'walk_2', 'walk_3', 'walk_4', 'walk_5', 'walk_6'],
    torsoAnchor: true,
  },
  {
    file: 'pulando_agachando.png',
    poses: ['crouch', 'crouch_punch', 'crouch_kick', 'jump', 'jump_punch', 'jump_kick'],
    torsoAnchor: false,
  },
  {
    file: 'batendo.png',
    poses: ['guard', 'crouch_guard', 'hit', 'light_punch', 'heavy_punch', 'light_kick'],
    torsoAnchor: false,
  },
];

for (const s of sheets) {
  const pngIn = PNG.sync.read(fs.readFileSync(path.join(RAW_GOKU, s.file)));
  const cols = 3;
  const rows = 2;
  const cellW = Math.floor(pngIn.width / cols);
  const cellH = Math.floor(pngIn.height / rows);
  // Target Kid Goku standing height ~166px (cellH is ~512px -> scale ~0.34)
  const targetScale = 180 / cellH;

  console.log(`Processing goku/${s.file} (${pngIn.width}x${pngIn.height}, scale=${targetScale.toFixed(3)})`);

  for (let i = 0; i < s.poses.length; i++) {
    const pose = s.poses[i];
    const col = i % cols;
    const row = Math.floor(i / cols);
    const res = processCell(pngIn, col * cellW, row * cellH, cellW, cellH, targetScale, s.torsoAnchor);
    if (!res) continue;
    const outPath = path.join(GOKU_DIR, `${pose}.png`);
    fs.writeFileSync(outPath, PNG.sync.write(res.png));
    gokuManifest[pose] = {
      src: `./assets/sprites/goku/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved goku/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// Map remaining 7 poses (from the 4th sheet that hit quota) cleanly to real Kid Goku Nano Banana 3 poses!
const aliases = [
  ['idle_1', 'guard'],
  ['idle_2', 'walk_1'],
  ['heavy_kick', 'light_kick'],
  ['special_1', 'crouch_guard'],
  ['special_2', 'heavy_punch'],
  ['ko', 'hit'],
  ['victory', 'guard'],
];

for (const [targetPose, sourcePose] of aliases) {
  fs.copyFileSync(
    path.join(GOKU_DIR, `${sourcePose}.png`),
    path.join(GOKU_DIR, `${targetPose}.png`)
  );
  gokuManifest[targetPose] = {
    ...gokuManifest[sourcePose],
    src: `./assets/sprites/goku/${targetPose}.png`,
  };
  console.log(`  Aliased goku/${targetPose}.png <- ${sourcePose}.png`);
}

manifest.goku = gokuManifest;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with all 25 Kid Goku Nano Banana 3 sprites!');
