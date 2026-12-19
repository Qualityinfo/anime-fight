import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const ARTIFACT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\brain\\8e90dcb5-8bfd-4901-978c-2c171c7f5dcc';
const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

const sheets = [
  {
    fighter: 'kenji',
    file: 'kenji_spritesheet_crouch_jump_1797506193965.jpg',
    cols: 3,
    rows: 2,
    poses: ['crouch_guard', 'crouch_punch', 'crouch_kick', 'jump_punch', 'jump_kick', 'knockdown'],
  },
  {
    fighter: 'kuro',
    file: 'kuro_spritesheet_1_1797506191738.jpg',
    cols: 3,
    rows: 2,
    poses: ['guard', 'hit', 'ko', 'light_punch', 'heavy_punch', 'light_kick'],
  },
  {
    fighter: 'kuro',
    file: 'kuro_spritesheet_crouch_air_knockdown_v2_1797506235194.jpg',
    cols: 3,
    rows: 2,
    poses: ['crouch_guard', 'crouch_punch', 'crouch_kick', 'jump_punch', 'jump_kick', 'knockdown'],
  },
  {
    fighter: 'lula',
    file: 'lula_fighter_crouch_jump_spritesheet_1797506203310.jpg',
    cols: 3,
    rows: 2,
    poses: ['crouch', 'crouch_punch', 'crouch_kick', 'jump', 'jump_punch', 'jump_kick'],
  },
  {
    fighter: 'lula',
    file: 'presidential_fighter_sprite_sheet_v2_1797506233096.jpg',
    cols: 3,
    rows: 2,
    poses: ['guard', 'crouch_guard', 'hit', 'ko', 'special_1', 'victory'],
  },
];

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

function processCell(rawData, imgW, cellX, cellY, cellW, cellH) {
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

  if (maxX < minX || maxY < minY) return null;

  const pad = 2;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(cellW - 1, maxX + pad);
  maxY = Math.min(cellH - 1, maxY + pad);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;
  const scale = 0.5 * (416 / cellH);
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));
  const png = new PNG({ width: outW, height: outH });

  let sumX = 0;
  let count = 0;
  const bodyTop = Math.floor(outH * 0.25);
  const bodyBot = Math.floor(outH * 0.85);

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(cropH - 1, Math.floor(y / scale));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(cropW - 1, Math.floor(x / scale));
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

for (const sheet of sheets) {
  const fullPath = path.join(ARTIFACT_DIR, sheet.file);
  const decoded = jpeg.decode(fs.readFileSync(fullPath), { useTArray: true });
  const cellW = Math.floor(decoded.width / sheet.cols);
  const cellH = Math.floor(decoded.height / sheet.rows);

  console.log(`Processing ${sheet.fighter} / ${sheet.file} (${decoded.width}x${decoded.height})`);
  manifest[sheet.fighter] = manifest[sheet.fighter] || {};

  for (let i = 0; i < sheet.poses.length; i++) {
    const pose = sheet.poses[i];
    const col = i % sheet.cols;
    const row = Math.floor(i / sheet.cols);
    const res = processCell(decoded.data, decoded.width, col * cellW, row * cellH, cellW, cellH);
    if (!res) {
      console.warn(`  [WARN] Empty cell ${sheet.fighter}/${pose}`);
      continue;
    }
    const outPath = path.join(SPRITES_DIR, sheet.fighter, `${pose}.png`);
    fs.writeFileSync(outPath, PNG.sync.write(res.png));
    manifest[sheet.fighter][pose] = {
      src: `./assets/sprites/${sheet.fighter}/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved ${sheet.fighter}/${pose}.png (${res.w}x${res.h})`);
  }
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with all 30 new Nano Banana 3 sprites!');
