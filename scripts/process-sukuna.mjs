import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR = process.cwd();
const IMAGES_DIR = path.join(PROJECT_DIR, 'src', 'assets', 'images');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const SUKUNA_DIR = path.join(SPRITES_DIR, 'sukuna');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const STAGES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'stages');
const MANIFEST_PATH = path.join(SPRITES_DIR, 'manifest.json');

fs.mkdirSync(SUKUNA_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });
fs.mkdirSync(STAGES_DIR, { recursive: true });

// Copy Malevolent Shrine (Fukuma Mizushi) backdrop
const DOMAIN_SRC = path.join(IMAGES_DIR, 'sukuna_domain_bg_1797682308162.jpg');
const DOMAIN_DST = path.join(STAGES_DIR, 'fukuma_mizushi.jpg');
fs.copyFileSync(DOMAIN_SRC, DOMAIN_DST);
console.log('Copied Fukuma Mizushi backdrop -> public/assets/stages/fukuma_mizushi.jpg');

// Pure bright lime-green chroma-key (preserves Sukuna's pink hair, mutated mask, black haori, hakama, orange-gold fire arrow!)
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

function removeBlackGridLines(decoded) {
  const { width: W, height: H, data } = decoded;
  const out = new Uint8Array(data);

  // ONLY remove unbroken thin lines spanning >90% of the entire sheet width/height
  const isDarkPx = (x, y) => {
    const i = (y * W + x) * 4;
    const r = out[i], g = out[i + 1], b = out[i + 2];
    return r < 45 && g < 60 && b < 45;
  };

  const colsToClear = new Set();
  for (let x = 0; x < W; x++) {
    let cnt = 0;
    for (let y = 0; y < H; y++) {
      if (isDarkPx(x, y)) cnt++;
    }
    if (cnt > H * 0.9) {
      for (let dx = -3; dx <= 3; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < W) colsToClear.add(nx);
      }
    }
  }

  const rowsToClear = new Set();
  for (let y = 0; y < H; y++) {
    let cnt = 0;
    for (let x = 0; x < W; x++) {
      if (isDarkPx(x, y)) cnt++;
    }
    if (cnt > W * 0.9) {
      for (let dy = -3; dy <= 3; dy++) {
        const ny = y + dy;
        if (ny >= 0 && ny < H) rowsToClear.add(ny);
      }
    }
  }

  for (const x of colsToClear) {
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      out[i] = 0;
      out[i + 1] = 255;
      out[i + 2] = 0;
    }
  }
  for (const y of rowsToClear) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      out[i] = 0;
      out[i + 1] = 255;
      out[i + 2] = 0;
    }
  }

  return { width: W, height: H, data: out };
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

  // Two-pass green edge fringe cleanup & despill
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

  if (keepLargest) {
    keepLargestComponent(rgba, cellW, cellH);
  }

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

const TARGET_STANDING_H = 198;
const sukunaManifest = {};
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const vfxManifest = manifest.vfx || {};

// 1. idle_1 from sukuna_ref
{
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'sukuna_ref_1797682306606.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const res = finalizeSprite(raw, TARGET_STANDING_H / raw.h, 'core');
  fs.writeFileSync(path.join(SUKUNA_DIR, 'idle_1.png'), PNG.sync.write(res.png));
  sukunaManifest.idle_1 = {
    src: './assets/sprites/sukuna/idle_1.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved sukuna/idle_1.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 2. Walk cycle from sukuna_sheet_walk (also export cell 6 sprint as vfx/sukuna_sprint.png for Black Flash rush!)
{
  console.log('\nProcessing sukuna_sheet_walk_1797682305150.jpg...');
  const rawDecoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'sukuna_sheet_walk_1797682305150.jpg')), { useTArray: true });
  const cleaned = removeBlackGridLines(rawDecoded);
  const mask = buildMask(cleaned);
  const splitY = findRowSplit(mask, cleaned.width, cleaned.height);
  const topBoxes = segmentRowBand(mask, cleaned.width, 4, splitY - 6, 3);
  const botBoxes = segmentRowBand(mask, cleaned.width, splitY + 6, cleaned.height - 4, 3);

  const rawTop = topBoxes.map((b) => extractRawSprite(cleaned.data, cleaned.width, b, true));
  const rawBot = botBoxes.map((b) => extractRawSprite(cleaned.data, cleaned.width, b, true));

  // Use crisp upright cells: [wideA, passA, midA, wideB, passB, midA] so walk stays upright and menacing!
  // Save bot[2] (cell 6 forward sprint) as vfx/sukuna_sprint.png for the Black Flash grab lunge!
  const walkSequence = [
    ['walk_1', rawTop[0]],
    ['walk_2', rawTop[1]],
    ['walk_3', rawTop[2]],
    ['walk_4', rawBot[0]],
    ['walk_5', rawBot[1]],
    ['walk_6', rawTop[2]],
  ];

  for (const [pose, raw] of walkSequence) {
    const res = finalizeSprite(raw, TARGET_STANDING_H / raw.h, 'head');
    fs.writeFileSync(path.join(SUKUNA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    sukunaManifest[pose] = {
      src: `./assets/sprites/sukuna/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved sukuna/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }

  // Export Black Flash sprint pose
  const sprintRaw = rawBot[2];
  const sprintRes = finalizeSprite(sprintRaw, (TARGET_STANDING_H - 6) / sprintRaw.h, 'core');
  fs.writeFileSync(path.join(VFX_DIR, 'sukuna_sprint.png'), PNG.sync.write(sprintRes.png));
  vfxManifest.sukuna_sprint = {
    src: './assets/sprites/vfx/sukuna_sprint.png',
    w: sprintRes.w,
    h: sprintRes.h,
    anchorX: sprintRes.anchorX,
    footY: sprintRes.footY,
  };
  console.log(`  Saved vfx/sukuna_sprint.png (${sprintRes.w}x${sprintRes.h}, anchorX=${sprintRes.anchorX})`);
}

// 3. Slice crouch/jump and attacks sheets
const standardSheets = [
  {
    file: 'sukuna_sheet_crouch_jump_1797682305621.jpg',
    topPoses: ['crouch', 'crouch_punch', 'crouch_kick'],
    botPoses: ['jump', 'jump_punch', 'jump_kick'],
    refPose: 'jump',
    refHeight: 178,
    anchorModes: { default: 'core', crouch_punch: 'core', crouch_kick: 'core', jump: 'core', jump_punch: 'core', jump_kick: 'core' },
  },
  {
    file: 'sukuna_sheet_attacks_1797682306100.jpg',
    topPoses: ['guard', 'crouch_guard', 'hit'],
    botPoses: ['light_punch', 'heavy_punch', 'light_kick'],
    refPose: 'guard',
    refHeight: TARGET_STANDING_H,
    anchorModes: { default: 'head', guard: 'core', crouch_guard: 'core', hit: 'core', light_punch: 'head', heavy_punch: 'core', light_kick: 'head' },
  },
];

for (const cfg of standardSheets) {
  console.log(`\nProcessing ${cfg.file}...`);
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, cfg.file)), { useTArray: true });
  const mask = buildMask(decoded);
  const splitY = findRowSplit(mask, decoded.width, decoded.height);
  const topBoxes = segmentRowBand(mask, decoded.width, 4, splitY - 6, 3);
  const botBoxes = segmentRowBand(mask, decoded.width, splitY + 6, decoded.height - 4, 3);

  const raws = {};
  cfg.topPoses.forEach((pose, i) => {
    raws[pose] = extractRawSprite(decoded.data, decoded.width, topBoxes[i], true);
  });
  cfg.botPoses.forEach((pose, i) => {
    raws[pose] = extractRawSprite(decoded.data, decoded.width, botBoxes[i], true);
  });

  const sheetScale = cfg.refHeight / raws[cfg.refPose].h;
  for (const pose of [...cfg.topPoses, ...cfg.botPoses]) {
    const raw = raws[pose];
    const mode = cfg.anchorModes[pose] ?? cfg.anchorModes.default;
    const res = finalizeSprite(raw, sheetScale, mode);
    fs.writeFileSync(path.join(SUKUNA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    sukunaManifest[pose] = {
      src: `./assets/sprites/sukuna/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved sukuna/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 4. Slice sukuna_sheet_specials with exact clean boxes (portrait in top-right is tall!)
{
  console.log('\nProcessing sukuna_sheet_specials_1797682309806.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'sukuna_sheet_specials_1797682309806.jpg')), { useTArray: true });
  const W = decoded.width, H = decoded.height;
  const boxes = {
    idle_2: { x0: 0, x1: Math.floor(W * 0.23), y0: 0, y1: Math.floor(H * 0.52) },
    heavy_kick: { x0: Math.floor(W * 0.23), x1: Math.floor(W * 0.66), y0: 0, y1: Math.floor(H * 0.52) },
    special_1: { x0: Math.floor(W * 0.66), x1: W, y0: 0, y1: Math.floor(H * 0.50) },
    special_2: { x0: 0, x1: Math.floor(W * 0.35), y0: Math.floor(H * 0.52), y1: H },
    ko: { x0: Math.floor(W * 0.32), x1: Math.floor(W * 0.72), y0: Math.floor(H * 0.68), y1: H },
    victory: { x0: Math.floor(W * 0.72), x1: W, y0: Math.floor(H * 0.50), y1: H },
  };

  const raws = {};
  for (const [pose, box] of Object.entries(boxes)) {
    raws[pose] = extractRawSprite(decoded.data, W, box, true);
  }
  const sheetScale = TARGET_STANDING_H / raws.idle_2.h;

  for (const pose of Object.keys(boxes)) {
    const raw = raws[pose];
    const poseScale =
      pose === 'special_1'
        ? 256 / raw.w
        : pose === 'victory'
          ? TARGET_STANDING_H / raw.h
          : sheetScale;
    const mode = pose === 'special_1' || pose === 'ko' ? 'center' : pose === 'special_2' ? 'core' : 'head';
    const res = finalizeSprite(raw, poseScale, mode);
    fs.writeFileSync(path.join(SUKUNA_DIR, `${pose}.png`), PNG.sync.write(res.png));
    sukunaManifest[pose] = {
      src: `./assets/sprites/sukuna/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved sukuna/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 5. Dedicated Malevolent Shrine bone/skull throne sprite -> vfx/sukuna_throne.png
{
  console.log('\nProcessing sukuna_throne_clean_1797682823524.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'sukuna_throne_clean_1797682823524.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const res = finalizeSprite(raw, 265 / raw.h, 'center');
  fs.writeFileSync(path.join(VFX_DIR, 'sukuna_throne.png'), PNG.sync.write(res.png));
  vfxManifest.sukuna_throne = {
    src: './assets/sprites/vfx/sukuna_throne.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`  Saved vfx/sukuna_throne.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 6. Dedicated Fire Arrow (Fūga) projectile sprite -> vfx/fire_arrow.png
{
  console.log('\nProcessing sukuna_fire_arrow_1797682309066.jpg...');
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'sukuna_fire_arrow_1797682309066.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, false);
  const res = finalizeSprite(raw, 184 / raw.w, 'center');
  fs.writeFileSync(path.join(VFX_DIR, 'fire_arrow.png'), PNG.sync.write(res.png));
  vfxManifest.fire_arrow = {
    src: './assets/sprites/vfx/fire_arrow.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`  Saved vfx/fire_arrow.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

manifest.sukuna = sukunaManifest;
manifest.vfx = vfxManifest;
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log('\n✅ Updated manifest.json with all 25 Sukuna sprites, throne, sprint, fire arrow, and Fukuma Mizushi backdrop!');
