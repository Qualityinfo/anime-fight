import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const VFX_DIR = path.join(SPRITES_DIR, 'vfx');
fs.mkdirSync(VFX_DIR, { recursive: true });

function setPixel(png, x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= png.width || y >= png.height) return;
  const idx = (y * png.width + x) * 4;
  png.data[idx] = r;
  png.data[idx + 1] = g;
  png.data[idx + 2] = b;
  png.data[idx + 3] = a;
}

/**
 * Generates crisp 16-bit CPS2-style Hadouken energy fireball frames (facing right)
 */
function createHadouFrame(frameIdx) {
  const W = 56;
  const H = 36;
  const scale = 2; // 112x72 crisp 2x pixel art
  const grid = Array.from({ length: H }, () => Array(W).fill(null));

  const cx = 37;
  const cy = 18;
  const phase = frameIdx * ((Math.PI * 2) / 3);

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - cx;
      const dy = y - cy;

      // Energy sphere head (front right)
      const headDist = Math.hypot(dx * 0.9, dy * 1.15);
      // Trailing flame tail (left)
      let tailField = 999;
      if (dx < 0) {
        const t = -dx / 34; // 0 at head -> 1 at far tail
        const wave = Math.sin(t * 7.5 + phase) * 2.2 + Math.cos(y * 0.65 + phase) * 1.1;
        const maxHalfH = Math.max(0.5, (1 - t * 0.92) * 12.5);
        const normY = Math.abs(dy + wave * t) / maxHalfH;
        // Jagged flame forks
        const fork = Math.sin(y * 1.1 + phase * 1.5) * 0.22;
        if (t <= 1.0 && normY + fork < 1.0) {
          tailField = normY * 11 + t * 5.5;
        }
      }

      const d = Math.min(headDist, tailField);

      if (d < 5.5 + Math.sin(phase) * 0.6) {
        grid[y][x] = [255, 255, 255, 255]; // Pure white hot core
      } else if (d < 9.2) {
        grid[y][x] = [186, 244, 255, 255]; // Bright ice cyan
      } else if (d < 12.6) {
        grid[y][x] = [56, 189, 248, 255]; // Vivid sky cyan
      } else if (d < 15.2) {
        grid[y][x] = [14, 116, 214, 255]; // Deep arcade blue
      }
    }
  }

  // Add crisp 1px dark navy outline around sprite (authentic CPS2 look)
  const outlined = grid.map((row) => row.slice());
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (grid[y][x]) continue;
      if (
        grid[y - 1][x] ||
        grid[y + 1][x] ||
        grid[y][x - 1] ||
        grid[y][x + 1]
      ) {
        outlined[y][x] = [12, 34, 84, 230];
      }
    }
  }

  // Add crackling detached pixel sparks behind tail
  const sparks = [
    [6 + frameIdx * 2, 10],
    [12 - frameIdx * 2, 26],
    [18 + frameIdx, 7],
    [4 + frameIdx, 21],
  ];
  for (const [sx, sy] of sparks) {
    if (sx >= 1 && sx < W - 1 && sy >= 1 && sy < H - 1 && !outlined[sy][sx]) {
      outlined[sy][sx] = [186, 244, 255, 255];
      outlined[sy][sx + 1] = [56, 189, 248, 220];
    }
  }

  const png = new PNG({ width: W * scale, height: H * scale });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const col = outlined[y][x];
      if (!col) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          setPixel(png, x * scale + sx, y * scale + sy, col[0], col[1], col[2], col[3]);
        }
      }
    }
  }

  return png;
}

/**
 * Generates crisp 16-bit electric crescent slash wave frames for Kuro's Raikiri Dash
 */
function createRaikiriFrame(frameIdx) {
  const W = 44;
  const H = 48;
  const scale = 2; // 88x96
  const grid = Array.from({ length: H }, () => Array(W).fill(null));
  const phase = frameIdx * 2.1;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - 14;
      const dy = y - 24;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);

      if (ang > -1.35 && ang < 1.35) {
        const targetR = 22 + Math.sin(ang * 5 + phase) * 1.4;
        const thickness = (1 - Math.abs(ang) / 1.4) * 7.5;
        const diff = Math.abs(r - targetR);
        if (diff < thickness * 0.35) {
          grid[y][x] = [255, 255, 255, 255];
        } else if (diff < thickness * 0.72) {
          grid[y][x] = [103, 232, 249, 255];
        } else if (diff < thickness) {
          grid[y][x] = [6, 182, 212, 240];
        }
      }
    }
  }

  const png = new PNG({ width: W * scale, height: H * scale });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const col = grid[y][x];
      if (!col) continue;
      for (let sy = 0; sy < scale; sy++) {
        for (let sx = 0; sx < scale; sx++) {
          setPixel(png, x * scale + sx, y * scale + sy, col[0], col[1], col[2], col[3]);
        }
      }
    }
  }
  return png;
}

// 1. Write Hadou Wave & Raikiri VFX sprites
const vfxManifest = {};
for (let i = 0; i < 3; i++) {
  const name = `hadou_${i + 1}`;
  const png = createHadouFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  vfxManifest[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: Math.round(png.width * 0.65),
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

for (let i = 0; i < 2; i++) {
  const name = `raikiri_${i + 1}`;
  const png = createRaikiriFrame(i);
  fs.writeFileSync(path.join(VFX_DIR, `${name}.png`), PNG.sync.write(png));
  vfxManifest[name] = {
    src: `./assets/sprites/vfx/${name}.png`,
    w: png.width,
    h: png.height,
    anchorX: Math.round(png.width * 0.5),
    footY: Math.round(png.height / 2),
  };
  console.log(`Saved vfx/${name}.png (${png.width}x${png.height})`);
}

// 2. Clean clipped cyan energy burst from kenji/special_2.png so the separate projectile sprite launches cleanly from his palms
const kenjiSpecPath = path.join(SPRITES_DIR, 'kenji', 'special_2.png');
if (fs.existsSync(kenjiSpecPath)) {
  const png = PNG.sync.read(fs.readFileSync(kenjiSpecPath));
  // Remove bright cyan/white energy pixels to the right of his outstretched palms (x > 142)
  let maxCleanX = 0;
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < png.width; x++) {
      const idx = (y * png.width + x) * 4;
      if (png.data[idx + 3] === 0) continue;
      const r = png.data[idx];
      const g = png.data[idx + 1];
      const b = png.data[idx + 2];
      // Energy blast is cyan-dominant (b > r + 25) or pure white glow past his fingers (x > 152)
      const isCyanBlast = x > 134 && (b > r + 22 || (x > 150 && r > 185 && g > 210 && b > 220));
      if (isCyanBlast) {
        png.data[idx + 3] = 0;
      } else if (x > maxCleanX) {
        maxCleanX = x;
      }
    }
  }
  // Crop cleanly to maxCleanX + 2
  const newW = Math.min(png.width, maxCleanX + 3);
  const cropped = new PNG({ width: newW, height: png.height });
  for (let y = 0; y < png.height; y++) {
    for (let x = 0; x < newW; x++) {
      const srcIdx = (y * png.width + x) * 4;
      const dstIdx = (y * newW + x) * 4;
      cropped.data[dstIdx] = png.data[srcIdx];
      cropped.data[dstIdx + 1] = png.data[srcIdx + 1];
      cropped.data[dstIdx + 2] = png.data[srcIdx + 2];
      cropped.data[dstIdx + 3] = png.data[srcIdx + 3];
    }
  }
  fs.writeFileSync(kenjiSpecPath, PNG.sync.write(cropped));
  console.log(`Cleaned kenji/special_2.png -> ${newW}x${png.height}`);

  // Update manifest.json
  const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.kenji && manifest.kenji.special_2) {
    manifest.kenji.special_2.w = newW;
    manifest.kenji.special_2.anchorX = Math.min(manifest.kenji.special_2.anchorX, Math.round(newW * 0.56));
  }
  manifest.vfx = vfxManifest;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
  console.log('Updated manifest.json with vfx sprites and cleaned kenji/special_2!');
}
