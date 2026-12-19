import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const ARTIFACT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\brain\\8e90dcb5-8bfd-4901-978c-2c171c7f5dcc';
const SRC_IDLE = path.join(
  ARTIFACT_DIR,
  '.user_uploaded',
  'media_1797366131442_f297fd99.png'
);
const SRC_SHEET = path.join(
  ARTIFACT_DIR,
  'fighter_sprite_sheet_moves_1797366231142.jpg'
);
const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const LULA_DIR = path.join(SPRITES_DIR, 'lula');

fs.mkdirSync(LULA_DIR, { recursive: true });
for (const f of fs.readdirSync(LULA_DIR)) {
  fs.unlinkSync(path.join(LULA_DIR, f));
}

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

function processCell(rawData, imgW, cellX, cellY, cellW, cellH, targetScale) {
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

  // Edge cleanup & despill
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

  let minX = cellW,
    minY = cellH,
    maxX = -1,
    maxY = -1;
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

  let sumX = 0;
  let count = 0;
  const bodyTop = Math.floor(outH * 0.25);
  const bodyBot = Math.floor(outH * 0.85);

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
      if (rgba[sIdx + 3] > 0 && y >= bodyTop && y <= bodyBot) {
        sumX += x;
        count++;
      }
    }
  }

  const anchorX = count > 0 ? Math.round(sumX / count) : Math.round(outW / 2);
  return { png, w: outW, h: outH, anchorX, footY: outH - 1 };
}

// 1. Import user's crisp idle PNG
const idleSrc = PNG.sync.read(fs.readFileSync(SRC_IDLE));
let iminX = idleSrc.width,
  iminY = idleSrc.height,
  imaxX = -1,
  imaxY = -1;
for (let y = 0; y < idleSrc.height; y++) {
  for (let x = 0; x < idleSrc.width; x++) {
    if (idleSrc.data[(y * idleSrc.width + x) * 4 + 3] > 20) {
      if (x < iminX) iminX = x;
      if (y < iminY) iminY = y;
      if (x > imaxX) imaxX = x;
      if (y > imaxY) imaxY = y;
    }
  }
}
const iCropW = imaxX - iminX + 1;
const iCropH = imaxY - iminY + 1;
const iScale = 184 / iCropH;
const iOutW = Math.round(iCropW * iScale);
const iOutH = 184;
const idlePng = new PNG({ width: iOutW, height: iOutH });
let iSumX = 0;
let iCount = 0;
for (let y = 0; y < iOutH; y++) {
  const sy = Math.min(iCropH - 1, Math.floor(y / iScale));
  for (let x = 0; x < iOutW; x++) {
    const sx = Math.min(iCropW - 1, Math.floor(x / iScale));
    const sIdx = ((iminY + sy) * idleSrc.width + (iminX + sx)) * 4;
    const dIdx = (y * iOutW + x) * 4;
    const a = idleSrc.data[sIdx + 3];
    idlePng.data[dIdx] = idleSrc.data[sIdx];
    idlePng.data[dIdx + 1] = idleSrc.data[sIdx + 1];
    idlePng.data[dIdx + 2] = idleSrc.data[sIdx + 2];
    idlePng.data[dIdx + 3] = a > 20 ? 255 : 0;
    if (a > 20 && y >= iOutH * 0.25 && y <= iOutH * 0.85) {
      iSumX += x;
      iCount++;
    }
  }
}
const idleAnchorX = Math.round(iSumX / Math.max(1, iCount));
const idleBuf = PNG.sync.write(idlePng);
fs.writeFileSync(path.join(LULA_DIR, 'idle_1.png'), idleBuf);
fs.writeFileSync(path.join(LULA_DIR, 'idle_2.png'), idleBuf);
fs.writeFileSync(path.join(LULA_DIR, 'walk_2.png'), idleBuf);

const lulaManifest = {
  idle_1: { src: './assets/sprites/lula/idle_1.png', w: iOutW, h: iOutH, anchorX: idleAnchorX, footY: iOutH - 1 },
  idle_2: { src: './assets/sprites/lula/idle_2.png', w: iOutW, h: iOutH, anchorX: idleAnchorX, footY: iOutH - 1 },
  walk_2: { src: './assets/sprites/lula/walk_2.png', w: iOutW, h: iOutH, anchorX: idleAnchorX, footY: iOutH - 1 },
};

// 2. Slice Nano Banana 3 combat sheet (3x2: walk_1, light_punch, heavy_punch, light_kick, heavy_kick, special_2)
const decoded = jpeg.decode(fs.readFileSync(SRC_SHEET), { useTArray: true });
const cols = 3;
const rows = 2;
const cellW = Math.floor(decoded.width / cols);
const cellH = Math.floor(decoded.height / rows);
const sheetPoses = ['walk_1', 'light_punch', 'heavy_punch', 'light_kick', 'heavy_kick', 'special_2'];

// Match Kenji's exact 3x2 scale (0.5 * 416 / cellH)
const sheetScale = 0.5 * (416 / cellH);

for (let i = 0; i < sheetPoses.length; i++) {
  const pose = sheetPoses[i];
  const col = i % cols;
  const row = Math.floor(i / cols);
  const res = processCell(decoded.data, decoded.width, col * cellW, row * cellH, cellW, cellH, sheetScale);
  const outPath = path.join(LULA_DIR, `${pose}.png`);
  fs.writeFileSync(outPath, PNG.sync.write(res.png));
  lulaManifest[pose] = {
    src: `./assets/sprites/lula/${pose}.png`,
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved lula/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// Update manifest.json
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.lula = lulaManifest;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with Nano Banana 3 Lula sprites!');
