import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR = process.cwd();
const IMAGES_DIR = path.join(PROJECT_DIR, 'src', 'assets', 'images');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const JOTARO_DIR = path.join(SPRITES_DIR, 'jotaro');
const STAND_DIR = path.join(SPRITES_DIR, 'star_platinum');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const MANIFEST_PATH = path.join(SPRITES_DIR, 'manifest.json');

fs.mkdirSync(JOTARO_DIR, { recursive: true });
fs.mkdirSync(STAND_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// Safe magenta chroma-key (requires high BOTH red and blue so indigo-blue Star Platinum & navy coat are 100% preserved!)
function isMagentaBg(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  if (r > 165 && b > 165 && g < 135 && rg > 55 && bg > 55) return true;
  if (r > 125 && b > 125 && g < 85 && rg > 50 && bg > 50 && Math.abs(r - b) < 60) return true;
  if (r > 100 && b > 100 && g < 55 && rg > 48 && bg > 48 && Math.abs(r - b) < 55) return true;
  return false;
}

function isMagentaFringe(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  return rg > 26 && bg > 26 && Math.abs(r - b) < 65 && r > 80 && b > 80;
}

function removeGridLines(decoded) {
  const { width: W, height: H, data } = decoded;
  const out = new Uint8Array(data);

  const isDark = (x, y) => {
    const i = (y * W + x) * 4;
    return out[i] < 45 && out[i + 1] < 45 && out[i + 2] < 45;
  };

  const colsToClear = new Set();
  for (let x = 0; x < W; x++) {
    let dark = 0;
    for (let y = 0; y < H; y++) {
      if (isDark(x, y)) dark++;
    }
    if (dark > H * 0.72) {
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
      if (isDark(x, y)) dark++;
    }
    if (dark > W * 0.72) {
      for (let dy = -4; dy <= 4; dy++) {
        const ny = y + dy;
        if (ny >= 0 && ny < H) rowsToClear.add(ny);
      }
    }
  }

  for (const x of colsToClear) {
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      out[i] = 255;
      out[i + 1] = 0;
      out[i + 2] = 255;
    }
  }
  for (const y of rowsToClear) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      out[i] = 255;
      out[i + 1] = 0;
      out[i + 2] = 255;
    }
  }

  return { width: W, height: H, data: out };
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
            if (r + b - 2 * g > 85) {
              toClear.push(idx);
            } else {
              rgba[idx] = Math.min(r, g + 14);
              rgba[idx + 2] = Math.min(b, g + 30);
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
  } else if (anchorMode === 'head') {
    const capBotY = Math.max(1, Math.floor(outH * 0.18));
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

const TARGET_STANDING_H = 196;
const jotaroManifest = {};

// 1. idle_1 from jotaro_ref
{
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'jotaro_ref_1797680376114.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const scale = TARGET_STANDING_H / raw.h;
  const res = finalizeSprite(raw, scale, 'core');
  fs.writeFileSync(path.join(JOTARO_DIR, 'idle_1.png'), PNG.sync.write(res.png));
  jotaroManifest.idle_1 = {
    src: './assets/sprites/jotaro/idle_1.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved jotaro/idle_1.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 2a. Process 6 distinct individual Jotaro walk cycle frames (shared scale = locked head size + natural vertical bob!)
{
  const walkSources = [
    { pose: 'walk_1', file: 'jotaro_walk_f1_1797681025949.jpg' }, // Wide Contact Stride A (arms opposite, heel strike)
    { pose: 'walk_2', file: 'jotaro_walk_f2_1797681026633.jpg' }, // Down / Weight Transfer A
    { pose: 'walk_3', file: 'jotaro_walk_f3_1797681027434.jpg' }, // Lifting / Closing Pass A
    { pose: 'walk_4', file: 'jotaro_walk_f6_1797681028781.jpg' }, // Tight Vertical Crossing Pass (tallest)
    { pose: 'walk_5', file: 'jotaro_walk_f4_1797681028223.jpg' }, // Wide Contact Stride B (both fists pumping)
    { pose: 'walk_6', file: 'jotaro_walk_f5_1797681028741.jpg' }, // Down / Weight Transfer B
  ];
  console.log('\nProcessing 6 distinct individual Jotaro walk frames...');
  const walkRaws = {};
  let maxRawH = 0;
  for (const ws of walkSources) {
    const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, ws.file)), { useTArray: true });
    const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
    if (!raw) {
      throw new Error(`Failed to extract ${ws.pose} from ${ws.file}`);
    }
    walkRaws[ws.pose] = raw;
    if (raw.h > maxRawH) maxRawH = raw.h;
  }

  // Normalize every walk frame to 195px tall so cap/head height stays laser-level (zero 5px pop on walk_5!)
  const TARGET_WALK_H = 195;
  for (const ws of walkSources) {
    const raw = walkRaws[ws.pose];
    const frameScale = TARGET_WALK_H / raw.h;
    const res = finalizeSprite(raw, frameScale, 'head');
    fs.writeFileSync(path.join(JOTARO_DIR, `${ws.pose}.png`), PNG.sync.write(res.png));
    jotaroManifest[ws.pose] = {
      src: `./assets/sprites/jotaro/${ws.pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved jotaro/${ws.pose}.png (${res.w}x${res.h}, raw=${raw.w}x${raw.h}, anchorX=${res.anchorX})`);
  }
}

// 2b. Slice remaining 3 Jotaro sprite sheets
const sheetConfigs = [
  {
    file: 'jotaro_sheet_crouch_jump_1797680378291.jpg',
    topPoses: ['crouch', 'crouch_punch', 'crouch_kick'],
    botPoses: ['jump', 'jump_punch', 'jump_kick'],
    refPose: 'jump',
    refHeight: 176,
    anchorModes: { default: 'core', crouch_kick: 'head_torso', jump_kick: 'head_torso', crouch_punch: 'head_torso' },
  },
  {
    file: 'jotaro_sheet_attacks_1797680378715.jpg',
    topPoses: ['guard', 'crouch_guard', 'hit'],
    botPoses: ['light_punch', 'heavy_punch', 'light_kick'],
    refPose: 'guard',
    refHeight: 196,
    anchorModes: { default: 'core', light_punch: 'head_torso', heavy_punch: 'head_torso', light_kick: 'head_torso' },
  },
  {
    file: 'jotaro_sheet_specials_1797680379447.jpg',
    topPoses: ['idle_2', 'heavy_kick', 'special_1'],
    botPoses: ['special_2', 'ko', 'victory'],
    refPose: 'idle_2',
    refHeight: 196,
    anchorModes: { default: 'core', heavy_kick: 'head_torso', special_1: 'core', special_2: 'head_torso', ko: 'center' },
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
    const mode = cfg.anchorModes[pose] ?? cfg.anchorModes.default;
    const res = finalizeSprite(raw, sheetScale, mode);
    fs.writeFileSync(path.join(JOTARO_DIR, `${pose}.png`), PNG.sync.write(res.png));
    jotaroManifest[pose] = {
      src: `./assets/sprites/jotaro/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved jotaro/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX}, mode=${mode})`);
  }
}

// 3. Slice Star Platinum Stand sheet (remove black divider grid lines strictly!)
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
manifest.jotaro = jotaroManifest;
manifest.vfx = manifest.vfx || {};

{
  console.log('\nProcessing star_platinum_sheet_1797680381336.jpg...');
  const rawDecoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'star_platinum_sheet_1797680381336.jpg')), { useTArray: true });
  const cleaned = removeGridLines(rawDecoded);
  const mask = buildMask(cleaned);
  const splitY = findRowSplit(mask, cleaned.width, cleaned.height);
  const topBoxes = segmentRowBand(mask, cleaned.width, 0, splitY, 3);
  const botBoxes = segmentRowBand(mask, cleaned.width, splitY, cleaned.height, 3);

  const standTop = ['stand_idle', 'stand_punch', 'stand_upper'];
  const standBot = ['stand_kick', 'stand_ora_1', 'stand_ora_2'];
  const trimCell = (box) => ({
    x0: Math.min(box.x1 - 1, box.x0 + 6),
    x1: Math.max(box.x0 + 1, box.x1 - 6),
    y0: Math.min(box.y1 - 1, box.y0 + 6),
    y1: Math.max(box.y0 + 1, box.y1 - 6),
  });
  const raws = {};
  standTop.forEach((name, i) => {
    raws[name] = extractRawSprite(cleaned.data, cleaned.width, trimCell(topBoxes[i]), true);
  });
  standBot.forEach((name, i) => {
    const keepLargest = name === 'stand_kick';
    raws[name] = extractRawSprite(cleaned.data, cleaned.width, trimCell(botBoxes[i]), keepLargest);
  });

  const standScale = 204 / raws.stand_idle.h;
  console.log(`  splitY=${splitY}, stand_idle(rawH=${raws.stand_idle.h}), standScale=${standScale.toFixed(4)}`);

  for (const name of [...standTop, ...standBot]) {
    const raw = raws[name];
    if (!raw) {
      console.error(`  ERROR: Failed to extract ${name}!`);
      continue;
    }
    const mode = name === 'stand_idle' ? 'core' : 'head_torso';
    const res = finalizeSprite(raw, standScale, mode);
    fs.writeFileSync(path.join(STAND_DIR, `${name}.png`), PNG.sync.write(res.png));
    manifest.vfx[name] = {
      src: `./assets/sprites/star_platinum/${name}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved star_platinum/${name}.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
  }
}

// 4. Generate crisp 16-bit Star Finger VFX sprites (vfx/star_finger_1..3.png)
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function makeStarFingerFrame(frameIdx) {
  const W = 132;
  const H = 36;
  const scale = 2;
  const png = new PNG({ width: W * scale, height: H * scale });
  const cy = 18;
  const pulse = frameIdx === 1 ? 1 : 0;

  const paint = (x, y, r, g, b, a = 255) => {
    for (let sy = 0; sy < scale; sy++) {
      for (let sx = 0; sx < scale; sx++) {
        setPx(png, x * scale + sx, y * scale + sy, r, g, b, a);
      }
    }
  };

  // Radiant golden-indigo energy sleeve behind the extended twin fingers
  for (let x = 2; x < W - 12; x++) {
    const spread = Math.round(Math.sin((x / W) * Math.PI) * 3) + pulse;
    for (let dy = -9 - spread; dy <= 9 + spread; dy++) {
      const ad = Math.abs(dy);
      if (ad > 6 + spread) {
        if ((x + dy + frameIdx * 3) % 2 === 0) paint(x, cy + dy, 56, 189, 248, 120);
      } else if (ad > 4) {
        paint(x, cy + dy, 99, 102, 241, 165);
      }
    }
  }

  // Sculpted Star Platinum hand base (gold armored cuff on the left)
  for (let y = cy - 8; y <= cy + 8; y++) {
    for (let x = 0; x < 16; x++) {
      const isEdge = y === cy - 8 || y === cy + 8 || x === 0;
      if (isEdge) paint(x, y, 15, 23, 42, 255);
      else if (x < 7) paint(x, y, 250, 204, 21, 255); // Gold gauntlet cuff
      else if (y < cy - 2) paint(x, y, 99, 102, 241, 255); // Indigo fist highlight
      else paint(x, y, 49, 46, 129, 255); // Deep indigo fist shade
    }
  }

  // Elongated index & middle fingers (taper slightly toward glowing sharp tips!)
  const drawFinger = (baseY, tipX, topColor) => {
    for (let x = 16; x <= tipX; x++) {
      const dist = tipX - x;
      const half = dist < 5 ? 1 : 2;
      const isNail = dist < 7;
      for (let dy = -half; dy <= half; dy++) {
        if (Math.abs(dy) === half) {
          paint(x, baseY + dy, 15, 23, 42, 255); // Crisp CPS2 dark outline
        } else if (isNail) {
          paint(x, baseY + dy, 254, 249, 195, 255); // Gleaming golden-white nail tip!
        } else if (dy < 0) {
          paint(x, baseY + dy, ...topColor, 255);
        } else if (dy === 0) {
          paint(x, baseY + dy, 191, 219, 254, 255); // Bright core sheen
        } else {
          paint(x, baseY + dy, 67, 56, 202, 255); // Deep indigo underside
        }
      }
      // Subtle finger knuckle ridge lines
      if (x === 42 || x === 82) {
        paint(x, baseY - 1, 250, 204, 21, 255);
        paint(x, baseY + 1, 30, 27, 75, 255);
      }
    }
    // Rounded glowing fingertip cap
    paint(tipX + 1, baseY, 255, 255, 255, 255);
    paint(tipX + 2, baseY, 254, 240, 138, 220);
  };

  drawFinger(cy - 3, W - 8, [129, 140, 248]); // Upper elongated finger
  drawFinger(cy + 3, W - 11, [99, 102, 241]); // Lower elongated finger

  // Iconic JoJo 4-point star glint bursting at the fingertip!
  const tx = W - 10;
  for (let d = -12; d <= 12; d++) {
    const a = Math.max(60, 255 - Math.abs(d) * 16);
    paint(tx + d, cy - 1, 255, 255, 255, a);
    paint(tx, cy - 1 + d, 254, 240, 138, a);
  }
  for (let d = -6; d <= 6; d++) {
    paint(tx + d, cy - 1 + d, 56, 189, 248, 210);
    paint(tx + d, cy - 1 - d, 56, 189, 248, 210);
  }

  // Sparkling starlight speed flecks along shaft
  const specks = [
    [24 + frameIdx * 8, cy - 12],
    [56 - frameIdx * 5, cy + 12],
    [82 + frameIdx * 6, cy - 13],
    [98 - frameIdx * 7, cy + 11],
  ];
  for (const [sx, sy] of specks) {
    paint(sx, sy, 255, 255, 255, 255);
    paint(sx + 1, sy, 250, 204, 21, 230);
    paint(sx - 1, sy, 56, 189, 248, 200);
  }

  return png;
}

for (let i = 0; i < 3; i++) {
  const name = `star_finger_${i + 1}`;
  const png = makeStarFingerFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: 16,
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log('\n✅ Updated manifest.json with all 25 Jotaro Kujo sprites + 6 Star Platinum Stand sprites + Star Finger VFX!');
