import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const ARTIFACT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\brain\\8e90dcb5-8bfd-4901-978c-2c171c7f5dcc';
const UPLOADED_DIR = path.join(ARTIFACT_DIR, '.user_uploaded');
const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const VEGETA_DIR = path.join(SPRITES_DIR, 'vegeta');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

fs.mkdirSync(VEGETA_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// Strict neon-magenta detector so Vegeta's purple hair & eyes stay 100% intact!
function isNeonMagenta(r, g, b) {
  return r > 185 && b > 185 && g < 110 && r - g > 85 && b - g > 85 && Math.abs(r - b) < 55;
}

function isMagentaEdgeFringe(r, g, b) {
  return r > 130 && b > 130 && g < 95 && r - g > 48 && b - g > 48 && Math.abs(r - b) < 48;
}

function processCell(rawData, imgW, cellX, cellY, cellW, cellH, targetH, torsoAnchor = false, forceScale = null) {
  const rgba = new Uint8Array(cellW * cellH * 4);
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const sIdx = ((cellY + y) * imgW + (cellX + x)) * 4;
      const dIdx = (y * cellW + x) * 4;
      rgba[dIdx] = rawData[sIdx];
      rgba[dIdx + 1] = rawData[sIdx + 1];
      rgba[dIdx + 2] = rawData[sIdx + 2];
      rgba[dIdx + 3] = 255;
    }
  }

  // Border flood-fill + interior pure-magenta pockets (between legs/arms)
  const visited = new Uint8Array(cellW * cellH);
  const queue = [];
  const tryPush = (x, y) => {
    const i = y * cellW + x;
    if (visited[i]) return;
    const idx = i * 4;
    if (isNeonMagenta(rgba[idx], rgba[idx + 1], rgba[idx + 2])) {
      visited[i] = 1;
      rgba[idx + 3] = 0;
      queue.push(i);
    }
  };

  for (let x = 0; x < cellW; x++) {
    tryPush(x, 0);
    tryPush(x, cellH - 1);
  }
  for (let y = 0; y < cellH; y++) {
    tryPush(0, y);
    tryPush(cellW - 1, y);
  }
  // Also seed any pure-neon #FF00FF interior holes (strict threshold!)
  for (let y = 1; y < cellH - 1; y++) {
    for (let x = 1; x < cellW - 1; x++) {
      const idx = (y * cellW + x) * 4;
      if (rgba[idx] > 225 && rgba[idx + 2] > 225 && rgba[idx + 1] < 45) {
        tryPush(x, y);
      }
    }
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    const cx = cur % cellW;
    const cy = (cur - cx) / cellW;
    if (cx > 0) tryPush(cx - 1, cy);
    if (cx < cellW - 1) tryPush(cx + 1, cy);
    if (cy > 0) tryPush(cx, cy - 1);
    if (cy < cellH - 1) tryPush(cx, cy + 1);
  }

  // 2-pass edge fringe cleanup around transparent borders only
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
          if (isMagentaEdgeFringe(r, g, b)) {
            if (r + b - 2 * g > 135) {
              toClear.push(idx);
            } else {
              const target = Math.min(r, b, g + 14);
              rgba[idx] = Math.min(r, target);
              rgba[idx + 2] = Math.min(b, target);
            }
          }
        }
      }
    }
    for (const idx of toClear) rgba[idx + 3] = 0;
  }

  // Tight bounding box + speckle removal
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
  const scale = forceScale ?? targetH / cropH;
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));
  const png = new PNG({ width: outW, height: outH });

  let sumX = 0, count = 0;
  const topY = Math.floor(outH * (torsoAnchor ? 0.22 : 0.25));
  const botY = Math.floor(outH * (torsoAnchor ? 0.58 : 0.85));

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
      if (rgba[sIdx + 3] > 0 && y >= topY && y <= botY) {
        sumX += x;
        count++;
      }
    }
  }

  const anchorX = count > 0 ? Math.round(sumX / count) : Math.round(outW / 2);
  return { png, w: outW, h: outH, anchorX, footY: outH - 1, scale };
}

const vegetaManifest = {};

function sliceSheet(filePath, cols, rows, cellMap, baseStandingH = 186) {
  const decoded = jpeg.decode(fs.readFileSync(filePath), { useTArray: true });
  const cellW = Math.floor(decoded.width / cols);
  const cellH = Math.floor(decoded.height / rows);

  // Measure first mapped standing cell to get uniform sheet scale!
  let sheetScale = null;
  for (const item of cellMap) {
    if (item.isReferenceScale) {
      const probe = processCell(
        decoded.data,
        decoded.width,
        item.col * cellW,
        item.row * cellH,
        cellW,
        cellH,
        baseStandingH
      );
      if (probe) sheetScale = probe.scale;
      break;
    }
  }
  if (!sheetScale) {
    sheetScale = baseStandingH / (cellH * 0.85);
  }

  console.log(`Processing ${path.basename(filePath)} (${decoded.width}x${decoded.height}, scale=${sheetScale.toFixed(3)})`);

  for (const item of cellMap) {
    const res = processCell(
      decoded.data,
      decoded.width,
      item.col * cellW,
      item.row * cellH,
      cellW,
      cellH,
      baseStandingH,
      Boolean(item.torsoAnchor),
      sheetScale
    );
    if (!res) continue;
    const outPath = path.join(VEGETA_DIR, `${item.pose}.png`);
    fs.writeFileSync(outPath, PNG.sync.write(res.png));
    vegetaManifest[item.pose] = {
      src: `./assets/sprites/vegeta/${item.pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved vegeta/${item.pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 1. Walk & Idle sheet (4x2)
sliceSheet(path.join(UPLOADED_DIR, 'media_1797592924626_f32a590c.jpg'), 4, 2, [
  { col: 0, row: 0, pose: 'idle_1', torsoAnchor: true, isReferenceScale: true },
  { col: 1, row: 0, pose: 'idle_2', torsoAnchor: true },
  { col: 2, row: 0, pose: 'walk_1', torsoAnchor: true },
  { col: 3, row: 0, pose: 'walk_2', torsoAnchor: true },
  { col: 0, row: 1, pose: 'walk_3', torsoAnchor: true },
  { col: 1, row: 1, pose: 'walk_4', torsoAnchor: true },
  { col: 2, row: 1, pose: 'walk_5', torsoAnchor: true },
  { col: 3, row: 1, pose: 'walk_6', torsoAnchor: true },
]);

// 2. Standing Attacks sheet (4x3)
sliceSheet(path.join(UPLOADED_DIR, 'media_1797592924612_16c73e68.jpg'), 4, 3, [
  { col: 0, row: 0, pose: '_probe_idle', isReferenceScale: true },
  { col: 1, row: 0, pose: 'light_punch', torsoAnchor: true },
  { col: 0, row: 1, pose: 'heavy_punch', torsoAnchor: true },
  { col: 3, row: 1, pose: 'light_kick', torsoAnchor: true },
  { col: 2, row: 2, pose: 'heavy_kick', torsoAnchor: true },
]);
// Remove temporary probe
if (vegetaManifest._probe_idle) {
  delete vegetaManifest._probe_idle;
  fs.rmSync(path.join(VEGETA_DIR, '_probe_idle.png'), { force: true });
}

// 3. Guard, Hit, Knockdown, KO sheet (4x2)
sliceSheet(path.join(UPLOADED_DIR, 'media_1797592924565_f80e3789.jpg'), 4, 2, [
  { col: 0, row: 0, pose: 'guard', torsoAnchor: true, isReferenceScale: true },
  { col: 1, row: 0, pose: 'crouch_guard', torsoAnchor: true },
  { col: 3, row: 0, pose: 'hit', torsoAnchor: true },
  { col: 0, row: 1, pose: 'knockdown' },
  { col: 2, row: 1, pose: 'ko' },
]);

// 4. Crouch, Crouch Attacks, Jump, Jump Attacks sheet (4x3)
sliceSheet(path.join(UPLOADED_DIR, 'media_1797592924640_59235419.jpg'), 4, 3, [
  { col: 0, row: 0, pose: 'crouch', torsoAnchor: true },
  { col: 2, row: 0, pose: 'crouch_punch', torsoAnchor: true },
  { col: 3, row: 0, pose: 'crouch_kick', torsoAnchor: true },
  { col: 1, row: 1, pose: 'jump', torsoAnchor: true, isReferenceScale: true },
  { col: 1, row: 2, pose: 'jump_punch', torsoAnchor: true },
  { col: 2, row: 2, pose: 'jump_kick', torsoAnchor: true },
], 174);

// 5. Nano Banana 3 Big Bang Attack & Victory sheet (2x2)
sliceSheet(path.join(ARTIFACT_DIR, 'ultra_ego_special_sprites_sheet_1797593126400.jpg'), 2, 2, [
  { col: 0, row: 0, pose: 'special_1', torsoAnchor: true },
  { col: 1, row: 0, pose: 'special_2', torsoAnchor: true, isReferenceScale: true },
  { col: 0, row: 1, pose: 'victory', torsoAnchor: true },
], 186);

// 6. Generate crisp 16-bit Purple Light Beam VFX for Big Bang Attack!
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function makeBigBangBeam(frameIdx) {
  const W = 32;
  const H = 38;
  const sc = 2;
  const png = new PNG({ width: W * sc, height: H * sc });
  const cy = H / 2;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ripple = Math.sin((x + frameIdx * 9) * 0.6) * 1.5;
      const dist = Math.abs(y - cy) + ripple * 0.5;
      let col = null;
      if (dist < 6.8) col = [255, 250, 255, 255]; // blinding white-lavender core
      else if (dist < 11.0) col = [233, 213, 255, 255]; // bright light violet
      else if (dist < 14.5) col = [168, 85, 247, 255]; // vivid Ultra Ego purple
      else if (dist < 16.8) col = [88, 28, 135, 230]; // deep Hakai dark purple edge

      if (col) {
        for (let sy = 0; sy < sc; sy++) {
          for (let sx = 0; sx < sc; sx++) {
            setPx(png, x * sc + sx, y * sc + sy, col[0], col[1], col[2], col[3]);
          }
        }
      }
    }
  }
  return png;
}

function makeBigBangHead(frameIdx) {
  const W = 42;
  const H = 46;
  const sc = 2;
  const png = new PNG({ width: W * sc, height: H * sc });
  const cx = 19;
  const cy = H / 2;
  const pulse = frameIdx === 0 ? 1 : -1;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx * 0.9, dy * 1.05) + Math.sin(Math.atan2(dy, dx) * 7 + pulse) * 1.2;
      let col = null;
      if (d < 10.0) col = [255, 250, 255, 255];
      else if (d < 15.0) col = [233, 213, 255, 255];
      else if (d < 18.8) col = [168, 85, 247, 255];
      else if (d < 21.0) col = [88, 28, 135, 230];

      if (col) {
        for (let sy = 0; sy < sc; sy++) {
          for (let sx = 0; sx < sc; sx++) {
            setPx(png, x * sc + sx, y * sc + sy, col[0], col[1], col[2], col[3]);
          }
        }
      }
    }
  }
  return png;
}

manifest.vfx = manifest.vfx || {};
for (let i = 0; i < 2; i++) {
  const bName = `bigbang_beam_${i + 1}`;
  const bPng = makeBigBangBeam(i);
  fs.writeFileSync(path.join(VFX_DIR, `${bName}.png`), PNG.sync.write(bPng));
  manifest.vfx[bName] = {
    src: `./assets/sprites/vfx/${bName}.png`,
    w: bPng.width,
    h: bPng.height,
    anchorX: 0,
    footY: Math.round(bPng.height / 2),
  };

  const hName = `bigbang_head_${i + 1}`;
  const hPng = makeBigBangHead(i);
  fs.writeFileSync(path.join(VFX_DIR, `${hName}.png`), PNG.sync.write(hPng));
  manifest.vfx[hName] = {
    src: `./assets/sprites/vfx/${hName}.png`,
    w: hPng.width,
    h: hPng.height,
    anchorX: Math.round(hPng.width / 2),
    footY: Math.round(hPng.height / 2),
  };
}

manifest.vegeta = vegetaManifest;
fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Updated manifest.json with all Vegeta Ultra Ego sprites + Purple Big Bang Beam VFX!');
