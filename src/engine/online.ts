import Peer, { DataConnection } from 'peerjs';
import {
  ArenaId,
  BeamEffect,
  FighterAction,
  FighterId,
  InputSnapshot,
  Projectile,
  SpeechBubble,
} from '../types';

export type OnlineRole = 'host' | 'guest' | null;

export interface LobbyState {
  p1Id: FighterId;
  p2Id: FighterId;
  arenaId: ArenaId;
  p1Ready: boolean;
  p2Ready: boolean;
}

export interface NetFighterSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  hp: number;
  displayHp: number;
  meter: number;
  roundsWon: number;
  action: FighterAction;
  actionFrame: number;
  stunFrames: number;
  walkDistance: number;
  comboCount: number;
  flashFrames: number;
  m16ShotsFired?: number;
  muzzleFlashFrames?: number;
  ogreComboStep?: number;
  redAuraFrames?: number;
  standOn?: boolean;
  standAttackPose?: string;
  standAttackX?: number;
  standAttackTimer?: number;
  oraCount?: number;
  blackFlashPhase?: 'dash' | 'hit' | 'whiff';
  blackFlashHit?: boolean;
  bloodNotePhase?: 'dash' | 'write' | 'whiff';
  sharinganOn?: boolean;
  susanooFrames?: number;
}

export interface NetworkFightState {
  fighters: [NetFighterSnapshot, NetFighterSnapshot];
  projectiles: Projectile[];
  beams: BeamEffect[];
  speechBubbles?: SpeechBubble[];
  roundNumber: number;
  phase: 'intro' | 'fighting' | 'ko_slowmo' | 'round_over' | 'match_over';
  roundTimerFrames: number;
  bannerText: string;
  bannerSubtext: string;
  winnerSlot: 0 | 1 | null;
  superFlashFrames: number;
  timeStopFrames?: number;
  timeStopSlot?: 0 | 1 | null;
  domainFrames?: number;
  domainSlot?: 0 | 1 | null;
  shakeFrames: number;
  shakeIntensity: number;
  sfxEvents: string[];
}

export type NetPacket =
  | { type: 'lobby'; state: LobbyState }
  | { type: 'guest_pick'; p2Id: FighterId; p2Ready: boolean }
  | { type: 'start_match'; p1Id: FighterId; p2Id: FighterId; arenaId: ArenaId }
  | { type: 'input'; snap: InputSnapshot; specialPressed: boolean }
  | { type: 'state'; data: NetworkFightState }
  | { type: 'rematch' }
  | { type: 'ping'; t: number }
  | { type: 'pong'; t: number };

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const PEER_PREFIX = 'richa-room-';

function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 5; i++) {
    out += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return out;
}

export class OnlineManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private pingTimer: number | null = null;

  public role: OnlineRole = null;
  public roomCode = '';
  public connected = false;
  public pingMs = 0;

  public onStatus?: (msg: string, isError?: boolean) => void;
  public onConnected?: (role: 'host' | 'guest') => void;
  public onDisconnected?: () => void;
  public onPacket?: (pkt: NetPacket) => void;

  private createPeerConfig() {
    return {
      debug: 0,
      config: {
        iceServers: [
          { urls: 'stun:stun.l.google.com:19302' },
          { urls: 'stun:stun1.l.google.com:19302' },
        ],
      },
    };
  }

  public createRoom(): void {
    this.disconnect();
    this.role = 'host';
    this.roomCode = generateRoomCode();
    const peerId = `${PEER_PREFIX}${this.roomCode}`;
    this.onStatus?.('CRIANDO SALA...');

    const peer = new Peer(peerId, this.createPeerConfig());
    this.peer = peer;

    peer.on('open', () => {
      this.onStatus?.(`SALA CRIADA! CÓDIGO: ${this.roomCode} — AGUARDANDO OPONENTE...`);
    });

    peer.on('connection', (conn) => {
      if (this.conn && this.conn.open) {
        conn.close();
        return;
      }
      this.attachConnection(conn);
    });

    peer.on('error', (err) => {
      this.onStatus?.(`ERRO NA SALA: ${err.type || err.message}`, true);
    });
  }

  public joinRoom(rawCode: string): void {
    const code = rawCode.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this.onStatus?.('DIGITE UM CÓDIGO DE SALA VÁLIDO (5 LETRAS/NÚMEROS).', true);
      return;
    }

    this.disconnect();
    this.role = 'guest';
    this.roomCode = code;
    this.onStatus?.(`CONECTANDO NA SALA ${code}...`);

    const peer = new Peer(this.createPeerConfig());
    this.peer = peer;

    peer.on('open', () => {
      const conn = peer.connect(`${PEER_PREFIX}${code}`, {
        reliable: false,
        serialization: 'json',
      });
      this.attachConnection(conn);
    });

    peer.on('error', (err) => {
      if (err.type === 'peer-unavailable') {
        this.onStatus?.(`SALA "${code}" NÃO ENCONTRADA! VERIFIQUE O CÓDIGO.`, true);
      } else {
        this.onStatus?.(`ERRO AO CONECTAR: ${err.type || err.message}`, true);
      }
    });
  }

  private attachConnection(conn: DataConnection): void {
    this.conn = conn;

    conn.on('open', () => {
      this.connected = true;
      this.onStatus?.('CONECTADO! ESCOLHAM SEUS LUTADORES.');
      if (this.role) {
        this.onConnected?.(this.role);
      }
      this.startPingLoop();
    });

    conn.on('data', (raw) => {
      const pkt = raw as NetPacket;
      if (!pkt || typeof pkt !== 'object') return;
      if (pkt.type === 'ping') {
        this.send({ type: 'pong', t: pkt.t });
        return;
      }
      if (pkt.type === 'pong') {
        this.pingMs = Math.max(1, Math.round(performance.now() - pkt.t));
        return;
      }
      this.onPacket?.(pkt);
    });

    conn.on('close', () => {
      const wasConnected = this.connected;
      this.connected = false;
      this.stopPingLoop();
      if (wasConnected) {
        this.onStatus?.('OPONENTE DESCONECTOU.', true);
        this.onDisconnected?.();
      }
    });

    conn.on('error', (err) => {
      this.onStatus?.(`ERRO DE CONEXÃO: ${err.message}`, true);
    });
  }

  public send(pkt: NetPacket): void {
    if (this.conn && this.conn.open) {
      this.conn.send(pkt);
    }
  }

  private startPingLoop(): void {
    this.stopPingLoop();
    this.pingTimer = window.setInterval(() => {
      if (this.connected) {
        this.send({ type: 'ping', t: performance.now() });
      }
    }, 1500);
  }

  private stopPingLoop(): void {
    if (this.pingTimer !== null) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public disconnect(): void {
    this.stopPingLoop();
    this.connected = false;
    this.pingMs = 0;
    if (this.conn) {
      try {
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.destroy();
      } catch {
        // ignore
      }
      this.peer = null;
    }
    this.role = null;
    this.roomCode = '';
  }
}
