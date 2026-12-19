import { ARENAS } from '../data/fighters';
import { ArenaId, FighterId, SpriteEntry, SpriteManifest } from '../types';

export interface LoadedAssets {
  manifest: SpriteManifest;
  sprites: Record<FighterId, Record<string, HTMLImageElement>>;
  vfx: Record<string, HTMLImageElement>;
  arenas: Record<ArenaId, HTMLImageElement>;
  domainBg?: HTMLImageElement;
  shrineBg?: HTMLImageElement;
  deathNoteBg?: HTMLImageElement;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.src = src;
  });
}

export async function loadAllAssets(): Promise<LoadedAssets> {
  const res = await fetch('./assets/sprites/manifest.json');
  if (!res.ok) {
    throw new Error(`Failed to load sprite manifest: ${res.status}`);
  }
  const manifest = (await res.json()) as SpriteManifest;

  const sprites: Record<FighterId, Record<string, HTMLImageElement>> = {
    kenji: {},
    kuro: {},
    lula: {},
    bolsonaro: {},
    goku: {},
    khazan: {},
    vegeta: {},
    orlando: {},
    yujiro: {},
    jotaro: {},
    gojo: {},
    sukuna: {},
    light: {},
    madara: {},
  };
  const vfx: Record<string, HTMLImageElement> = {};

  const promises: Promise<void>[] = [];

  for (const fighterId of ['kenji', 'kuro', 'lula', 'bolsonaro', 'goku', 'khazan', 'vegeta', 'orlando', 'yujiro', 'jotaro', 'gojo', 'sukuna', 'light', 'madara'] as FighterId[]) {
    const entries = manifest[fighterId] || {};
    for (const [pose, entry] of Object.entries(entries) as [string, SpriteEntry][]) {
      promises.push(
        loadImage(entry.src).then((img) => {
          sprites[fighterId][pose] = img;
        })
      );
    }
  }

  if (manifest.vfx) {
    for (const [name, entry] of Object.entries(manifest.vfx) as [string, SpriteEntry][]) {
      promises.push(
        loadImage(entry.src).then((img) => {
          vfx[name] = img;
        })
      );
    }
  }

  const arenas = {} as Record<ArenaId, HTMLImageElement>;
  for (const arena of ARENAS) {
    promises.push(
      loadImage(arena.src).then((img) => {
        arenas[arena.id] = img;
      })
    );
  }

  let domainBg: HTMLImageElement | undefined;
  promises.push(
    loadImage('./assets/stages/muryo_kusho.jpg')
      .then((img) => {
        domainBg = img;
      })
      .catch(() => {})
  );

  let shrineBg: HTMLImageElement | undefined;
  promises.push(
    loadImage('./assets/stages/fukuma_mizushi.jpg')
      .then((img) => {
        shrineBg = img;
      })
      .catch(() => {})
  );

  let deathNoteBg: HTMLImageElement | undefined;
  promises.push(
    loadImage('./assets/stages/death_note_bg.jpg')
      .then((img) => {
        deathNoteBg = img;
      })
      .catch(() => {})
  );

  await Promise.all(promises);

  return { manifest, sprites, vfx, arenas, domainBg, shrineBg, deathNoteBg };
}
