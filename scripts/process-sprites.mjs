import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const ARTIFACT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\brain\\8e90dcb5-8bfd-4901-978c-2c171c7f5dcc';
const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';

const PUBLIC_ASSETS = path.join(PROJECT_DIR, 'public', 'assets');
const ARENAS_DIR = path.join(PUBLIC_ASSETS, 'arenas');
const SPRITES_DIR = path.join(PUBLIC_ASSETS, 'sprites');

fs.mkdirSync(ARENAS_DIR, { recursive: true });
fs.mkdirSync(path.join(SPRITES_DIR, 'kenji'), { recursive: true });
fs.mkdirSync(path.join(SPRITES_DIR, 'kuro'), { recursive: true });

// 1. Copy arenas
const arenaMap = [
  { src: 'dojo_stage_1797363353803.jpg', dst: 'dojo.jpg' },
  { src: 'rooftop_1797363355562.jpg', dst: 'rooftop.jpg' },
];
for (const a of arenaMap) {
  fs.copyFileSync(path.join(ARTIFACT_DIR, a.src), path.join(ARENAS_DIR, a.dst));
  console.log(`Copied arena: ${a.dst}`);
}

// 2. Define sprite sheets
const sheets = [
  {
    fighter: 'kenji',
    file: 'kenji_movement_sheet_1797363405035.jpg',
    cols: 3,
    rows: 2,
    poses: ['idle_1', 'idle_2', 'walk_1', 'walk_2', 'jump', 'crouch'],
  },
  {
    fighter: 'kenji',
    file: 'kenji_spritesheet_moves_v2_1797363438759.jpg',
    cols: 3,
    rows: 2,
    poses: ['guard', 'hit', 'ko', 'light_punch', 'heavy_punch', 'light_kick'],
  },
  {
    fighter: 'kenji',
    file: 'kenji_sprite_sheet_2x2_1797363403294.jpg',
    cols: 2,
    rows: 2,
    poses: ['heavy_kick', 'special_1', 'special_2', 'victory'],
  },
  {
    fighter: 'kuro',
    file: 'kuro_spritesheet_1797363422350.jpg',
    cols: 3,
    rows: 2,
    poses: ['idle_1', 'idle_2', 'walk_1', 'walk_2', 'jump', 'crouch'],
  },
  {
    fighter: 'kuro',
    file: 'kuro_sprites_sheet_2_1797363429669.jpg',
    cols: 2,
    rows: 2,
    poses: ['heavy_kick', 'special_1', 'special_2', 'victory'],
  },
];

function isMagentaBg(r, g, b) {
  // Primary bright magenta & JPEG-compressed magenta halo
  const rg = r - g;
  const bg = b - g;
  if (r > 165 && b > 165 && g < 135 && rg > 50 && bg > 50) return true;
  // Slightly darker magenta fringe near dark outlines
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

  // Copy cell pixels and run initial chroma-key
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const srcIdx = ((cellY + y) * imgW + (cellX + x)) * 4;
      const dstIdx = (y * cellW + x) * 4;
      const r = rawData[srcIdx];
      const g = rawData[srcIdx + 1];
      const b = rawData[srcIdx + 2];

      if (isMagentaBg(r, g, b)) {
        rgba[dstIdx] = 0;
        rgba[dstIdx + 1] = 0;
        rgba[dstIdx + 2] = 0;
        rgba[dstIdx + 3] = 0;
      } else {
        rgba[dstIdx] = r;
        rgba[dstIdx + 1] = g;
        rgba[dstIdx + 2] = b;
        rgba[dstIdx + 3] = 255;
      }
    }
  }

  // Edge cleanup pass (2 iterations): erode 1px magenta JPEG halo & despill outline pixels
  for (let iter = 0; iter < 2; iter++) {
    const toClear = [];
    for (let y = 1; y < cellH - 1; y++) {
      for (let x = 1; x < cellW - 1; x++) {
        const idx = (y * cellW + x) * 4;
        if (rgba[idx + 3] === 0) continue;

        // Check if adjacent to transparent pixel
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
              // Despill magenta tint on dark outline
              const target = Math.min(r, b, g + 12);
              rgba[idx] = Math.min(r, target);
              rgba[idx + 2] = Math.min(b, target);
            }
          }
        }
      }
    }
    for (const idx of toClear) {
      rgba[idx] = 0;
      rgba[idx + 1] = 0;
      rgba[idx + 2] = 0;
      rgba[idx + 3] = 0;
    }
  }

  // Remove tiny isolated speckles (1-2px noise)
  let minX = cellW,
    minY = cellH,
    maxX = -1,
    maxY = -1;

  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const idx = (y * cellW + x) * 4;
      if (rgba[idx + 3] > 0) {
        // Count opaque neighbors in 3x3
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

  if (maxX < minX || maxY < minY) {
    return null;
  }

  // Pad by 2px
  const pad = 2;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(cellW - 1, maxX + pad);
  maxY = Math.min(cellH - 1, maxY + pad);

  const cropW = maxX - minX + 1;
  const cropH = maxY - minY + 1;

  // Compute horizontal center of mass (lower half = torso/legs anchor) so attacking limbs don't shift body backward
  let sumX = 0;
  let count = 0;
  const bodyTop = Math.floor(cropH * 0.25);
  const bodyBottom = Math.floor(cropH * 0.85);
  for (let y = bodyTop; y < bodyBottom; y++) {
    for (let x = 0; x < cropW; x++) {
      const srcIdx = ((minY + y) * cellW + (minX + x)) * 4;
      if (rgba[srcIdx + 3] > 0) {
        sumX += x;
        count++;
      }
    }
  }
  const anchorX = count > 0 ? Math.round(sumX / count) : Math.round(cropW / 2);

  // Normalize scale across 3x2 (416px cell) and 2x2 (512px cell) sheets so character height stays uniform
  const scale = 0.5 * (416 / cellH);
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));
  const png = new PNG({ width: outW, height: outH });

  for (let y = 0; y < outH; y++) {
    const sy = Math.min(cropH - 1, Math.floor(y / scale));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(cropW - 1, Math.floor(x / scale));
      const srcIdx = ((minY + sy) * cellW + (minX + sx)) * 4;
      const dstIdx = (y * outW + x) * 4;
      png.data[dstIdx] = rgba[srcIdx];
      png.data[dstIdx + 1] = rgba[srcIdx + 1];
      png.data[dstIdx + 2] = rgba[srcIdx + 2];
      png.data[dstIdx + 3] = rgba[srcIdx + 3];
    }
  }

  return {
    png,
    w: outW,
    h: outH,
    anchorX: Math.round(anchorX * scale),
    footY: outH - 1,
  };
}

const manifest = { kenji: {}, kuro: {} };

for (const sheet of sheets) {
  const fullPath = path.join(ARTIFACT_DIR, sheet.file);
  const buf = fs.readFileSync(fullPath);
  const decoded = jpeg.decode(buf, { useTArray: true });
  const cellW = Math.floor(decoded.width / sheet.cols);
  const cellH = Math.floor(decoded.height / sheet.rows);

  console.log(
    `Processing ${sheet.fighter} / ${sheet.file} (${decoded.width}x${decoded.height}, cell ${cellW}x${cellH})`
  );

  for (let i = 0; i < sheet.poses.length; i++) {
    const pose = sheet.poses[i];
    const col = i % sheet.cols;
    const row = Math.floor(i / sheet.cols);
    const cellX = col * cellW;
    const cellY = row * cellH;

    const result = processCell(decoded.data, decoded.width, cellX, cellY, cellW, cellH);
    if (!result) {
      console.warn(`  [WARN] Empty cell for ${sheet.fighter}/${pose}`);
      continue;
    }

    const outPath = path.join(SPRITES_DIR, sheet.fighter, `${pose}.png`);
    const outBuf = PNG.sync.write(result.png);
    fs.writeFileSync(outPath, outBuf);

    manifest[sheet.fighter][pose] = {
      src: `./assets/sprites/${sheet.fighter}/${pose}.png`,
      w: result.w,
      h: result.h,
      anchorX: result.anchorX,
      footY: result.footY,
    };
    console.log(`  Saved ${sheet.fighter}/${pose}.png (${result.w}x${result.h}, anchorX=${result.anchorX})`);
  }
}

fs.writeFileSync(path.join(SPRITES_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log('Wrote manifest.json successfully!');
