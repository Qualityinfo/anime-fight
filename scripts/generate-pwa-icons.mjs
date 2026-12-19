import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';

const PROJECT_DIR =
  'C:\\Users\\Aluno-Quality\\.gemini\\antigravity\\scratch\\arcade-fighter';
const ICONS_DIR = path.join(PROJECT_DIR, 'public', 'icons');
fs.mkdirSync(ICONS_DIR, { recursive: true });

// 5x7 crisp pixel font for "RICHA"
const FONT = {
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  I: ['11111', '00100', '00100', '00100', '00100', '00100', '11111'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
};

function makeIcon(size) {
  const png = new PNG({ width: size, height: size });

  const setPx = (x, y, r, g, b, a = 255) => {
    if (x < 0 || y < 0 || x >= size || y >= size) return;
    const idx = (y * size + x) * 4;
    png.data[idx] = r;
    png.data[idx + 1] = g;
    png.data[idx + 2] = b;
    png.data[idx + 3] = a;
  };

  // Deep arcade radial gradient background
  const cx = size / 2;
  const cy = size / 2;
  const maxR = size * 0.72;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x - cx, y - cy) / maxR;
      const t = Math.min(1, d);
      const r = Math.round(30 * (1 - t) + 7 * t);
      const g = Math.round(41 * (1 - t) + 12 * t);
      const b = Math.round(78 * (1 - t) + 28 * t);
      setPx(x, y, r, g, b, 255);
    }
  }

  // Golden arcade frame border (safe-zone friendly for maskable icons)
  const pad = Math.round(size * 0.1);
  const bw = Math.max(4, Math.round(size * 0.032));
  for (let y = pad; y < size - pad; y++) {
    for (let x = pad; x < size - pad; x++) {
      const onBorder =
        x < pad + bw ||
        x >= size - pad - bw ||
        y < pad + bw ||
        y >= size - pad - bw;
      if (onBorder) {
        setPx(x, y, 250, 204, 21, 255);
      }
    }
  }

  // Fiery red diagonal energy slash behind text
  for (let y = Math.round(size * 0.25); y < Math.round(size * 0.75); y++) {
    for (let x = Math.round(size * 0.16); x < Math.round(size * 0.84); x++) {
      const band = Math.abs(y - (size * 0.62 - (x - size * 0.16) * 0.35));
      if (band < size * 0.065) {
        setPx(x, y, 220, 38, 38, 255);
      } else if (band < size * 0.08) {
        setPx(x, y, 249, 115, 22, 255);
      }
    }
  }

  // Draw crisp centered "RICHA" pixel letters
  const word = 'RICHA';
  const pxScale = Math.max(4, Math.floor((size * 0.64) / (word.length * 6 - 1)));
  const totalW = (word.length * 6 - 1) * pxScale;
  const totalH = 7 * pxScale;
  const startX = Math.round((size - totalW) / 2);
  const startY = Math.round((size - totalH) / 2);

  for (let i = 0; i < word.length; i++) {
    const glyph = FONT[word[i]];
    const gx = startX + i * 6 * pxScale;
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] !== '1') continue;
        // Shadow
        for (let sy = 0; sy < pxScale; sy++) {
          for (let sx = 0; sx < pxScale; sx++) {
            setPx(gx + col * pxScale + sx + Math.round(pxScale * 0.45), startY + row * pxScale + sy + Math.round(pxScale * 0.45), 15, 10, 20, 255);
          }
        }
        // Letter fill (white -> bright gold -> amber)
        const colRGB =
          row <= 1 ? [255, 255, 255] : row <= 4 ? [253, 224, 71] : [245, 158, 11];
        for (let sy = 0; sy < pxScale; sy++) {
          for (let sx = 0; sx < pxScale; sx++) {
            setPx(gx + col * pxScale + sx, startY + row * pxScale + sy, colRGB[0], colRGB[1], colRGB[2], 255);
          }
        }
      }
    }
  }

  return png;
}

for (const [name, size] of [
  ['icon-192.png', 192],
  ['icon-512.png', 512],
  ['apple-touch-icon.png', 180],
]) {
  const png = makeIcon(size);
  fs.writeFileSync(path.join(ICONS_DIR, name), PNG.sync.write(png));
  console.log(`Generated public/icons/${name} (${size}x${size})`);
}
