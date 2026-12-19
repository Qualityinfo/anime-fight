# Guia Oficial — Como Criar Novos Lutadores no RICHA (Prompts Nano Banana 3)

Para garantir que **todo novo personagem** tenha 100% das mecânicas do jogo (caminhada 6-frames, ataques em pé, agachado, pulando, defesa alta/baixa, rasteira e especial), siga este contrato obrigatório.

---

## 1. Prompts Prontos para o Nano Banana 3

Substitua `[DESCRICAO_DO_PERSONAGEM]` pela aparência do seu lutador (roupa, cores, cabelo, acessórios) e **anexe a imagem de referência** em todas as 5 folhas abaixo.

### Passo 0 — Imagem de Referência (Aspect Ratio `1:1`)
```text
Generate a 16-bit arcade fighting game character sprite (Street Fighter II / CPS2 pixel art style).
Subject: [DESCRICAO_DO_PERSONAGEM].
Pose: Classic side-view 2D fighting game idle combat stance, facing strictly to the RIGHT, fists raised in guard, feet planted wide. Full body completely visible with generous margin around the character.
Style: Authentic 16-bit CPS2/Neo-Geo pixel art, bold 1px dark outlines, clean shading, vibrant limited palette, crisp hard edges with NO anti-aliasing blur.
Background: 100% solid uniform flat bright magenta (#FF00FF) chroma-key background. NO ground, NO shadow, NO text, NO UI, NO gradients.
Aspect ratio: 1:1 square.
```

---

### Folha 1 — Ciclo Completo de Caminhada 6 Frames (Grid `3×2`, Aspect Ratio `3:2`)
**Poses**: `walk_1`, `walk_2`, `walk_3`, `walk_4`, `walk_5`, `walk_6`
```text
Generate a 16-bit arcade fighting game 6-FRAME WALK CYCLE sprite sheet strictly matching the exact character design, proportions, outfit, and 16-bit CPS2 pixel art style of the reference image.
Layout: Exactly 6 separate full-body sprites arranged in a clean, evenly spaced 3-column by 2-row grid (aspect ratio 3:2) representing one seamless looping Street Fighter II style combat walk cycle facing strictly RIGHT, with fists raised in guard throughout all 6 frames, identical character scale, and identical baseline foot height:
- Top-left (walk_1 — Right Contact): Right foot stepping forward heel-down, left leg extended back pushing off.
- Top-center (walk_2 — Right Weight Shift): Weight shifted onto planted flat right foot, left heel lifting off behind.
- Top-right (walk_3 — Passing A): Standing over right leg while left knee lifts and swings forward past right leg.
- Bottom-left (walk_4 — Left Contact): Left foot stepping forward heel-down, right leg extended back pushing off.
- Bottom-center (walk_5 — Left Weight Shift): Weight shifted onto planted flat left foot, right heel lifting off behind.
- Bottom-right (walk_6 — Passing B): Standing over left leg while right knee lifts and swings forward past left leg.
Background: 100% solid uniform flat bright magenta (#FF00FF) everywhere with generous empty padding between cells so NO sprites touch or overlap. NO grid lines, NO boxes, NO borders, NO text, NO numbers, NO shadows, NO floor.
```

---

### Folha 2 — Base, Agachar e Ataques Agachados/Pulando (Grid `3×2`, Aspect Ratio `3:2`)
**Poses**: `crouch`, `crouch_punch`, `crouch_kick`, `jump`, `jump_punch`, `jump_kick`
```text
Generate a 16-bit arcade fighting game sprite sheet strictly matching the exact character design, proportions, outfit, and 16-bit CPS2 pixel art style of the reference image.
Layout: Exactly 6 separate full-body sprites arranged in a clean, evenly spaced 3-column by 2-row grid (aspect ratio 3:2). All 6 sprites must face strictly to the RIGHT, have identical character scale, and generous empty magenta space around each sprite:
- Top-left (crouch): Low crouching fighting guard stance on bent knees, fists raised.
- Top-center (crouch_punch): Crouched low extending a sharp horizontal straight punch to the right.
- Top-right (crouch_kick): Crouched very low sweeping one leg far along the ground to the right (classic low sweep kick).
- Bottom-left (jump): Mid-air leaping jump stance, knees tucked dynamically, fists ready.
- Bottom-center (jump_punch): Mid-air downward-angled punch extended to the right.
- Bottom-right (jump_kick): Mid-air flying jump kick extending one leg straight downward-right, other knee tucked.
Background: 100% solid uniform flat bright magenta (#FF00FF) everywhere. NO grid lines, NO boxes, NO borders, NO text, NO numbers, NO shadows, NO floor.
```

---

### Folha 3 — Golpes em Pé e Reações (Grid `3×2`, Aspect Ratio `3:2`)
**Poses**: `guard`, `crouch_guard`, `hit`, `light_punch`, `heavy_punch`, `light_kick`
```text
Generate a 16-bit arcade fighting game sprite sheet strictly matching the exact character design, proportions, outfit, and 16-bit CPS2 pixel art style of the reference image.
Layout: Exactly 6 separate full-body sprites arranged in a clean, evenly spaced 3-column by 2-row grid (aspect ratio 3:2). All 6 sprites must face strictly to the RIGHT, have identical character scale, and generous empty magenta space around each sprite:
- Top-left (guard): Standing defensive blocking pose, forearms raised tight in front of face/chest.
- Top-center (crouch_guard): Low crouching defensive block, forearms raised tight protecting chest/face.
- Top-right (hit): Taking damage / hit-stun pose, head and torso recoiling backward in pain.
- Bottom-left (light_punch): Quick straight jab punch extended horizontally to the right.
- Bottom-center (heavy_punch): Powerful lunging straight punch extended far to the right, torso twisted with force.
- Bottom-right (light_kick): Quick snapping front kick extended to the right at waist height.
Background: 100% solid uniform flat bright magenta (#FF00FF) everywhere. NO grid lines, NO boxes, NO borders, NO text, NO numbers, NO shadows, NO floor.
```

---

### Folha 4 — Chute Forte, Especial, K.O. e Vitória (Grid `3×2`, Aspect Ratio `3:2`)
**Poses**: `idle_2`, `heavy_kick`, `special_1`, `special_2`, `ko`, `victory`
*(A imagem de referência do Passo 0 serve como `idle_1`!)*
```text
Generate a 16-bit arcade fighting game sprite sheet strictly matching the exact character design, proportions, outfit, and 16-bit CPS2 pixel art style of the reference image.
Layout: Exactly 6 separate full-body sprites arranged in a clean, evenly spaced 3-column by 2-row grid (aspect ratio 3:2). All 6 sprites must face strictly to the RIGHT, have identical character scale, and generous empty magenta space around each sprite:
- Top-left (idle_2): Idle breathing combat stance slightly lowered compared to reference.
- Top-center (heavy_kick): High powerful roundhouse kick extended far to the right at head height.
- Top-right (special_1): Charging special move pose with glowing energy gathering around hands/weapon.
- Bottom-left (special_2): Unleashing special move pose (double-palm blast thrust or signature dash strike to the right).
- Bottom-center (ko): Knocked out lying flat horizontally on his back on the ground, defeated.
- Bottom-right (victory): Triumphant victory pose standing tall raising one clenched fist high in the air.
Background: 100% solid uniform flat bright magenta (#FF00FF) everywhere. NO grid lines, NO boxes, NO borders, NO text, NO numbers, NO shadows, NO floor.
```

---

## 2. Contrato de Código (TypeScript Estrito)
1. Adicione o ID do novo lutador em `FighterId` no arquivo `src/types.ts`.
2. Cadastre o lutador em `FIGHTERS` no arquivo `src/data/fighters.ts` usando obrigatoriamente `buildStandardMoveSet({ ... })` — o TypeScript garante que todos os **13 golpes obrigatórios** existam (em pé, agachado, pulando e especial).
3. Adicione o ID em `roster` (`src/main.ts` e `src/engine/renderer.ts`) e no carregamento de `src/engine/assets.ts`.

## 3. Recorte e Validação Automática (25 Poses)
Após recortar as sprites transparentes em `public/assets/sprites/<id>/` e registrar no `public/assets/sprites/manifest.json`, rode:

```bash
npm run validate-fighters
npm run build
```

O build **bloqueia automaticamente** se qualquer lutador estiver faltando alguma das **25 poses obrigatórias** (`idle_1/2`, `walk_1..6`, `jump`, `crouch`, `guard`, `crouch_guard`, `hit`, `ko`, `victory`, `light_punch`, `heavy_punch`, `light_kick`, `heavy_kick`, `crouch_punch`, `crouch_kick`, `jump_punch`, `jump_kick`, `special_1/2`).
