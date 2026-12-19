import fs from 'node:fs';
import path from 'node:path';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

const PROJECT_DIR = process.cwd();
const IMAGES_DIR = path.join(PROJECT_DIR, 'src', 'assets', 'images');
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const BOLS_DIR = path.join(SPRITES_DIR, 'bolsonaro');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
const MANIFEST_PATH = path.join(SPRITES_DIR, 'manifest.json');

fs.mkdirSync(BOLS_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

// ── Chroma-key helpers (calibrated for #FF00FF magenta without touching blue eyes / yellow sash / white shirt) ──
function isMagentaBg(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  if (r > 165 && b > 165 && g < 135 && rg > 50 && bg > 50) return true;
  if (r > 120 && b > 120 && g < 90 && rg > 48 && bg > 48 && Math.abs(r - b) < 65) return true;
  // Slightly darker compressed JPEG magenta near outlines
  if (r > 95 && b > 95 && g < 60 && rg > 45 && bg > 45 && Math.abs(r - b) < 55) return true;
  return false;
}

function isMagentaFringe(r, g, b) {
  const rg = r - g;
  const bg = b - g;
  return rg > 20 && bg > 20 && Math.abs(r - b) < 75 && r > 65 && b > 65;
}

/**
 * Removes continuous dark grid divider lines spanning nearly the full width/height of a sheet
 * (fixes the thin black 3x2 border lines in bolsonaro_sheet_crouch_jump).
 */
function removeGridLines(decoded) {
  const { width: W, height: H, data } = decoded;
  const isDarkLine = (idx) => {
    const r = data[idx], g = data[idx + 1], b = data[idx + 2];
    return r < 85 && g < 65 && b < 85;
  };

  // Detect true continuous full-width horizontal divider lines (>85% dark across ENTIRE image width)
  const badRows = [];
  for (let y = 0; y < H; y++) {
    let dark = 0;
    for (let x = 0; x < W; x++) {
      if (isDarkLine((y * W + x) * 4)) dark++;
    }
    if (dark > W * 0.85) {
      badRows.push(y);
    }
  }

  // Detect true continuous full-height vertical divider lines (>85% dark across ENTIRE image height)
  const badCols = [];
  for (let x = 0; x < W; x++) {
    let dark = 0;
    for (let y = 0; y < H; y++) {
      if (isDarkLine((y * W + x) * 4)) dark++;
    }
    if (dark > H * 0.85) {
      badCols.push(x);
    }
  }

  // Expand each detected thin divider line by ±1 px to remove JPEG ringing around the divider
  const clearPixel = (x, y) => {
    if (x < 0 || x >= W || y < 0 || y >= H) return;
    const idx = (y * W + x) * 4;
    data[idx] = 255;
    data[idx + 1] = 0;
    data[idx + 2] = 255;
  };

  for (const r of badRows) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let x = 0; x < W; x++) clearPixel(x, r + dy);
    }
  }
  for (const c of badCols) {
    for (let dx = -1; dx <= 1; dx++) {
      for (let y = 0; y < H; y++) clearPixel(c + dx, y);
    }
  }

  if (badRows.length || badCols.length) {
    console.log(`  Cleared grid lines: rows=[${badRows.join(',')}] cols=[${badCols.join(',')}]`);
  }
}

/**
 * Finds the best horizontal split row dividing the top row from the bottom row
 * (the row near the vertical middle with the fewest non-magenta pixels).
 */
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

/**
 * Segments a horizontal band [y0..y1) into exactly `expectedCount` sprite bounding boxes
 * by finding contiguous occupied X-intervals separated by empty magenta columns.
 */
function segmentRowBand(mask, W, y0, y1, expectedCount = 3) {
  const colCounts = new Int32Array(W);
  for (let x = 0; x < W; x++) {
    let c = 0;
    for (let y = y0; y < y1; y++) {
      if (mask[y * W + x]) c++;
    }
    colCounts[x] = c;
  }

  // Build segments of occupied columns (ignore tiny 1-3px noise)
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

  // Merge segments separated by very narrow gaps (< 10px) if we got too many
  // (e.g. a floating pill separated from Bolsonaro's hand — wait: we keep the pill out in connected-component filtering later!)
  while (rawSegs.length > expectedCount) {
    // Merge the pair with the smallest gap between them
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
    console.warn(`  WARNING: Expected ${expectedCount} segments, got ${rawSegs.length}, falling back to equal thirds`);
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

/**
 * Keeps only the largest connected component (removes detached floating pill/specks cleanly).
 */
function keepLargestComponent(rgba, w, h) {
  const visited = new Uint8Array(w * h);
  let bestPixels = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      if (visited[i] || rgba[i * 4 + 3] === 0) continue;
      // BFS
      const queue = [i];
      visited[i] = 1;
      const comp = [];
      while (queue.length > 0) {
        const cur = queue.pop();
        comp.push(cur);
        const cx = cur % w;
        const cy = (cur - cx) / w;
        // 8-connectivity so thin rifle barrels & shoe straps stay attached!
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

/**
 * Extracts, chroma-keys, fringe-cleans, and returns raw cropped RGBA sprite before scaling.
 */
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
            if (r + b - 2 * g > 72) {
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

  // Keep only main character body (removes detached floating pill/stray pixels)
  if (keepLargest) {
    keepLargestComponent(rgba, cellW, cellH);
  }

  // Compute tight bounding box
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

/**
 * Scales a cropped RGBA sprite with nearest-neighbor (crisp pixel art!) and computes
 * an anchorX locked to the character's CORE torso/hips (ignoring skinny protruding limbs,
 * kicks, punches, or the long M16 rifle barrel so there is zero frame-to-frame teleporting!).
 */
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
    // Find dense body columns (>= 32% of sprite height) to exclude M16 barrel, outstretched arm/kick!
    const denseThreshold = Math.max(10, Math.floor(outH * 0.34));
    let sumX = 0, weight = 0;
    const topY = anchorMode === 'head_torso' ? Math.floor(outH * 0.08) : Math.floor(outH * 0.14);
    const botY = anchorMode === 'head_torso' ? Math.floor(outH * 0.58) : Math.floor(outH * 0.85);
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
      // Fallback: full opaque centroid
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

// ── Target standing height (matches Lula's 184-188px height cleanly!) ──
const TARGET_STANDING_H = 186;
const bolsonaroManifest = {};

// 1. Process idle_1 from bolsonaro_ref
{
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, 'bolsonaro_ref_1797678798214.jpg')), { useTArray: true });
  const raw = extractRawSprite(decoded.data, decoded.width, { x0: 0, x1: decoded.width, y0: 0, y1: decoded.height }, true);
  const scale = TARGET_STANDING_H / raw.h;
  const res = finalizeSprite(raw, scale, 'core');
  fs.writeFileSync(path.join(BOLS_DIR, 'idle_1.png'), PNG.sync.write(res.png));
  bolsonaroManifest.idle_1 = {
    src: './assets/sprites/bolsonaro/idle_1.png',
    w: res.w,
    h: res.h,
    anchorX: res.anchorX,
    footY: res.footY,
  };
  console.log(`Saved bolsonaro/idle_1.png (${res.w}x${res.h}, anchorX=${res.anchorX})`);
}

// 2. Process all 4 sheets with per-sheet standing height normalization so scale NEVER drifts!
const sheetConfigs = [
  {
    file: 'bolsonaro_sheet_walk_1797678814912.jpg',
    topPoses: ['walk_1', 'walk_2', 'walk_3'],
    botPoses: ['walk_4', 'walk_5', 'walk_6'],
    refPose: 'walk_1',
    refHeight: 188,
    anchorModes: { default: 'head_torso' },
    clearGrid: false,
  },
  {
    file: 'bolsonaro_sheet_crouch_jump_1797678815334.jpg',
    topPoses: ['crouch', 'crouch_punch', 'crouch_kick'],
    botPoses: ['jump', 'jump_punch', 'jump_kick'],
    refPose: 'jump',
    refHeight: 175,
    anchorModes: { default: 'core', crouch_kick: 'head_torso', jump_kick: 'head_torso' },
    clearGrid: true,
  },
  {
    file: 'bolsonaro_sheet_attacks_v2_1797678840954.jpg',
    topPoses: ['guard', 'crouch_guard', 'hit'],
    botPoses: ['light_punch', 'heavy_punch', 'light_kick'],
    refPose: 'guard',
    refHeight: 184,
    anchorModes: { default: 'core', light_punch: 'head_torso', heavy_punch: 'head_torso', light_kick: 'head_torso' },
    clearGrid: false,
  },
  {
    file: 'bolsonaro_sheet_specials_1797678818045.jpg',
    topPoses: ['idle_2', 'heavy_kick', 'special_1'],
    botPoses: ['special_2', 'ko', 'victory'],
    refPose: 'idle_2',
    refHeight: 185,
    anchorModes: { default: 'core', heavy_kick: 'head_torso', special_1: 'head_torso', special_2: 'head_torso', ko: 'center' },
    clearGrid: false,
  },
];

for (const cfg of sheetConfigs) {
  console.log(`\nProcessing ${cfg.file}...`);
  const decoded = jpeg.decode(fs.readFileSync(path.join(IMAGES_DIR, cfg.file)), { useTArray: true });
  if (cfg.clearGrid) removeGridLines(decoded);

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

  // Compute unified sheet scale from the sheet's reference standing pose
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
    fs.writeFileSync(path.join(BOLS_DIR, `${pose}.png`), PNG.sync.write(res.png));
    bolsonaroManifest[pose] = {
      src: `./assets/sprites/bolsonaro/${pose}.png`,
      w: res.w,
      h: res.h,
      anchorX: res.anchorX,
      footY: res.footY,
    };
    console.log(`  Saved bolsonaro/${pose}.png (${res.w}x${res.h}, anchorX=${res.anchorX}, mode=${mode})`);
  }
}

// ── 3. Generate crisp 16-bit Pixel-Art VFX Sprites (Cloroquina capsule, M16 tracer bullet, Muzzle flash) ──
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function renderGrid(grid, scale = 2) {
  const H = grid.length;
  const W = grid[0].length;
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

function addOutline(grid, outlineColor = [15, 23, 42, 255]) {
  const H = grid.length;
  const W = grid[0].length;
  const out = grid.map((r) => r.slice());
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x]) continue;
      if (grid[y - 1][x] || grid[y + 1][x] || grid[y][x - 1] || grid[y][x + 1]) {
        out[y][x] = outlineColor;
      }
    }
  }
  return out;
}

/**
 * Generates 3 spinning/glowing 16-bit CLOROQUINA medicine capsule frames
 * (classic blue-and-yellow/white capsule with crisp trailing cyan sparkles!)
 */
function makeCloroquinaFrame(frameIdx) {
  const W = 38;
  const H = 22;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const cy = 11;
  const cx = 23;
  const angles = [0, 0.45, -0.45];
  const ang = angles[frameIdx % 3];
  const cos = Math.cos(ang);
  const sin = Math.sin(ang);

  // Speed streaks behind pill
  for (let x = 2 + (frameIdx % 2) * 2; x < 14; x++) {
    if (x % 2 === 0 || x > 8) {
      grid[cy - 4][x] = [186, 230, 253, 180];
      grid[cy + 4][x] = [254, 240, 138, 180];
    }
    grid[cy][x] = [255, 255, 255, 210];
  }

  // Draw rotated capsule (length 18, radius 5)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 10; x < W - 1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const lx = dx * cos + dy * sin;
      const ly = -dx * sin + dy * cos;
      const capX = Math.max(-5, Math.min(5, lx));
      const dist = Math.hypot(lx - capX, ly);
      if (dist <= 5.2) {
        const isRightHalf = lx >= 0;
        const isHighlight = ly < -1.8;
        const isShadow = ly > 2.2;
        if (isRightHalf) {
          // Iconic green/yellow Brazil-themed side or clinical bright blue side
          grid[y][x] = isHighlight
            ? [186, 244, 255, 255]
            : isShadow
              ? [14, 116, 144, 255]
              : [6, 182, 212, 255];
        } else {
          // Crisp white/cream pharmaceutical half
          grid[y][x] = isHighlight
            ? [255, 255, 255, 255]
            : isShadow
              ? [203, 213, 225, 255]
              : [241, 245, 249, 255];
        }
        // Subtle seam stripe
        if (Math.abs(lx) < 0.8) {
          grid[y][x] = [30, 41, 59, 255];
        }
      }
    }
  }

  const outlined = addOutline(grid, [10, 22, 48, 255]);
  // Sparkle stars around capsule
  const sparks = [
    [cx + 10, cy - 7 + frameIdx],
    [cx - 8, cy + 7 - frameIdx],
    [cx + 2, cy - 8 + (frameIdx === 1 ? 1 : 0)],
  ];
  for (const [sx, sy] of sparks) {
    if (sx >= 1 && sx < W - 1 && sy >= 1 && sy < H - 1 && !outlined[sy][sx]) {
      outlined[sy][sx] = [254, 240, 138, 255];
    }
  }

  return renderGrid(outlined, 2);
}

/**
 * Generates crisp 16-bit M16 5.56mm tracer bullet frames
 */
function makeBulletFrame(frameIdx) {
  const W = 30;
  const H = 9;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const cy = 4;

  // Blazing golden tracer tail
  const tailStart = frameIdx === 0 ? 1 : 3;
  for (let x = tailStart; x < 18; x++) {
    const t = (x - tailStart) / (18 - tailStart);
    grid[cy][x] = t > 0.55 ? [254, 240, 138, 235] : [249, 115, 22, Math.round(80 + t * 140)];
    if (x > 10) {
      grid[cy - 1][x] = [251, 146, 60, 120];
      grid[cy + 1][x] = [251, 146, 60, 120];
    }
  }

  // Brass casing / copper jacket bullet body + bright white tip
  for (let x = 18; x <= 25; x++) {
    grid[cy - 1][x] = [254, 240, 138, 255];
    grid[cy][x] = [255, 255, 255, 255];
    grid[cy + 1][x] = [234, 179, 8, 255];
  }
  grid[cy - 1][26] = [253, 224, 71, 255];
  grid[cy][26] = [255, 255, 255, 255];
  grid[cy][27] = [255, 255, 255, 255];
  grid[cy][28] = [254, 240, 138, 255];

  return renderGrid(grid, 2);
}

/**
 * Generates jagged 16-bit M16 muzzle flash burst frames
 */
function makeMuzzleFrame(frameIdx) {
  const W = 28;
  const H = 22;
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const cy = 11;

  // Star-shaped flash pointing right from x=2
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - 3;
      const dy = y - cy;
      if (dx < -1) continue;
      const horiz = dx >= 0 && Math.abs(dy) <= Math.max(0, (1 - dx / (frameIdx === 0 ? 24 : 20)) * 5.2);
      const vert = dx >= -1 && dx <= 7 && Math.abs(dy) <= (frameIdx === 0 ? 9 : 10) && Math.abs(dx - 2) <= (1 - Math.abs(dy) / 11) * 4;
      const diag = Math.abs(Math.abs(dy) - dx * 0.72) <= 1.8 && dx >= 1 && dx <= (frameIdx === 0 ? 11 : 14);

      if (horiz || vert || diag) {
        const dist = Math.hypot(dx * 0.55, dy);
        if (dist < 4.5) {
          grid[y][x] = [255, 255, 255, 255];
        } else if (dist < 8.0) {
          grid[y][x] = [254, 240, 138, 255];
        } else {
          grid[y][x] = [249, 115, 22, 235];
        }
      }
    }
  }
  return renderGrid(grid, 2);
}

// Write VFX & update manifest.json
const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
manifest.bolsonaro = bolsonaroManifest;
manifest.vfx = manifest.vfx || {};

for (let i = 0; i < 3; i++) {
  const name = `cloroquina_${i + 1}`;
  const png = makeCloroquinaFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: Math.round(png.width * 0.6),
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

for (let i = 0; i < 2; i++) {
  const name = `bullet_${i + 1}`;
  const png = makeBulletFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: Math.round(png.width * 0.8),
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

for (let i = 0; i < 2; i++) {
  const name = `muzzle_${i + 1}`;
  const png = makeMuzzleFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  manifest.vfx[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: 6,
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
console.log('\n✅ Updated manifest.json with all 25 Bolsonaro sprites + Cloroquina / M16 VFX!');
