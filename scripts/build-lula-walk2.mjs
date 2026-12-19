import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const SPRITES_DIR = path.join(PROJECT_DIR, 'public', 'assets', 'sprites');
const LULA_DIR = path.join(SPRITES_DIR, 'lula');
const manifestPath = path.join(SPRITES_DIR, 'manifest.json');
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

// Create lula/walk_2.png by keeping upper body (head, suit, sash) 100% intact
// and mirroring the legs below the jacket hem (around hip center) for a crisp opposite stride!
const walk1 = PNG.sync.read(fs.readFileSync(path.join(LULA_DIR, 'walk_1.png')));
const w = walk1.width;
const h = walk1.height;
const out = new PNG({ width: w, height: h });

const splitY = Math.round(h * 0.59); // right below the suit jacket & sash fringe
const hipCenterX = manifest.lula.walk_1.anchorX ?? Math.round(w * 0.48);

for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    let sx = x;
    if (y >= splitY) {
      // Mirror leg region horizontally around hip center
      sx = Math.round(2 * hipCenterX - x);
    }
    if (sx < 0 || sx >= w) continue;
    const sIdx = (y * w + sx) * 4;
    const dIdx = (y * w + x) * 4;
    out.data[dIdx] = walk1.data[sIdx];
    out.data[dIdx + 1] = walk1.data[sIdx + 1];
    out.data[dIdx + 2] = walk1.data[sIdx + 2];
    out.data[dIdx + 3] = walk1.data[sIdx + 3];
  }
}

fs.writeFileSync(path.join(LULA_DIR, 'walk_2.png'), PNG.sync.write(out));
manifest.lula.walk_2 = {
  src: './assets/sprites/lula/walk_2.png',
  w,
  h,
  anchorX: hipCenterX,
  footY: h - 1,
};

fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));
console.log(`Generated crisp opposite-stride lula/walk_2.png (${w}x${h}, splitY=${splitY})`);
