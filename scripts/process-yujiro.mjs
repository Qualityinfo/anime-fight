import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR = process.cwd();
const IMAGES_DIR = path.join(PROJECT_DIR, 'src', 'assets', 'images');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const YUJIRO_DIR = path.join(SPRITES_DIR, 'yujiro');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const MANIFEST_PATH = path.join(SPRITES_DIR, 'manifest.json');

fs.mkdirSync(YUJIRO_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// Strict magenta chroma-key (requires high BOTH red and blue so Yujiro's crimson hair & red eyes are 100% untouched!)
function isMagentaBg(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  if (r > 165 && b > 165 && g < 130 && rg > 55 && bg > 55) return true;
  if (r > 125 && b > 125 && g < 85 && rg > 50 && bg > 50 && Math.abs(r - b) < 60) return true;
  if (r > 100 && b > 100 && g < 55 && rg > 48 && bg > 48 && Math.abs(r - b) < 50) return true;
  return false;
}

function isMagentaFringe(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  return rg > 24 && bg > 24 && Math.abs(r - b) < 65 && r > 80 && b > 80;
}

function findRowSplit(mask, W, H) {
  let bestY = Math.floor(H / 2);
  let bestCount = Infinity;
  const startY = Math.floor(H * 0.36);
  const endY = Math.floor(H * 0.64);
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

  // Two-pass edge magenta fringe cleanup & despill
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
          if (isMagentaFringe(r, g, b)) {
            if (r + b - 2 * g > 80) {
              toClear.push(idx);
            } else {
              // Preserve crimson hair redness while lowering blue tint!
              rgba[idx + 2] = Math.min(b, g + 10);
            }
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

function buildMask(decoded) {
  const { width: W, height: H, data } = decoded;
  const mask = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) {
    const idx = i * 4;
    if (!isMagentaBg(data[idx], data[idx + 1], data[idx + 2])) {
      mask[i] = 1;
    }
  }
  return mask;
}

// Yujiro Hanma is towering and intimidating! (194px standing height -> ~208px rendered at scale 1.07)
const TARGET_STANDING_H = 194;
const yujiroManifest = {};

// 1. idle_1 from yujiro_ref
{
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'yujiro_ref_1797679745814.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const scale = TARGET_STANDING_H / raw.h;
  const res = finalizeSprite(raw, scale, 'core');
  fs.writeFileSync(path.join(YUJIRO_DIR, 'idle_1.png'), PNG.sync.write(res.png));
  yujiroManifest.idle_1 = {
    src: './assets/sprites/yujiro/idle_1.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved yujiro/idle_1.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 2. Slice all 4 sprite sheets
const sheetConfigs = [
  {
    file: 'yujiro_sheet_walk_1797679769697.jpg',
    topPoses: ['walk_1', 'walk_2', 'walk_3'],
    botPoses: ['walk_4', 'walk_5', 'walk_6'],
    refPose: 'walk_2',
    refHeight: 194,
    anchorModes: { default: 'head_torso' },
  },
  {
    file: 'yujiro_sheet_crouch_jump_1797679770591.jpg',
    topPoses: ['crouch', 'crouch_punch', 'crouch_kick'],
    botPoses: ['jump', 'jump_punch', 'jump_kick'],
    refPose: 'jump',
    refHeight: 186,
    anchorModes: { default: 'core', crouch_kick: 'head_torso', jump_kick: 'head_torso' },
  },
  {
    file: 'yujiro_sheet_attacks_1797679773474.jpg',
    topPoses: ['guard', 'crouch_guard', 'hit'],
    botPoses: ['light_punch', 'heavy_punch', 'light_kick'],
    refPose: 'guard',
    refHeight: 194,
    anchorModes: { default: 'core', light_punch: 'head_torso', heavy_punch: 'head_torso', light_kick: 'head_torso' },
  },
  {
    file: 'yujiro_sheet_specials_1797679772900.jpg',
    topPoses: ['idle_2', 'heavy_kick', 'special_1'],
    botPoses: ['special_2', 'ko', 'victory'],
    refPose: 'idle_2',
    refHeight: 194,
    anchorModes: { default: 'core', heavy_kick: 'head_torso', special_1: 'core', special_2: 'head_torso', ko: 'center' },
    keepBottomHalfForKo: true,
  },
];

for (const cfg of sheetConfigs) {
  console.log(`\nProcessing ${cfg.file}...`);
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, cfg.file)), { useTArray: true });
  const mask = buildMask(decoded);
  const splitY = findRowSplit(mask, decoded.width, decoded.height);
  const topBoxes = segmentRowBand(mask, decoded.width, 0, splitY, 3);
  const botBoxes = segmentRowBand(mask, decoded.width, splitY, decoded.height, 3);

  const raws = {};
  cfg.topPoses.forEach((pose, i) => {
    raws[pose] = extractRawSprite(decoded.data, decoded.width, topBoxes[i], true);
  });
  cfg.botPoses.forEach((pose, i) => {
    let box = botBoxes[i];
    // Fix stacked duplicate KO sprite inside bottom-center cell of yujiro_sheet_specials!
    if (pose === 'ko' && cfg.keepBottomHalfForKo) {
      box = { ...box, y0: box.y0 + Math.floor((box.y1 - box.y0) * 0.48) };
    }
    raws[pose] = extractRawSprite(decoded.data, decoded.width, box, true);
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
    const mode = cfg.anchorModes[pose] ?? cfg.anchorModes.default;
    const res = finalizeSprite(raw, sheetScale, mode);
    fs.writeFileSync(path.join(YUJIRO_DIR, `${pose}.png`), PNG.sync.write(res.png));
    yujiroManifest[pose] = {
      src: `./assets/sprites/yujiro/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved yujiro/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX}, mode=${mode})`);
  }
}

// 3. Generate crisp 16-bit Air-Pressure Punch Shockwave VFX (vfx/airwave_1..3.png)
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function makeAirwaveFrame(frameIdx) {
  const W = 46;
  const H = 48;
  const scale = 2;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const cy = 24;
  const wobble = frameIdx * 1.4;

  // Draw two nested pressurized crescent shockwave arcs moving right!
  for (let y = 2; y < H - 2; y++) {
    for (let x = 2; x < W - 2; x++) {
      const dy = y - cy;
      const normY = Math.abs(dy) / 21;
      if (normY > 1) continue;

      // Primary leading curved air-wall arc
      const frontX = 36 - normY * normY * 18 + Math.sin(dy * 0.55 + wobble) * 0.8;
      const distFront = Math.abs(x - frontX);

      // Secondary trailing ripple crescent
      const backX = 21 - normY * normY * 14 + Math.cos(dy * 0.65 + wobble) * 0.9;
      const distBack = Math.abs(x - backX);

      if (distFront < 1.9 * (1 - normY * 0.45)) {
        grid[y][x] = [255, 255, 255, 255]; // Pure white compressed air core
      } else if (distFront < 3.6 * (1 - normY * 0.35)) {
        grid[y][x] = [226, 232, 240, 240]; // Bright silver shockwave
      } else if (distFront < 5.1 * (1 - normY * 0.3)) {
        grid[y][x] = [239, 68, 68, 195]; // Subtle crimson sonic pressure rim
      } else if (distBack < 1.4 * (1 - normY * 0.5)) {
        grid[y][x] = [248, 250, 252, 210];
      } else if (distBack < 2.6 * (1 - normY * 0.4)) {
        grid[y][x] = [148, 163, 184, 150];
      }
    }
  }

  // Horizontal wind-shear slipstream lines trailing behind the blast
  const streaks = [
    [6 + frameIdx * 2, 11, 20],
    [3 + frameIdx, 20, 17],
    [8 - frameIdx, 28, 19],
    [4 + frameIdx * 2, 37, 18],
  ];
  for (const [sx, sy, len] of streaks) {
    for (let x = sx; x < sx + len && x < W - 2; x++) {
      if (!grid[sy][x]) {
        grid[sy][x] = x > sx + len * 0.55 ? [255, 255, 255, 205] : [203, 213, 225, 130];
      }
    }
  }

  const png = new PNG({ width: W * scale, height: H * scale });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const c = grid[y][x];
      if (!c) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          setPx(png, x * scale + sx, y * scale + sy, c[0], c[1], c[2], c[3]);
        }
      }
    }
  }
  return png;
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
manifest.yujiro = yujiroManifest;
manifest.vfx = manifest.vfx || {};

for (let i = 0; i < 3; i++) {
  const name = `airwave_${i + 1}`;
  const png = makeAirwaveFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: Math.round(png.width * 0.72),
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log('\n✅ Updated manifest.json with all 25 Yujiro Hanma sprites + Air-Pressure Shockwave VFX!');
