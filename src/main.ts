import './style.css';
import { ARENAS, FIGHTERS } from './data/fighters';
import { loadAllAssets } from './engine/assets';
import { ArcadeAudio } from './engine/audio';
import { FightSimulation } from './engine/fight';
import { InputManager } from './engine/input';
import { LobbyState, OnlineManager } from './engine/online';
import { ArcadeRenderer } from './engine/renderer';
import { ArenaId, FighterId, GameMode, ScreenState } from './types';

async function bootstrap() {
  const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#fde047';
    ctx.font = '18px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('CARREGANDO SPRITES...', canvas.width / 2, canvas.height / 2);
  }

  const assets = await loadAllAssets();
  const renderer = new ArcadeRenderer(canvas, assets);
  const input = new InputManager();
  const audio = new ArcadeAudio();
  const online = new OnlineManager();

  let screen: ScreenState = 'title';
  let titleIdx = 0;
  let mode: GameMode = 'cpu';
  let p1Id: FighterId = 'kenji';
  let p2Id: FighterId = 'kuro';
  let arenaId: ArenaId = 'dojo';
  let selectStep: 'p1' | 'p2' | 'arena' = 'p1';
  let vsTimer = 0;
  let resultIdx = 0;
  let sim: FightSimulation | null = null;
  let tick = 0;

  const roster: FighterId[] = ['kenji', 'kuro', 'lula', 'bolsonaro', 'goku', 'khazan', 'vegeta', 'orlando', 'yujiro', 'jotaro', 'gojo', 'sukuna', 'light', 'madara'];
  const arenaIds: ArenaId[] = ARENAS.map((a) => a.id);

  // ── Online Lobby DOM Elements ──
  const onlineModal = document.getElementById('online-modal')!;
  const onlineStatus = document.getElementById('online-status')!;
  const connectView = document.getElementById('online-connect-view')!;
  const lobbyView = document.getElementById('online-lobby-view')!;
  const btnOnlineClose = document.getElementById('btn-online-close')!;
  const btnCreateRoom = document.getElementById('btn-create-room')!;
  const roomCodeBox = document.getElementById('room-code-box')!;
  const roomCodeDisplay = document.getElementById('room-code-display')!;
  const btnCopyCode = document.getElementById('btn-copy-code')!;
  const roomCodeInput = document.getElementById('room-code-input') as HTMLInputElement;
  const btnJoinRoom = document.getElementById('btn-join-room')!;
  const lobbyRoleBadge = document.getElementById('lobby-role-badge')!;
  const lobbyRoomBadge = document.getElementById('lobby-room-badge')!;
  const lobbyP1Name = document.getElementById('lobby-p1-name')!;
  const lobbyP2Name = document.getElementById('lobby-p2-name')!;
  const lobbyP1Ready = document.getElementById('lobby-p1-ready')!;
  const lobbyP2Ready = document.getElementById('lobby-p2-ready')!;
  const lobbyRosterBtns = document.querySelectorAll<HTMLButtonElement>('#lobby-roster .roster-btn');
  const btnLobbyArena = document.getElementById('btn-lobby-arena')!;
  const btnLobbyReady = document.getElementById('btn-lobby-ready')!;

  const lobbyState: LobbyState = {
    p1Id: 'kenji',
    p2Id: 'kuro',
    arenaId: 'dojo',
    p1Ready: false,
    p2Ready: false,
  };

  function setOnlineStatus(msg: string, isError = false) {
    onlineStatus.textContent = msg;
    onlineStatus.classList.toggle('error', isError);
  }

  function renderLobbyDom() {
    lobbyP1Name.textContent = FIGHTERS[lobbyState.p1Id].name;
    lobbyP2Name.textContent = FIGHTERS[lobbyState.p2Id].name;

    lobbyP1Ready.textContent = lobbyState.p1Ready ? 'PRONTO!' : 'ESCOLHENDO...';
    lobbyP1Ready.classList.toggle('ready', lobbyState.p1Ready);

    lobbyP2Ready.textContent = lobbyState.p2Ready ? 'PRONTO!' : 'ESCOLHENDO...';
    lobbyP2Ready.classList.toggle('ready', lobbyState.p2Ready);

    const arenaObj = ARENAS.find((a) => a.id === lobbyState.arenaId) || ARENAS[0];
    btnLobbyArena.textContent = arenaObj.name;

    const myFighter = online.role === 'host' ? lobbyState.p1Id : lobbyState.p2Id;
    lobbyRosterBtns.forEach((b) => {
      b.classList.toggle('selected', b.dataset.fighter === myFighter);
    });

    const myReady = online.role === 'host' ? lobbyState.p1Ready : lobbyState.p2Ready;
    btnLobbyReady.textContent = myReady ? 'AGUARDANDO OPONENTE...' : 'PRONTO PARA LUTAR!';
  }

  function openOnlineModal() {
    screen = 'lobby';
    mode = 'online';
    onlineModal.classList.remove('hidden');
    connectView.classList.remove('hidden');
    lobbyView.classList.add('hidden');
    roomCodeBox.classList.add('hidden');
    roomCodeInput.value = '';
    setOnlineStatus('CRIE UMA SALA OU ENTRE COM UM CÓDIGO');
  }

  function closeOnlineModal(disconnectPeer = true) {
    onlineModal.classList.add('hidden');
    if (disconnectPeer) {
      online.disconnect();
      audio.stopBgm();
      screen = 'title';
    }
  }

  function startMatch() {
    input.clearBuffers();
    sim = new FightSimulation(p1Id, p2Id, mode, audio);
    screen = 'fight';
    audio.startBgm();
  }

  function checkAndStartOnlineMatch() {
    if (online.role === 'host' && lobbyState.p1Ready && lobbyState.p2Ready) {
      p1Id = lobbyState.p1Id;
      p2Id = lobbyState.p2Id;
      arenaId = lobbyState.arenaId;
      online.send({ type: 'start_match', p1Id, p2Id, arenaId });
      closeOnlineModal(false);
      vsTimer = 95;
      screen = 'vs';
      audio.menuConfirm();
    }
  }

  // Wire OnlineManager callbacks
  online.onStatus = (msg, isError) => setOnlineStatus(msg, isError);

  online.onConnected = (role) => {
    connectView.classList.add('hidden');
    lobbyView.classList.remove('hidden');
    lobbyRoleBadge.textContent = role === 'host' ? 'VOCÊ: P1 (HOST)' : 'VOCÊ: P2 (CONVIDADO)';
    lobbyRoomBadge.textContent = `SALA: ${online.roomCode}`;
    lobbyState.p1Ready = false;
    lobbyState.p2Ready = false;
    renderLobbyDom();
    if (role === 'host') {
      online.send({ type: 'lobby', state: lobbyState });
    }
    audio.menuConfirm();
  };

  online.onDisconnected = () => {
    audio.stopBgm();
    if (screen === 'fight' || screen === 'vs' || screen === 'result') {
      openOnlineModal();
      setOnlineStatus('OPONENTE DESCONECTOU DA SALA.', true);
    } else {
      connectView.classList.remove('hidden');
      lobbyView.classList.add('hidden');
    }
  };

  online.onPacket = (pkt) => {
    if (pkt.type === 'lobby' && online.role === 'guest') {
      Object.assign(lobbyState, pkt.state);
      renderLobbyDom();
    } else if (pkt.type === 'guest_pick' && online.role === 'host') {
      lobbyState.p2Id = pkt.p2Id;
      lobbyState.p2Ready = pkt.p2Ready;
      renderLobbyDom();
      online.send({ type: 'lobby', state: lobbyState });
      checkAndStartOnlineMatch();
    } else if (pkt.type === 'start_match') {
      p1Id = pkt.p1Id;
      p2Id = pkt.p2Id;
      arenaId = pkt.arenaId;
      closeOnlineModal(false);
      vsTimer = 95;
      screen = 'vs';
      audio.menuConfirm();
    } else if (pkt.type === 'input' && online.role === 'host' && sim) {
      sim.setRemoteP2Input(pkt.snap, pkt.specialPressed);
    } else if (pkt.type === 'state' && online.role === 'guest' && sim) {
      sim.applyNetworkState(pkt.data);
    } else if (pkt.type === 'rematch') {
      startMatch();
    }
  };

  // Wire Online Modal button events
  btnOnlineClose.addEventListener('click', () => closeOnlineModal(true));

  btnCreateRoom.addEventListener('click', () => {
    audio.unlock();
    audio.menuConfirm();
    online.createRoom();
    roomCodeDisplay.textContent = online.roomCode;
    roomCodeBox.classList.remove('hidden');
  });

  btnCopyCode.addEventListener('click', async () => {
    if (!online.roomCode) return;
    try {
      await navigator.clipboard.writeText(online.roomCode);
      btnCopyCode.textContent = 'COPIADO!';
      setTimeout(() => {
        btnCopyCode.textContent = 'COPIAR';
      }, 1500);
    } catch {
      btnCopyCode.textContent = online.roomCode;
    }
  });

  btnJoinRoom.addEventListener('click', () => {
    audio.unlock();
    audio.menuConfirm();
    online.joinRoom(roomCodeInput.value);
  });

  roomCodeInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      audio.unlock();
      online.joinRoom(roomCodeInput.value);
    }
  });

  lobbyRosterBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const fid = btn.dataset.fighter as FighterId;
      if (!fid) return;
      audio.menuMove();
      if (online.role === 'host') {
        lobbyState.p1Id = fid;
        lobbyState.p1Ready = false;
        online.send({ type: 'lobby', state: lobbyState });
      } else if (online.role === 'guest') {
        lobbyState.p2Id = fid;
        lobbyState.p2Ready = false;
        online.send({ type: 'guest_pick', p2Id: fid, p2Ready: false });
      }
      renderLobbyDom();
    });
  });

  btnLobbyArena.addEventListener('click', () => {
    if (online.role !== 'host') return;
    audio.menuMove();
    lobbyState.arenaId =
      arenaIds[(arenaIds.indexOf(lobbyState.arenaId) + 1) % arenaIds.length];
    online.send({ type: 'lobby', state: lobbyState });
    renderLobbyDom();
  });

  btnLobbyReady.addEventListener('click', () => {
    audio.menuConfirm();
    if (online.role === 'host') {
      lobbyState.p1Ready = !lobbyState.p1Ready;
      online.send({ type: 'lobby', state: lobbyState });
      renderLobbyDom();
      checkAndStartOnlineMatch();
    } else if (online.role === 'guest') {
      lobbyState.p2Ready = !lobbyState.p2Ready;
      online.send({
        type: 'guest_pick',
        p2Id: lobbyState.p2Id,
        p2Ready: lobbyState.p2Ready,
      });
      renderLobbyDom();
    }
  });

  function update() {
    tick++;
    input.beginFrame();

    const t = input.touch.getState();

    const up = input.isCodePressed('ArrowUp') || input.isCodePressed('KeyW') || t.upPressed;
    const down = input.isCodePressed('ArrowDown') || input.isCodePressed('KeyS') || t.downPressed;
    const left = input.isCodePressed('ArrowLeft') || input.isCodePressed('KeyA') || t.leftPressed;
    const right = input.isCodePressed('ArrowRight') || input.isCodePressed('KeyD') || t.rightPressed;
    const confirm =
      input.isCodePressed('Enter') ||
      input.isCodePressed('Space') ||
      input.isCodePressed('KeyU') ||
      t.lpPressed ||
      t.hpPressed ||
      t.lkPressed ||
      t.hkPressed ||
      t.specialPressed;
    const back = input.isCodePressed('Escape') || input.isCodePressed('Backspace') || t.menuPressed;

    if (up || down || left || right || confirm) {
      audio.unlock();
    }

    const mReservedForSpecial =
      screen === 'fight' &&
      (p1Id === 'sukuna' || p2Id === 'sukuna' || p1Id === 'light' || p2Id === 'light' || p1Id === 'madara' || p2Id === 'madara');
    if ((!mReservedForSpecial && input.isCodePressed('KeyM')) || t.mutePressed) {
      const isMuted = audio.toggleMute();
      input.touch.setMutedIcon(isMuted);
      if (!isMuted && screen === 'fight') audio.startBgm();
    }

    if (screen === 'title') {
      if (up) {
        titleIdx = (titleIdx + 3) % 4;
        audio.menuMove();
      } else if (down) {
        titleIdx = (titleIdx + 1) % 4;
        audio.menuMove();
      } else if (confirm) {
        audio.menuConfirm();
        if (titleIdx === 2) {
          openOnlineModal();
        } else {
          mode = titleIdx === 0 ? 'cpu' : titleIdx === 1 ? 'versus' : 'training';
          selectStep = 'p1';
          screen = 'select';
        }
      }
      renderer.renderTitle(titleIdx, tick);
    } else if (screen === 'lobby') {
      renderer.renderTitle(titleIdx, tick);
      if (back) {
        closeOnlineModal(true);
      }
    } else if (screen === 'select') {
      if (back) {
        if (selectStep === 'arena') selectStep = 'p2';
        else if (selectStep === 'p2') selectStep = 'p1';
        else screen = 'title';
        audio.menuMove();
      } else if (selectStep === 'p1') {
        if (left) {
          p1Id = roster[(roster.indexOf(p1Id) + roster.length - 1) % roster.length];
          audio.menuMove();
        } else if (right) {
          p1Id = roster[(roster.indexOf(p1Id) + 1) % roster.length];
          audio.menuMove();
        } else if (confirm) {
          selectStep = 'p2';
          audio.menuConfirm();
        }
      } else if (selectStep === 'p2') {
        if (left) {
          p2Id = roster[(roster.indexOf(p2Id) + roster.length - 1) % roster.length];
          audio.menuMove();
        } else if (right) {
          p2Id = roster[(roster.indexOf(p2Id) + 1) % roster.length];
          audio.menuMove();
        } else if (confirm) {
          selectStep = 'arena';
          audio.menuConfirm();
        }
      } else if (selectStep === 'arena') {
        if (up || down || left || right) {
          arenaId = arenaIds[(arenaIds.indexOf(arenaId) + 1) % arenaIds.length];
          audio.menuMove();
        } else if (confirm) {
          audio.menuConfirm();
          vsTimer = 95;
          screen = 'vs';
        }
      }
      renderer.renderSelect(mode, p1Id, p2Id, arenaId, selectStep, tick);
    } else if (screen === 'vs') {
      vsTimer--;
      renderer.renderVsSplash(p1Id, p2Id, arenaId);
      if (vsTimer <= 0 || (mode !== 'online' && confirm)) {
        startMatch();
      }
    } else if (screen === 'fight' && sim) {
      if (input.isCodePressed('Escape') || t.menuPressed) {
        audio.stopBgm();
        if (mode === 'online') {
          online.disconnect();
        }
        screen = 'title';
        audio.menuMove();
      } else {
        if (mode === 'training' && input.isCodePressed('KeyH')) {
          sim.showHitboxes = !sim.showHitboxes;
          audio.menuMove();
        }

        if (mode === 'online' && online.role === 'guest') {
          // Guest streams local P1 keyboard/touch controls to Host
          const guestSnap = input.getSnapshot(0, true);
          online.send({
            type: 'input',
            snap: guestSnap,
            specialPressed: t.specialPressed,
          });
        } else {
          // Local modes OR Online Host runs authoritative 60fps simulation
          sim.update(input);
          if (mode === 'online' && online.role === 'host' && tick % 2 === 0) {
            online.send({ type: 'state', data: sim.exportNetworkState() });
          }
        }

        renderer.renderFight(
          sim,
          arenaId,
          input.history[0],
          audio.muted,
          tick,
          mode === 'online' ? online.pingMs : undefined
        );

        if (sim.phase === 'match_over') {
          resultIdx = 0;
          screen = 'result';
          audio.stopBgm();
        }
      }
    } else if (screen === 'result' && sim) {
      if (mode !== 'online' || online.role === 'host') {
        sim.update(input);
      }
      renderer.renderFight(
        sim,
        arenaId,
        input.history[0],
        audio.muted,
        tick,
        mode === 'online' ? online.pingMs : undefined
      );
      renderer.renderResultOverlay(sim, resultIdx);

      if (up) {
        resultIdx = (resultIdx + 2) % 3;
        audio.menuMove();
      } else if (down) {
        resultIdx = (resultIdx + 1) % 3;
        audio.menuMove();
      } else if (confirm) {
        audio.menuConfirm();
        if (resultIdx === 0) {
          if (mode === 'online') {
            online.send({ type: 'rematch' });
          }
          startMatch();
        } else if (resultIdx === 1) {
          if (mode === 'online') {
            lobbyState.p1Ready = false;
            lobbyState.p2Ready = false;
            screen = 'lobby';
            onlineModal.classList.remove('hidden');
            connectView.classList.add('hidden');
            lobbyView.classList.remove('hidden');
            renderLobbyDom();
          } else {
            selectStep = 'p1';
            screen = 'select';
          }
        } else {
          if (mode === 'online') online.disconnect();
          screen = 'title';
        }
      }
    }

    input.endFrame();
  }

  // Fixed 60fps loop
  const STEP = 1000 / 60;
  let lastTime = performance.now();
  let acc = 0;

  function loop(now: number) {
    const dt = Math.min(50, now - lastTime);
    lastTime = now;
    acc += dt;
    while (acc >= STEP) {
      update();
      acc -= STEP;
    }
    requestAnimationFrame(loop);
  }

  requestAnimationFrame(loop);
}

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function setupPwa() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    });
  }

  let deferredPrompt: BeforeInstallPromptEvent | null = null;
  const installBtn = document.getElementById('btn-install-pwa');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e as BeforeInstallPromptEvent;
    installBtn?.classList.add('visible');
  });

  installBtn?.addEventListener('click', async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    await deferredPrompt.userChoice;
    deferredPrompt = null;
    installBtn.classList.remove('visible');
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    installBtn?.classList.remove('visible');
  });
}

setupPwa();

bootstrap().catch((err) => {
  console.error(err);
});
