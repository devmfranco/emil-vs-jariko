import { io, Socket } from 'socket.io-client';
import Peer, { DataConnection } from 'peerjs';
import { CharacterId, GameModeId, RoomPlayerInfo, RoomState } from '../shared/types';
import { StageId } from '../shared/stages';

export interface NetworkCallbacks {
  onConnect: () => void;
  onDisconnect: () => void;
  onRoomUpdate: (room: RoomState) => void;
  onMatchStart: (data: { modeId: GameModeId; stageId?: StageId; players: RoomPlayerInfo[]; botCount: number; hostId: string; seed: number }) => void;
  onPlayerState: (data: any) => void;
  onCombatEvent: (ev: any) => void;
  onWorldSync: (world: any) => void;
  onMatchVictory: (summary: any) => void;
  onPlayerLeft: (id: string) => void;
}

const CHAR_IDS: CharacterId[] = ['emil', 'jariko', 'chichi', 'melo', 'boby', 'rana', 'lola', 'michi'];
const PEER_PREFIX = 'evj3d-room-';
const MAX_PLAYERS = 8;

const PEER_CONFIG = {
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' }
    ]
  }
};

function randomRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 4; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

/**
 * Dual-transport 8-player online client:
 * - Uses Socket.io when VITE_SERVER_URL is set or on localhost with local server
 * - Automatically uses serverless WebRTC (PeerJS star topology, up to 8 players)
 *   when deployed on Vercel or any static host — 100% online with zero backend needed!
 */
export class NetworkClient {
  private socket: Socket | null = null;
  private transport: 'socketio' | 'webrtc' = 'webrtc';

  // WebRTC (PeerJS) state
  private peer: Peer | null = null;
  private hostConn: DataConnection | null = null; // Guest -> Host
  private guestConns = new Map<string, DataConnection>(); // Host -> Guests

  public connected = false;
  public myId = '';
  public currentRoom: RoomState | null = null;
  private cbs: NetworkCallbacks;

  constructor(callbacks: NetworkCallbacks) {
    this.cbs = callbacks;
  }

  public connect() {
    const envUrl = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_SERVER_URL;
    const isLocalhost = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1' || window.location.hostname.startsWith('192.168.');

    if (envUrl || isLocalhost) {
      this.connectSocketIO(envUrl || undefined);
    } else {
      // Production static host (e.g. Vercel): WebRTC online ready immediately!
      this.enableWebRTCMode();
    }
  }

  private enableWebRTCMode() {
    if (this.socket) {
      this.socket.disconnect();
      this.socket = null;
    }
    this.transport = 'webrtc';
    this.connected = true;
    this.cbs.onConnect();
  }

  private connectSocketIO(serverUrl?: string) {
    this.transport = 'socketio';
    this.socket = io(serverUrl, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 2,
      timeout: 3500
    });

    this.socket.on('connect', () => {
      this.connected = true;
      this.myId = this.socket?.id || '';
      this.cbs.onConnect();
    });

    this.socket.on('connect_error', () => {
      // Automatic fallback to serverless WebRTC if Socket.io server isn't reachable!
      this.enableWebRTCMode();
    });

    this.socket.on('disconnect', () => {
      if (this.transport === 'socketio') {
        this.connected = false;
        this.cbs.onDisconnect();
      }
    });

    this.socket.on('room:update', (room: RoomState) => {
      this.currentRoom = room;
      this.cbs.onRoomUpdate(room);
    });

    this.socket.on('match:start', (data) => this.cbs.onMatchStart(data));
    this.socket.on('player:state', (data) => this.cbs.onPlayerState(data));
    this.socket.on('combat:event', (ev) => this.cbs.onCombatEvent(ev));
    this.socket.on('host:worldSync', (w) => this.cbs.onWorldSync(w));
    this.socket.on('match:victory', (s) => this.cbs.onMatchVictory(s));
    this.socket.on('player:left', ({ id }) => this.cbs.onPlayerLeft(id));
  }

  public isHost(): boolean {
    return !!(this.currentRoom && this.currentRoom.hostId === this.myId);
  }

  private cleanupPeer() {
    this.hostConn?.close();
    this.hostConn = null;
    for (const c of this.guestConns.values()) c.close();
    this.guestConns.clear();
    this.peer?.destroy();
    this.peer = null;
  }

  private broadcastWebRTC(msg: any, excludeId?: string) {
    for (const [pid, conn] of this.guestConns.entries()) {
      if (pid === excludeId) continue;
      if (conn.open) conn.send(msg);
    }
  }

  private assignWebRTCTeams() {
    if (!this.currentRoom) return;
    this.currentRoom.players.forEach((p, idx) => {
      p.slotIndex = idx;
      p.team = this.currentRoom!.modeId === 'equipos' ? (idx % 2 === 0 ? 1 : 2) : 0;
    });
  }

  private emitHostRoomUpdate() {
    if (!this.currentRoom) return;
    this.assignWebRTCTeams();
    this.broadcastWebRTC({ type: 'room:update', room: this.currentRoom });
    this.cbs.onRoomUpdate({ ...this.currentRoom, players: [...this.currentRoom.players] });
  }

  // =========================================================================
  // CREATE & JOIN ROOM (8 PLAYERS MAX)
  // =========================================================================
  public createRoom(name: string, characterId: CharacterId, modeId: GameModeId, stageId: StageId = 'patio'): Promise<{ ok: boolean; code?: string; error?: string }> {
    if (this.transport === 'socketio' && this.socket?.connected) {
      return new Promise((resolve) => {
        this.socket!.emit('room:create', { name, characterId, modeId, stageId }, (res: { ok: boolean; code?: string; error?: string }) => {
          resolve(res || { ok: false, error: 'Error creando sala' });
        });
      });
    }

    // Serverless WebRTC Host
    return new Promise((resolve) => {
      this.cleanupPeer();
      const code = randomRoomCode();
      const peerId = `${PEER_PREFIX}${code}`;
      const peer = new Peer(peerId, PEER_CONFIG);
      this.peer = peer;

      const timeout = window.setTimeout(() => {
        resolve({ ok: false, error: 'No se pudo conectar al servidor WebRTC. Intenta de nuevo.' });
      }, 10000);

      peer.on('open', (id) => {
        window.clearTimeout(timeout);
        this.myId = id;
        const hostPlayer: RoomPlayerInfo = {
          id,
          name: (name || 'Anfitrión').slice(0, 16),
          characterId,
          team: modeId === 'equipos' ? 1 : 0,
          ready: true,
          isHost: true,
          isBot: false,
          slotIndex: 0
        };
        this.currentRoom = {
          code,
          modeId,
          stageId,
          status: 'lobby',
          maxPlayers: MAX_PLAYERS,
          hostId: id,
          botCount: 0,
          players: [hostPlayer]
        };
        this.emitHostRoomUpdate();
        resolve({ ok: true, code });
      });

      peer.on('error', (err) => {
        window.clearTimeout(timeout);
        resolve({ ok: false, error: `Error de red (${err.type}). Intenta de nuevo.` });
      });

      // Handle incoming guest connections (up to 7 guests = 8 total!)
      peer.on('connection', (conn) => {
        conn.on('data', (raw: any) => {
          if (!raw || typeof raw !== 'object' || !this.currentRoom) return;

          if (raw.type === 'join') {
            if (this.currentRoom.players.length >= MAX_PLAYERS) {
              conn.send({ type: 'join:err', error: 'La sala está llena (máx 8 jugadores).' });
              return;
            }
            if (this.currentRoom.status === 'playing') {
              conn.send({ type: 'join:err', error: 'La sala ya está peleando.' });
              return;
            }
            const used = new Set(this.currentRoom.players.map((p) => p.characterId));
            const freeChar = CHAR_IDS.find((c) => !used.has(c)) || CHAR_IDS[this.currentRoom.players.length % CHAR_IDS.length];
            const guest: RoomPlayerInfo = {
              id: conn.peer,
              name: String(raw.name || `Jugador ${this.currentRoom.players.length + 1}`).slice(0, 16),
              characterId: freeChar,
              team: 0,
              ready: true,
              isHost: false,
              isBot: false,
              slotIndex: this.currentRoom.players.length
            };
            this.guestConns.set(conn.peer, conn);
            this.currentRoom.players.push(guest);
            this.currentRoom.botCount = Math.min(this.currentRoom.botCount, Math.max(0, MAX_PLAYERS - this.currentRoom.players.length));
            conn.send({ type: 'join:ok', playerId: conn.peer, code: this.currentRoom.code });
            this.emitHostRoomUpdate();
          } else if (raw.type === 'selectChar') {
            const p = this.currentRoom.players.find((pl) => pl.id === conn.peer);
            if (p && CHAR_IDS.includes(raw.characterId)) {
              p.characterId = raw.characterId;
              this.emitHostRoomUpdate();
            }
          } else if (raw.type === 'player:state') {
            const st = { ...raw.state, id: conn.peer };
            this.cbs.onPlayerState(st);
            this.broadcastWebRTC({ type: 'player:state', state: st }, conn.peer);
          } else if (raw.type === 'combat:event') {
            const ev = { ...raw.ev, fromId: conn.peer };
            this.cbs.onCombatEvent(ev);
            this.broadcastWebRTC({ type: 'combat:event', ev }, conn.peer);
          }
        });

        conn.on('close', () => {
          this.guestConns.delete(conn.peer);
          if (this.currentRoom) {
            this.currentRoom.players = this.currentRoom.players.filter((p) => p.id !== conn.peer);
            this.emitHostRoomUpdate();
            this.cbs.onPlayerLeft(conn.peer);
            this.broadcastWebRTC({ type: 'player:left', id: conn.peer });
          }
        });
      });
    });
  }

  public joinRoom(code: string, name: string): Promise<{ ok: boolean; code?: string; error?: string }> {
    const clean = code.trim().toUpperCase();
    if (this.transport === 'socketio' && this.socket?.connected) {
      return new Promise((resolve) => {
        this.socket!.emit('room:join', { code: clean, name }, (res: { ok: boolean; code?: string; error?: string }) => {
          resolve(res || { ok: false, error: 'Error uniéndose' });
        });
      });
    }

    // Serverless WebRTC Guest
    return new Promise((resolve) => {
      this.cleanupPeer();
      const peer = new Peer(PEER_CONFIG);
      this.peer = peer;
      let settled = false;

      const finish = (res: { ok: boolean; code?: string; error?: string }) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(res);
      };

      const timer = window.setTimeout(() => {
        finish({ ok: false, error: `No se encontró la sala ${clean}. Verifica el código.` });
      }, 9000);

      peer.on('open', (id) => {
        this.myId = id;
        const conn = peer.connect(`${PEER_PREFIX}${clean}`, { reliable: true });
        this.hostConn = conn;

        conn.on('open', () => {
          conn.send({ type: 'join', name });
        });

        conn.on('data', (raw: any) => {
          if (!raw || typeof raw !== 'object') return;
          if (raw.type === 'join:ok') {
            finish({ ok: true, code: raw.code });
          } else if (raw.type === 'join:err') {
            finish({ ok: false, error: raw.error });
          } else if (raw.type === 'room:update') {
            this.currentRoom = raw.room;
            this.cbs.onRoomUpdate(raw.room);
          } else if (raw.type === 'match:start') {
            this.cbs.onMatchStart(raw.data);
          } else if (raw.type === 'player:state') {
            this.cbs.onPlayerState(raw.state);
          } else if (raw.type === 'combat:event') {
            this.cbs.onCombatEvent(raw.ev);
          } else if (raw.type === 'host:worldSync') {
            this.cbs.onWorldSync(raw.world);
          } else if (raw.type === 'match:victory') {
            this.cbs.onMatchVictory(raw.summary);
          } else if (raw.type === 'player:left') {
            this.cbs.onPlayerLeft(raw.id);
          }
        });

        conn.on('error', () => finish({ ok: false, error: `Error conectando a la sala ${clean}.` }));
      });

      peer.on('error', () => finish({ ok: false, error: `No existe la sala ${clean}.` }));
    });
  }

  public selectCharacter(characterId: CharacterId, team?: 1 | 2) {
    if (this.transport === 'socketio') {
      this.socket?.emit('room:selectChar', { characterId, team });
      return;
    }
    if (this.isHost() && this.currentRoom) {
      const me = this.currentRoom.players.find((p) => p.id === this.myId);
      if (me) {
        me.characterId = characterId;
        this.emitHostRoomUpdate();
      }
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'selectChar', characterId });
    }
  }

  public updateRoomConfig(cfg: { modeId?: GameModeId; stageId?: StageId; botCount?: number }) {
    if (this.transport === 'socketio') {
      this.socket?.emit('room:config', cfg);
      return;
    }
    if (this.isHost() && this.currentRoom) {
      if (cfg.modeId) this.currentRoom.modeId = cfg.modeId;
      if (cfg.stageId) this.currentRoom.stageId = cfg.stageId;
      if (typeof cfg.botCount === 'number') {
        this.currentRoom.botCount = Math.max(0, Math.min(MAX_PLAYERS - this.currentRoom.players.length, cfg.botCount));
      }
      this.emitHostRoomUpdate();
    }
  }

  public startMatch() {
    if (this.transport === 'socketio') {
      this.socket?.emit('room:start');
      return;
    }
    if (this.isHost() && this.currentRoom) {
      if (this.currentRoom.players.length + this.currentRoom.botCount < 2) {
        this.currentRoom.botCount = 1;
      }
      this.currentRoom.status = 'playing';
      const data = {
        modeId: this.currentRoom.modeId,
        stageId: (this.currentRoom.stageId || 'patio') as StageId,
        players: this.currentRoom.players,
        botCount: this.currentRoom.botCount,
        hostId: this.currentRoom.hostId,
        seed: Date.now()
      };
      this.broadcastWebRTC({ type: 'match:start', data });
      this.cbs.onMatchStart(data);
    }
  }

  public leaveRoom() {
    if (this.transport === 'socketio') {
      this.socket?.emit('room:leave');
    } else {
      this.cleanupPeer();
    }
    this.currentRoom = null;
  }

  public sendPlayerState(state: any) {
    if (this.transport === 'socketio') {
      this.socket?.emit('player:state', state);
      return;
    }
    if (this.isHost()) {
      this.broadcastWebRTC({ type: 'player:state', state: { ...state, id: this.myId } });
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'player:state', state });
    }
  }

  public sendCombatEvent(ev: any) {
    if (this.transport === 'socketio') {
      this.socket?.emit('combat:event', ev);
      return;
    }
    if (this.isHost()) {
      this.broadcastWebRTC({ type: 'combat:event', ev: { ...ev, fromId: this.myId } });
    } else if (this.hostConn?.open) {
      this.hostConn.send({ type: 'combat:event', ev });
    }
  }

  public sendWorldSync(world: any) {
    if (this.transport === 'socketio') {
      this.socket?.emit('host:worldSync', world);
      return;
    }
    if (this.isHost()) {
      this.broadcastWebRTC({ type: 'host:worldSync', world });
    }
  }

  public sendVictory(summary: any) {
    if (this.transport === 'socketio') {
      this.socket?.emit('match:victory', summary);
      return;
    }
    if (this.isHost()) {
      if (this.currentRoom) this.currentRoom.status = 'victory';
      this.broadcastWebRTC({ type: 'match:victory', summary });
    }
  }
}
