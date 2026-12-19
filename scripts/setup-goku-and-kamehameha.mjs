import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const SRC_GOKU =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\brain\\8e90dcb5-8bfd-4901-978c-2c171c7f5dcc\\.user_uploaded\\media_1797510621465_12460791.png';
const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const GOKU_DIR = path.join(SPRITES_DIR, 'goku');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');

fs.mkdirSync(GOKU_DIR, { recursive: true });
fs.mkdirSync(VFX_DIR, { recursive: true });

const REQUIRED_POSES = [
  'idle_1', 'idle_2',
  'walk_1', 'walk_2', 'walk_3', 'walk_4', 'walk_5', 'walk_6',
  'jump', 'crouch', 'guard', 'crouch_guard',
  'hit', 'ko', 'victory',
  'light_punch', 'heavy_punch', 'light_kick', 'heavy_kick',
  'crouch_punch', 'crouch_kick', 'jump_punch', 'jump_kick',
  'special_1', 'special_2',
];

// 1. Cleanly extract Kid Goku from uploaded PNG (flood-fill light gray background + ignore top-right mini portrait)
const src = PNG.sync.read(fs.readFileSync(SRC_GOKU));
const sw = src.width;
const sh = src.height;

// Mask out top-right portrait box (x > 70% && y < 14%)
const bgR = src.data[0];
const bgG = src.data[1];
const bgB = src.data[2];

const isBgColor = (r, g, b) =>
  Math.abs(r - bgR) < 18 && Math.abs(g - bgG) < 18 && Math.abs(b - bgB) < 18;

const alpha = new Uint8Array(sw * sh);
alpha.fill(255);

// Remove top-right mini portrait region completely
const portX = Math.floor(sw * 0.72);
const portY = Math.floor(sh * 0.14);
for (let y = 0; y < portY; y++) {
  for (let x = portX; x < sw; x++) {
    alpha[y * sw + x] = 0;
  }
}

// Flood-fill background from all 4 borders so Goku's white eyes & white sock wraps stay 100% opaque!
const visited = new Uint8Array(sw * sh);
const queue = [];
const pushIfBg = (x, y) => {
  const i = y * sw + x;
  if (visited[i] || alpha[i] === 0) return;
  const idx = i * 4;
  if (isBgColor(src.data[idx], src.data[idx + 1], src.data[idx + 2])) {
    visited[i] = 1;
    alpha[i] = 0;
    queue.push(i);
  }
};

for (let x = 0; x < sw; x++) {
  pushIfBg(x, 0);
  pushIfBg(x, sh - 1);
}
for (let y = 0; y < sh; y++) {
  pushIfBg(0, y);
  pushIfBg(sw - 1, y);
}

let head = 0;
while (head < queue.length) {
  const cur = queue[head++];
  const cx = cur % sw;
  const cy = (cur - cx) / sw;
  if (cx > 0) pushIfBg(cx - 1, cy);
  if (cx < sw - 1) pushIfBg(cx + 1, cy);
  if (cy > 0) pushIfBg(cx, cy - 1);
  if (cy < sh - 1) pushIfBg(cx, cy + 1);
}

// Also flood-fill enclosed gray pockets between legs/arms (exact bg color near bottom)
for (let y = Math.floor(sh * 0.45); y < sh; y++) {
  for (let x = 0; x < sw; x++) {
    const i = y * sw + x;
    if (alpha[i] === 0) continue;
    const idx = i * 4;
    if (
      Math.abs(src.data[idx] - bgR) < 6 &&
      Math.abs(src.data[idx + 1] - bgG) < 6 &&
      Math.abs(src.data[idx + 2] - bgB) < 6
    ) {
      alpha[i] = 0;
    }
  }
}

// Tight crop
let minX = sw, minY = sh, maxX = -1, maxY = -1;
for (let y = 0; y < sh; y++) {
  for (let x = 0; x < sw; x++) {
    if (alpha[y * sw + x] > 0) {
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }
}

const cropW = maxX - minX + 1;
const cropH = maxY - minY + 1;
const targetH = 166; // Kid Goku agile height
const scale = targetH / cropH;
const outW = Math.round(cropW * scale);
const outH = targetH;

const gokuPng = new PNG({ width: outW, height: outH });
let sumX = 0, count = 0;
for (let y = 0; y < outH; y++) {
  const sy = Math.min(cropH - 1, Math.floor(y / scale));
  for (let x = 0; x < outW; x++) {
    const sx = Math.min(cropW - 1, Math.floor(x / scale));
    const sPos = (minY + sy) * sw + (minX + sx);
    const sIdx = sPos * 4;
    const dIdx = (y * outW + x) * 4;
    if (alpha[sPos] > 0) {
      gokuPng.data[dIdx] = src.data[sIdx];
      gokuPng.data[dIdx + 1] = src.data[sIdx + 1];
      gokuPng.data[dIdx + 2] = src.data[sIdx + 2];
      gokuPng.data[dIdx + 3] = 255;
      if (y >= outH * 0.25 && y <= outH * 0.85) {
        sumX += x;
        count++;
      }
    }
  }
}

const anchorX = count > 0 ? Math.round(sumX / count) : Math.round(outW / 2);
const gokuBuf = PNG.sync.write(gokuPng);

// Save across all 25 required poses until Nano Banana 3 sheets are dropped in
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
manifest.goku = {};

for (const pose of REQUIRED_POSES) {
  fs.writeFileSync(path.join(GOKU_DIR, `${pose}.png`), gokuBuf);
  manifest.goku[pose] = {
    src: `./assets/sprites/goku/${pose}.png`,
    w: outW,
    h: outH,
    anchorX,
    footY: outH - 1,
  };
}
console.log(`Extracted Kid Goku sprite (${outW}x${outH}, anchorX=${anchorX}) across 25 pose slots.`);

// 2. Generate crisp 16-bit pixel-art Kamehameha Beam Sprites (origin burst + tileable beam + blazing head)
function setPx(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

function makeKameBeamSegment(frameIdx) {
  const W = 32;
  const H = 36;
  const sc = 2;
  const png = new PNG({ width: W * sc, height: H * sc });
  const cy = H / 2;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const ripple = Math.sin((x + frameIdx * 8) * 0.55) * 1.4;
      const dist = Math.abs(y - cy) + ripple * 0.5;
      let col = null;
      if (dist < 6.5) col = [255, 255, 255, 255]; // blinding white core
      else if (dist < 10.5) col = [165, 243, 252, 255]; // bright cyan
      else if (dist < 13.8) col = [14, 165, 233, 255]; // vivid DBZ blue
      else if (dist < 15.8) col = [29, 78, 216, 220]; // deep royal blue edge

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

function makeKameHead(frameIdx) {
  const W = 40;
  const H = 44;
  const sc = 2;
  const png = new PNG({ width: W * sc, height: H * sc });
  const cx = 18;
  const cy = H / 2;
  const pulse = frameIdx === 0 ? 1 : -1;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d = Math.hypot(dx * 0.9, dy * 1.05) + Math.sin(Math.atan2(dy, dx) * 6 + pulse) * 1.1;
      let col = null;
      if (d < 9.5) col = [255, 255, 255, 255];
      else if (d < 14.5) col = [186, 244, 255, 255];
      else if (d < 18.0) col = [14, 165, 233, 255];
      else if (d < 20.2) col = [29, 78, 216, 220];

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
  const beamName = `kame_beam_${i + 1}`;
  const beamPng = makeKameBeamSegment(i);
  fs.writeFileSync(path.join(VFX_DIR, `${beamName}.png`), PNG.sync.write(beamPng));
  manifest.vfx[beamName] = {
    src: `./assets/sprites/vfx/${beamName}.png`,
    w: beamPng.width,
    h: beamPng.height,
    anchorX: 0,
    footY: Math.round(beamPng.height / 2),
  };

  const headName = `kame_head_${i + 1}`;
  const headPng = makeKameHead(i);
  fs.writeFileSync(path.join(VFX_DIR, `${headName}.png`), PNG.sync.write(headPng));
  manifest.vfx[headName] = {
    src: `./assets/sprites/vfx/${headName}.png`,
    w: headPng.width,
    h: headPng.height,
    anchorX: Math.round(headPng.width / 2),
    footY: Math.round(headPng.height / 2),
  };
}

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log('Generated Kamehameha 16-bit beam sprites & updated manifest.json!');
