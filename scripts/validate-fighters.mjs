import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROJECT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(PROJECT_DIR, 'public');
const MANIFEST_PATH = path.join(PUBLIC_DIR, 'assets', 'sprites', 'manifest.json');

// Must match REQUIRED_FIGHTER_POSES in src/types.ts
const REQUIRED_POSES = [
  'idle_1',
  'idle_2',
  'walk_1',
  'walk_2',
  'walk_3',
  'walk_4',
  'walk_5',
  'walk_6',
  'jump',
  'crouch',
  'guard',
  'crouch_guard',
  'hit',
  'ko',
  'victory',
  'light_punch',
  'heavy_punch',
  'light_kick',
  'heavy_kick',
  'crouch_punch',
  'crouch_kick',
  'jump_punch',
  'jump_kick',
  'special_1',
  'special_2',
];

const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
const fighterIds = Object.keys(manifest).filter((k) => k !== 'vfx');

if (fighterIds.length === 0) {
  console.error('❌ Nenhum personagem encontrado no manifest.json!');
  process.exit(1);
}

let hasErrors = false;

for (const id of fighterIds) {
  const poses = manifest[id] || {};
  const missing = [];
  const brokenFiles = [];

  for (const pose of REQUIRED_POSES) {
    const entry = poses[pose];
    if (!entry) {
      missing.push(pose);
      continue;
    }
    const diskPath = path.join(PUBLIC_DIR, entry.src.replace(/^\.\//, ''));
    if (!fs.existsSync(diskPath)) {
      brokenFiles.push(`${pose} (${entry.src})`);
    }
  }

  if (missing.length > 0 || brokenFiles.length > 0) {
    hasErrors = true;
    console.error(`❌ Lutador "${id}" está incompleto:`);
    if (missing.length > 0) {
      console.error(`   Poses ausentes no manifest: ${missing.join(', ')}`);
    }
    if (brokenFiles.length > 0) {
      console.error(`   Arquivos PNG não encontrados: ${brokenFiles.join(', ')}`);
    }
  } else {
    console.log(
      `✅ Lutador "${id}" validado: ${REQUIRED_POSES.length}/${REQUIRED_POSES.length} poses obrigatórias presentes!`
    );
  }
}

if (hasErrors) {
  console.error('\nConsulte docs/NEW_FIGHTER_GUIDE.md para gerar as poses faltantes no Nano Banana 3.');
  process.exit(1);
}

console.log('\n🎮 Todos os lutadores passaram 100% na validação do contrato RICHA!');
