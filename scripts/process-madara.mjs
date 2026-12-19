import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR = process.cwd();
const IMAGES_DIR = path.join(PROJECT_DIR, 'src', 'assets', 'images');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const MADARA_DIR = path.join(SPRITES_DIR, 'madara');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const MANIFEST_PATH = path.join(SPRITES_DIR, 'manifest.json');

fs.mkdirSync(MADARA_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// Pure bright lime-green chroma-key (zero green on Madara, Susanoo blue, Juubi tan, or orange meteor!)
function isGreenBg(r, g, b) {
  const gr = g - r;
  const gb = g - b;
  if (g > 145 && gr > 52 && gb > 52) return true;
  if (g > 105 && r < 95 && b < 95 && gr > 40 && gb > 40) return true;
  if (g > 75 && r < 55 && b < 55 && gr > 34 && gb > 34) return true;
  return false;
}

function isGreenFringe(r, g, b) {
  const gr = g - r;
  const gb = g - b;
  return g > 68 && gr > 20 && gb > 20;
}

function buildMask(decoded) {
  const { width: W, height: H, data } = decoded;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const idx = i * 4;
    if (!isGreenBg(data[idx], data[idx + 1], data[idx + 2])) {
      mask[i] = 1;
    }
  }
  return mask;
}

function findRowSplit(mask, W, H) {
  let bestY = Math.floor(H / 2);
  let bestCount = Infinity;
  const startY = Math.floor(H * 0.42);
  const endY = Math.floor(H * 0.58);
  for (let y = startY; y <= endY; y++) {
    let count = 0;
    for (let x = 0; x < W; x++) {
      if (mask[y * W + x]) count++;
    }
    if (count < bestCount) {
      bestCount = count;
      bestY = y;
    }
  }
  return bestY;
}

function segmentRowBand(mask, W, y0, y1, expectedCount = 3) {
  const colCounts = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) {
      if (mask[y * W + x]) c++;
    }
    colCounts[x] = c;
  }

  const rawSegs = [];
  let inSeg = false;
  let sx = 0;
  for (let x = 0; x < W; x++) {
    if (colCounts[x] > 2) {
      if (!inSeg) {
        inSeg = true;
        sx = x;
      }
    } else if (inSeg) {
      inSeg = false;
      if (x - sx >= 16) rawSegs.push({ x0: sx, x1: x });
    }
  }
  if (inSeg && W - sx >= 16) rawSegs.push({ x0: sx, x1: W });

  while (rawSegs.length > expectedCount) {
    let minGap = Infinity;
    let mergeIdx = 0;
    for (let i = 0; i < rawSegs.length - 1; i++) {
      const gap = rawSegs[i + 1].x0 - rawSegs[i].x1;
      if (gap < minGap) {
        minGap = gap;
        mergeIdx = i;
      }
    }
    rawSegs[mergeIdx] = { x0: rawSegs[mergeIdx].x0, x1: rawSegs[mergeIdx + 1].x1 };
    rawSegs.splice(mergeIdx + 1, 1);
  }

  if (rawSegs.length !== expectedCount) {
    const cw = Math.floor(W / expectedCount);
    return Array.from({ length: expectedCount }, (_, i) => ({
      x0: i * cw,
      x1: (i + 1) * cw,
      y0,
      y1,
    }));
  }

  return rawSegs.map((s) => ({
    x0: Math.max(0, s.x0 - 4),
    x1: Math.min(W, s.x1 + 4),
    y0,
    y1,
  }));
}

function keepLargestComponent(rgba, w, h) {
  const visited = new Uint8Array(w * h);
  let bestPixels = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (visited[i] || rgba[i * 4 + 3] === 0) continue;
      const queue = [i];
      visited[i] = 1;
      const comp = [];
      while (queue.length > 0) {
        const cur = queue.pop();
        comp.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= w || (dx === 0 && dy === 0)) continue;
            const ni = ny * w + nx;
            if (!visited[ni] && rgba[ni * 4 + 3] > 0) {
              visited[ni] = 1;
              queue.push(ni);
            }
          }
        }
      }
      if (comp.length > bestPixels.length) {
        bestPixels = comp;
      }
    }
  }

  const keep = new Uint8Array(w * h);
  for (const p of bestPixels) keep[p] = 1;
  for (let i = 0; i < w * h; i++) {
    if (!keep[i]) rgba[i * 4 + 3] = 0;
  }
}

function extractRawSprite(rawData, imgW, box, keepLargest = true) {
  const cellW = box.x1 - box.x0;
  const cellH = box.y1 - box.y0;
  const rgba = new Uint8Array(cellW * cellH * 4);

  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      const sIdx = ((box.y0 + y) * imgW + (box.x0 + x)) * 4;
      const dIdx = (y * cellW + x) * 4;
      const r = rawData[sIdx];
      const g = rawData[sIdx + 1];
      const b = rawData[sIdx + 2];
      if (isGreenBg(r, g, b)) {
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
          const r = rgba[idx], g = rgba[idx + 1], b = rgba[idx + 2];
          if (isGreenFringe(r, g, b)) {
            if (2 * g - r - b > 44) {
              toClear.push(idx);
            } else {
              rgba[idx + 1] = Math.min(g, Math.max(r, b));
            }
          } else if (g > Math.max(r, b) + 10 && r < 115 && b < 115) {
            rgba[idx + 1] = Math.max(r, b);
          }
        }
      }
    }
    for (const idx of toClear) rgba[idx + 3] = 0;
  }

  if (keepLargest) keepLargestComponent(rgba, cellW, cellH);

  let minX = cellW, minY = cellH, maxX = -1, maxY = -1;
  for (let y = 0; y < cellH; y++) {
    for (let x = 0; x < cellW; x++) {
      if (rgba[(y * cellW + x) * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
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
  const cropped = new Uint8Array(cropW * cropH * 4);
  for (let y = 0; y < cropH; y++) {
    for (let x = 0; x < cropW; x++) {
      const s = ((minY + y) * cellW + (minX + x)) * 4;
      const d = (y * cropW + x) * 4;
      cropped[d] = rgba[s];
      cropped[d + 1] = rgba[s + 1];
      cropped[d + 2] = rgba[s + 2];
      cropped[d + 3] = rgba[s + 3];
    }
  }
  return { rgba: cropped, w: cropW, h: cropH };
}

function finalizeSprite(raw, targetScale, anchorMode = 'core') {
  const outW = Math.max(1, Math.round(raw.w * targetScale));
  const outH = Math.max(1, Math.round(raw.h * targetScale));
  const png = new PNG({ width: outW, height: outH });

  const colFill = new Int32Array(outW);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(raw.h - 1, Math.floor((y + 0.5) / targetScale));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(raw.w - 1, Math.floor((x + 0.5) / targetScale));
      const s = (sy * raw.w + sx) * 4;
      const d = (y * outW + x) * 4;
      const a = raw.rgba[s + 3];
      png.data[d] = raw.rgba[s];
      png.data[d + 1] = raw.rgba[s + 1];
      png.data[d + 2] = raw.rgba[s + 2];
      png.data[d + 3] = a;
      if (a > 0) colFill[x]++;
    }
  }

  let anchorX = Math.round(outW / 2);
  if (anchorMode === 'center') {
    anchorX = Math.round(outW / 2);
  } else if (anchorMode === 'head') {
    const capBotY = Math.max(1, Math.floor(outH * 0.2));
    let sumX = 0, count = 0;
    for (let y = 0; y < capBotY; y++) {
      for (let x = 0; x < outW; x++) {
        if (png.data[(y * outW + x) * 4 + 3] > 0) {
          sumX += x;
          count++;
        }
      }
    }
    anchorX = count > 0 ? Math.round(sumX / count) : Math.round(outW / 2);
  } else {
    const denseThreshold = Math.max(10, Math.floor(outH * 0.34));
    let sumX = 0, weight = 0;
    const topY = Math.floor(outH * 0.18);
    const botY = Math.floor(outH * 0.85);
    for (let x = 0; x < outW; x++) {
      if (colFill[x] < denseThreshold) continue;
      for (let y = topY; y <= botY; y++) {
        if (png.data[(y * outW + x) * 4 + 3] > 0) {
          sumX += x;
          weight++;
        }
      }
    }
    if (weight > 0) {
      anchorX = Math.round(sumX / weight);
    } else {
      let sX = 0, c = 0;
      for (let y = topY; y <= botY; y++) {
        for (let x = 0; x < outW; x++) {
          if (png.data[(y * outW + x) * 4 + 3] > 0) {
            sX += x;
            c++;
          }
        }
      }
      anchorX = c > 0 ? Math.round(sX / c) : Math.round(outW / 2);
    }
  }

  return { png, w: outW, h: outH, anchorX, footY: outH - 1 };
}

const TARGET_STANDING_H = 196;
const madaraManifest = {};
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const vfxManifest = manifest.vfx || {};

// 1. idle_1 from madara_ref
{
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'madara_ref_1797683405568.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const res = finalizeSprite(raw, TARGET_STANDING_H / raw.h, 'core');
  fs.writeFileSync(path.join(MADARA_DIR, 'idle_1.png'), PNG.sync.write(res.png));
  madaraManifest.idle_1 = { src: './assets/sprites/madara/idle_1.png', w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
  console.log(`Saved madara/idle_1.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 2. Walk cycle (6 upright frames!)
{
  console.log('\nProcessing madara_sheet_walk_1797683449420.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'madara_sheet_walk_1797683449420.jpg')), { useTArray: true });
  const mask = buildMask(decoded);
  const splitY = findRowSplit(mask, decoded.width, decoded.height);
  const topBoxes = segmentRowBand(mask, decoded.width, 4, splitY - 6, 3);
  const botBoxes = segmentRowBand(mask, decoded.width, splitY + 6, decoded.height - 4, 3);
  const allBoxes = [...topBoxes, ...botBoxes];
  for (let i = 0; i < 6; i++) {
    const raw = extractRawSprite(decoded.data, decoded.width, allBoxes[i], true);
    const res = finalizeSprite(raw, TARGET_STANDING_H / raw.h, 'core');
    const pose = `walk_${i + 1}`;
    fs.writeFileSync(path.join(MADARA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    madaraManifest[pose] = { src: `./assets/sprites/madara/${pose}.png`, w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
    console.log(`  Saved madara/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 3. Crouch / jump sheet (avoid thin black divider lines via explicit inset boxes)
{
  console.log('\nProcessing madara_sheet_crouch_jump_1797683407016.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'madara_sheet_crouch_jump_1797683407016.jpg')), { useTArray: true });
  const W = decoded.width, H = decoded.height;
  const cw = Math.floor(W / 3), ch = Math.floor(H / 2);
  const padX = 12, padY = 12;
  const gridPoses = [
    ['crouch', 0, 0],
    ['crouch_punch', 1, 0],
    ['crouch_kick', 2, 0],
    ['jump', 0, 1],
    ['jump_punch', 1, 1],
    ['jump_kick', 2, 1],
  ];
  const raws = {};
  for (const [pose, col, row] of gridPoses) {
    const box = {
      x0: col * cw + padX,
      x1: (col + 1) * cw - padX,
      y0: row * ch + padY,
      y1: (row + 1) * ch - padY,
    };
    raws[pose] = extractRawSprite(decoded.data, W, box, true);
  }
  const sheetScale = 166 / raws.jump.h;
  for (const [pose] of gridPoses) {
    const res = finalizeSprite(raws[pose], sheetScale, 'core');
    fs.writeFileSync(path.join(MADARA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    madaraManifest[pose] = { src: `./assets/sprites/madara/${pose}.png`, w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
    console.log(`  Saved madara/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 4. Attacks sheet (keepLargest drops the tiny floating meteor fragment above heavy_punch cleanly!)
{
  console.log('\nProcessing madara_sheet_attacks_1797683408412.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'madara_sheet_attacks_1797683408412.jpg')), { useTArray: true });
  const W = decoded.width, H = decoded.height;
  const mask = buildMask(decoded);
  const splitY = findRowSplit(mask, W, H);
  const topBoxes = segmentRowBand(mask, W, 4, splitY - 6, 3);
  const botBoxes = segmentRowBand(mask, W, splitY + 6, H - 4, 3);
  const topPoses = ['guard', 'crouch_guard', 'hit'];
  const botPoses = ['light_punch', 'heavy_punch', 'light_kick'];
  const raws = {};
  topPoses.forEach((p, i) => { raws[p] = extractRawSprite(decoded.data, W, topBoxes[i], true); });
  botPoses.forEach((p, i) => { raws[p] = extractRawSprite(decoded.data, W, botBoxes[i], true); });
  const sheetScale = TARGET_STANDING_H / raws.guard.h;
  for (const pose of [...topPoses, ...botPoses]) {
    const res = finalizeSprite(raws[pose], sheetScale, 'core');
    fs.writeFileSync(path.join(MADARA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    madaraManifest[pose] = { src: `./assets/sprites/madara/${pose}.png`, w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
    console.log(`  Saved madara/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 5. Specials sheet (clean proportional boxes around green borders!)
{
  console.log('\nProcessing madara_sheet_specials_1797683409308.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'madara_sheet_specials_1797683409308.jpg')), { useTArray: true });
  const W = decoded.width, H = decoded.height;
  const boxes = {
    idle_2: { x0: 8, x1: Math.floor(W * 0.255), y0: 8, y1: Math.floor(H * 0.49) },
    heavy_kick: { x0: Math.floor(W * 0.27), x1: Math.floor(W * 0.655), y0: 8, y1: Math.floor(H * 0.49) },
    special_1: { x0: Math.floor(W * 0.67), x1: W - 8, y0: 8, y1: Math.floor(H * 0.49) },
    special_2: { x0: 8, x1: Math.floor(W * 0.255), y0: Math.floor(H * 0.51), y1: H - 8 },
    ko: { x0: Math.floor(W * 0.27), x1: Math.floor(W * 0.745), y0: Math.floor(H * 0.70), y1: H - 8 },
    victory: { x0: Math.floor(W * 0.76), x1: W - 8, y0: Math.floor(H * 0.51), y1: H - 8 },
  };
  const raws = {};
  for (const [k, box] of Object.entries(boxes)) {
    raws[k] = extractRawSprite(decoded.data, W, box, k !== 'special_2');
  }
  const sheetScale = TARGET_STANDING_H / raws.idle_2.h;

  for (const pose of Object.keys(boxes)) {
    const scale =
      pose === 'special_1'
        ? 256 / raws[pose].w
        : pose === 'victory'
          ? TARGET_STANDING_H / raws[pose].h
          : sheetScale;
    const mode = pose === 'special_1' || pose === 'ko' ? 'center' : 'core';
    const res = finalizeSprite(raws[pose], scale, mode);
    fs.writeFileSync(path.join(MADARA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    madaraManifest[pose] = { src: `./assets/sprites/madara/${pose}.png`, w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
    console.log(`  Saved madara/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 6. Perfect Blue Susanoo idle & slash VFX sprites!
for (const [name, file, targetH] of [
  ['madara_susanoo', 'madara_susanoo_1797683410367.jpg', 286],
  ['madara_susanoo_slash', 'madara_susanoo_slash_1797683449072.jpg', 292],
  ['madara_juubi', 'madara_juubi_1797683410858.jpg', 274],
]) {
  console.log(`\nProcessing ${file}...`);
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, file)), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const res = finalizeSprite(raw, targetH / raw.h, 'center');
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(res.png));
  vfxManifest[name] = { src: `./assets/sprites/vfx/${name}.png`, w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
  console.log(`  Saved vfx/${name}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 7. Flaming Tengai Shinsei Meteor projectile sprite!
{
  console.log('\nProcessing madara_meteor_1797683418251.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'madara_meteor_1797683418251.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, false);
  const res = finalizeSprite(raw, 178 / raw.w, 'center');
  fs.writeFileSync(path.join(VFX_DIR, 'madara_meteor.png'), PNG.sync.write(res.png));
  vfxManifest.madara_meteor = { src: './assets/sprites/vfx/madara_meteor.png', w: res.w, h: res.h, anchorX: res.anchorX, footY: res.footY };
  console.log(`  Saved vfx/madara_meteor.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

manifest.madara = madaraManifest;
manifest.vfx = vfxManifest;
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log('\n✅ Updated manifest.json with all 25 Madara Uchiha sprites, Susanoo, Susanoo Slash, Juubi (10-Tails), and Meteor!');
