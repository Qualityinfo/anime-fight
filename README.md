# RICHA — Arcade 16-Bit Fighting Game

Jogo de luta 2D estilo arcade 16-bit construído em **HTML5 Canvas + TypeScript + Vite**, com sprites geradas no **Nano Banana 3**, áudio retrô via Web Audio API, **PWA instalável no celular** e controles otimizados para **PC e Mobile** (analógico virtual à esquerda + botões com ícones de soco/chute à direita).

## Personagens (25 poses obrigatórias cada)
- **KENJI** (*Punho do Dragão*) — Carateca equilibrado • Especial: **Hadou Wave** (`↓ ↘ → + Ataque`)
- **KURO** (*Lâmina Trovão*) — Cyber-Ninja veloz • Especial: **Raikiri Dash** (`↓ ↘ → + Ataque`)
- **LULA** (*Faixa Presidencial*) — Lutador com faixa presidencial • Especial: **IMPOSTO!** (`↓ ↘ → + Ataque`)
- **GOKU** (*Saiyajin Clássico*) — Ágil com Bastão Mágico • Especial: **KAMEHAMEHA!** (`↓ ↘ → + Ataque`, raio contínuo multi-hit)
- **KHAZAN** (*Primeiro Berserker*) — Guerreiro com espadão amaldiçoado • Especial: **Fúria Carmesim** (`↓ ↘ → + Ataque`)
- **VEGETA** (*Ultra Ego*) — Saiyajin com aura roxa • Especial: **BIG BANG ATTACK!** (`↓ ↘ → + Ataque`, raio de luz roxo multi-hit)
- **ORLANDO** (*Mestre das Facas*) — Lança facas no Soco Forte • Super Especial: **Fúria da Lâmina!** (combo de facas + chute brutal com knockdown)

## Mecânicas Arcade
- **13 golpes por lutador**: Soco Fraco, Soco Forte, Chute Fraco, Chute Forte, Soco Agachado (F/F), Chute Baixo (*low*), **Rasteira Forte** (*knockdown*), Soco Aéreo, **Voadora** (*overhead* com *landing cancel*) e **Golpe Especial**.
- **Defesa High / Low / Overhead**: `←` em pé defende golpes altos/aéreos; `↙` agachado defende rasteiras e golpes baixos.
- **Caminhada 6-frames anti-sliding**: sincronizada pela distância real percorrida no chão (`walkDistance`).
- **Contrato de novos lutadores**: validador automático `npm run validate-fighters` + [guia oficial de prompts Nano Banana 3](docs/NEW_FIGHTER_GUIDE.md).

## Modos de Jogo
- **1P vs CPU** (IA reativa com defesa alta/baixa, rasteiras, voadoras e combos)
- **2P Local** (mesmo teclado)
- **Modo Treino** (histórico de inputs, recarga automática e hitboxes com tecla `H`)

## Controles
- **Celular / PWA**: Analógico virtual à esquerda + botões de Soco Fraco, Soco Forte, Chute Fraco, Chute Forte e Especial (`ESP`) à direita. Clique em `⬇ INSTALAR` para instalar como app no celular.
- **Teclado P1**: `W A S D` + `U` (Soco Fraco), `I` (Soco Forte), `J` (Chute Fraco), `K` (Chute Forte)
- **Teclado P2**: `Setas` + `Numpad 4/5/1/2` (ou `N/M/,/.`)
- **Defesa**: Segurar para trás (`←` em pé / `↙` agachado)
- **Golpe Especial (100% barra)**: `↓ ↘ → + qualquer ataque` (ou botão `ESP` no celular)

## Como rodar localmente
```bash
npm install
npm run dev
```

## Validação e Build de produção
```bash
npm run validate-fighters
npm run build
```
