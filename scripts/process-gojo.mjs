import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR = process.cwd();
const IMAGES_DIR = path.join(PROJECT_DIR, 'src', 'assets', 'images');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const GOJO_DIR = path.join(SPRITES_DIR, 'gojo');
const STAGES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'stages');
const MANIFEST_PATH = path.join(SPRITES_DIR, 'manifest.json');

fs.mkdirSync(GOJO_DIR, { recursive: true });
fs.mkdirSync(STAGES_DIR, { recursive: true });

// Copy Infinite Void (Muryo Kusho) backdrop directly into public/assets/stages/
const DOMAIN_SRC = path.join(IMAGES_DIR, 'gojo_domain_bg_1797681315822.jpg');
const DOMAIN_DST = path.join(STAGES_DIR, 'muryo_kusho.jpg');
fs.copyFileSync(DOMAIN_SRC, DOMAIN_DST);
console.log('Copied Muryo Kusho backdrop -> public/assets/stages/muryo_kusho.jpg');

// Pure bright lime-green chroma-key (100% preserves Gojo's white hair, glowing cyan eyes, dark navy uniform & Limitless blue shimmer!)
function isGreenBg(r, g, b) {
  const gr = g - r;
  const gb = g - b;
  if (g > 150 && gr > 55 && gb > 55) return true;
  if (g > 110 && r < 95 && b < 95 && gr > 42 && gb > 42) return true;
  if (g > 80 && r < 55 && b < 55 && gr > 38 && gb > 38) return true;
  return false;
}

function isGreenFringe(r, g, b) {
  const gr = g - r;
  const gb = g - b;
  return g > 70 && gr > 22 && gb > 22;
}

function removeGridLines(decoded) {
  const { width: W, height: H, data } = decoded;
  const out = new Uint8Array(data);

  // Detect ONLY genuine unbroken full-height/full-width green-tinted grid divider lines
  // (Gojo's dark navy jacket has r~b >= g, so it will NEVER match!)
  const isGridPx = (x, y) => {
    const i = (y * W + x) * 4;
    const r = out[i], g = out[i + 1], b = out[i + 2];
    return g > r + 18 && g > b + 18 && g < 155;
  };

  const colsToClear = new Set();
  for (let x = 0; x < W; x++) {
    let dark = 0;
    for (let y = 0; y < H; y++) {
      if (isGridPx(x, y)) dark++;
    }
    if (dark > H * 0.85) {
      for (let dx = -3; dx <= 3; dx++) {
        const nx = x + dx;
        if (nx >= 0 && nx < W) colsToClear.add(nx);
      }
    }
  }

  const rowsToClear = new Set();
  for (let y = 0; y < H; y++) {
    let dark = 0;
    for (let x = 0; x < W; x++) {
      if (isGridPx(x, y)) dark++;
    }
    if (dark > W * 0.85) {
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
  const startY = Math.floor(H * 0.4);
  const endY = Math.floor(H * 0.6);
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
            if (2 * g - r - b > 48) {
              toClear.push(idx);
            } else {
              rgba[idx + 1] = Math.min(g, Math.max(r, b));
            }
          } else if (g > Math.max(r, b) + 10 && r < 110 && b < 110) {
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
    const topY = anchorMode === 'head_torso' ? Math.floor(outH * 0.14) : Math.floor(outH * 0.18);
    const botY = anchorMode === 'head_torso' ? Math.floor(outH * 0.62) : Math.floor(outH * 0.85);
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
const gojoManifest = {};

// 1. idle_1 from gojo_ref
{
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'gojo_ref_1797681311788.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const scale = TARGET_STANDING_H / raw.h;
  const res = finalizeSprite(raw, scale, 'head');
  fs.writeFileSync(path.join(GOJO_DIR, 'idle_1.png'), PNG.sync.write(res.png));
  gojoManifest.idle_1 = {
    src: './assets/sprites/gojo/idle_1.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved gojo/idle_1.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 2. Walk cycle from gojo_sheet_walk — use clean upright cells [top-left, top-right, bottom-left, bottom-right]
//    (skipping the crouched middle cells so Gojo walks tall, confident, and smooth!)
//    Mapped onto 4 crisp alternating poses (walk_1..walk_4) + clean mirrors/copies for manifest contract (walk_5, walk_6)
//    and renderer uses 4-frame loop for Gojo so timing is 100% symmetric!
{
  console.log('\nProcessing gojo_sheet_walk_1797681311729.jpg...');
  const rawDecoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'gojo_sheet_walk_1797681311729.jpg')), { useTArray: true });
  const cleaned = removeGridLines(rawDecoded);
  const mask = buildMask(cleaned);
  const splitY = findRowSplit(mask, cleaned.width, cleaned.height);
  const cw = Math.floor(cleaned.width / 3);
  const trim = (x0, x1, y0, y1) => ({
    x0: x0 + 8,
    x1: x1 - 8,
    y0: y0 + 6,
    y1: y1 - 6,
  });

  const wideA = extractRawSprite(cleaned.data, cleaned.width, trim(0, cw, 0, splitY), true);
  const passA = extractRawSprite(cleaned.data, cleaned.width, trim(cw * 2, cleaned.width, 0, splitY), true);
  const wideB = extractRawSprite(cleaned.data, cleaned.width, trim(0, cw, splitY, cleaned.height), true);
  const passB = extractRawSprite(cleaned.data, cleaned.width, trim(cw * 2, cleaned.width, splitY, cleaned.height), true);

  const walkMap = [
    ['walk_1', wideA],
    ['walk_2', passA],
    ['walk_3', wideB],
    ['walk_4', passB],
    ['walk_5', wideA],
    ['walk_6', passA],
  ];

  for (const [pose, raw] of walkMap) {
    const scale = TARGET_STANDING_H / raw.h;
    const res = finalizeSprite(raw, scale, 'head');
    fs.writeFileSync(path.join(GOJO_DIR, `${pose}.png`), PNG.sync.write(res.png));
    gojoManifest[pose] = {
      src: `./assets/sprites/gojo/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved gojo/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 3. Slice remaining 3 Gojo sheets
const sheetConfigs = [
  {
    file: 'gojo_sheet_crouch_jump_1797681316611.jpg',
    topPoses: ['crouch', 'crouch_punch', 'crouch_kick'],
    botPoses: ['jump', 'jump_punch', 'jump_kick'],
    refPose: 'jump',
    refHeight: 176,
    useGridClear: false,
    anchorModes: { default: 'head', crouch: 'core', crouch_punch: 'head', crouch_kick: 'head', jump: 'core', jump_punch: 'head', jump_kick: 'head' },
  },
  {
    file: 'gojo_sheet_attacks_1797681314915.jpg',
    topPoses: ['guard', 'crouch_guard', 'hit'],
    botPoses: ['light_punch', 'heavy_punch', 'light_kick'],
    refPose: 'guard',
    refHeight: 196,
    useGridClear: false,
    anchorModes: { default: 'head', guard: 'core', crouch_guard: 'core', hit: 'core', light_punch: 'head', heavy_punch: 'head', light_kick: 'head' },
  },
  {
    file: 'gojo_sheet_specials_1797681315339.jpg',
    topPoses: ['idle_2', 'heavy_kick', 'special_1'],
    botPoses: ['special_2', 'ko', 'victory'],
    refPose: 'idle_2',
    refHeight: 196,
    useGridClear: true,
    anchorModes: { default: 'head', idle_2: 'head', heavy_kick: 'head', special_1: 'center', special_2: 'head', ko: 'center', victory: 'head' },
  },
];

for (const cfg of sheetConfigs) {
  console.log(`\nProcessing ${cfg.file}...`);
  const rawDecoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, cfg.file)), { useTArray: true });
  const decoded = cfg.useGridClear ? removeGridLines(rawDecoded) : rawDecoded;
  const mask = buildMask(decoded);
  const splitY = cfg.useGridClear ? Math.floor(decoded.height / 2) : findRowSplit(mask, decoded.width, decoded.height);

  // Detect actual segment bounds via mask projection when grid-cleared (grid lines aren't always exact 1/3!)
  const topBoxes = segmentRowBand(mask, decoded.width, 4, splitY - 6, 3);
  const botBoxes = segmentRowBand(mask, decoded.width, splitY + 6, decoded.height - 4, 3);

  const raws = {};
  cfg.topPoses.forEach((pose, i) => {
    raws[pose] = extractRawSprite(decoded.data, decoded.width, topBoxes[i], true);
  });
  cfg.botPoses.forEach((pose, i) => {
    raws[pose] = extractRawSprite(decoded.data, decoded.width, botBoxes[i], true);
  });

  const refRaw = raws[cfg.refPose];
  const sheetScale = cfg.refHeight / refRaw.h;
  console.log(`  splitY=${splitY}, refPose=${cfg.refPose}(rawH=${refRaw.h}), sheetScale=${sheetScale.toFixed(4)}`);

  for (const pose of [...cfg.topPoses, ...cfg.botPoses]) {
    const raw = raws[pose];
    if (!raw) {
      console.error(`  ERROR: Failed to extract ${pose}!`);
      continue;
    }
    // Scale special_1 portrait cleanly to 240px wide for crisp anime Domain cut-in banner!
    const poseScale = pose === 'special_1' ? 240 / raw.w : pose === 'special_2' ? TARGET_STANDING_H / raw.h : sheetScale;
    const mode = cfg.anchorModes[pose] ?? cfg.anchorModes.default;
    const res = finalizeSprite(raw, poseScale, mode);
    fs.writeFileSync(path.join(GOJO_DIR, `${pose}.png`), PNG.sync.write(res.png));
    gojoManifest[pose] = {
      src: `./assets/sprites/gojo/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved gojo/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX}, mode=${mode})`);
  }
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
manifest.gojo = gojoManifest;
fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log('\n✅ Updated manifest.json with all 25 Satoru Gojo sprites + Muryo Kusho backdrop!');
