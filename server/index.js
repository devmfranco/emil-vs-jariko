import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3001);
const MAX_PLAYERS = 8;
const CHAR_IDS = ['emil', 'jariko', 'chichi', 'melo', 'boby', 'rana', 'lola', 'michi'];

const app = express();
app.use(cors());
app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.size }));

// Serve built client in production if dist/ exists
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => res.sendFile(path.join(distDir, 'index.html')));
}

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingInterval: 10000,
  pingTimeout: 20000
});

/** @type {Map<string, any>} */
const rooms = new Map();

function randomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  do {
    code = '';
    for (let i = 0; i < 4; i++) code += chars[Math.floor(Math.random() * chars.length)];
  } while (rooms.has(code));
  return code;
}

function nextFreeChar(room) {
  const used = new Set(room.players.map((p) => p.characterId));
  return CHAR_IDS.find((c) => !used.has(c)) || CHAR_IDS[room.players.length % CHAR_IDS.length];
}

function assignTeams(room) {
  room.players.forEach((p, idx) => {
    p.slotIndex = idx;
    if (room.modeId === 'equipos') {
      p.team = idx % 2 === 0 ? 1 : 2;
    } else {
      p.team = 0;
    }
  });
}

function broadcastRoom(room) {
  io.to(room.code).emit('room:update', {
    code: room.code,
    modeId: room.modeId,
    stageId: room.stageId || 'patio',
    status: room.status,
    maxPlayers: MAX_PLAYERS,
    hostId: room.hostId,
    botCount: room.botCount,
    players: room.players
  });
}

io.on('connection', (socket) => {
  let currentCode = null;

  function leaveCurrentRoom() {
    if (!currentCode) return;
    const room = rooms.get(currentCode);
    if (!room) {
      currentCode = null;
      return;
    }
    room.players = room.players.filter((p) => p.id !== socket.id);
    socket.leave(currentCode);
    if (room.players.length === 0) {
      rooms.delete(currentCode);
    } else {
      if (room.hostId === socket.id) {
        room.hostId = room.players[0].id;
        room.players[0].isHost = true;
      }
      assignTeams(room);
      broadcastRoom(room);
      io.to(room.code).emit('player:left', { id: socket.id });
    }
    currentCode = null;
  }

  socket.on('room:create', ({ name, characterId, modeId, stageId } = {}, cb) => {
    leaveCurrentRoom();
    const code = randomCode();
    const player = {
      id: socket.id,
      name: (String(name || 'Jugador 1')).slice(0, 16),
      characterId: CHAR_IDS.includes(characterId) ? characterId : 'emil',
      team: modeId === 'equipos' ? 1 : 0,
      ready: true,
      isHost: true,
      isBot: false,
      slotIndex: 0
    };
    const room = {
      code,
      modeId: modeId || 'smash',
      stageId: stageId || 'patio',
      status: 'lobby',
      hostId: socket.id,
      botCount: 0,
      players: [player]
    };
    rooms.set(code, room);
    currentCode = code;
    socket.join(code);
    if (cb) cb({ ok: true, code, playerId: socket.id });
    broadcastRoom(room);
  });

  socket.on('room:join', ({ code, name } = {}, cb) => {
    const cleanCode = String(code || '').trim().toUpperCase();
    const room = rooms.get(cleanCode);
    if (!room) {
      if (cb) cb({ ok: false, error: `La sala ${cleanCode} no existe.` });
      return;
    }
    if (room.players.length >= MAX_PLAYERS) {
      if (cb) cb({ ok: false, error: `La sala ${cleanCode} está llena (máx ${MAX_PLAYERS}).` });
      return;
    }
    if (room.status === 'playing') {
      if (cb) cb({ ok: false, error: 'Esa sala ya está peleando. Espera a que termine.' });
      return;
    }

    leaveCurrentRoom();
    const player = {
      id: socket.id,
      name: (String(name || `Jugador ${room.players.length + 1}`)).slice(0, 16),
      characterId: nextFreeChar(room),
      team: 0,
      ready: true,
      isHost: false,
      isBot: false,
      slotIndex: room.players.length
    };
    room.players.push(player);
    // Clamp bots so total <= 8
    room.botCount = Math.min(room.botCount, Math.max(0, MAX_PLAYERS - room.players.length));
    assignTeams(room);
    currentCode = cleanCode;
    socket.join(cleanCode);
    if (cb) cb({ ok: true, code: cleanCode, playerId: socket.id });
    broadcastRoom(room);
  });

  socket.on('room:selectChar', ({ characterId, team } = {}) => {
    const room = rooms.get(currentCode);
    if (!room) return;
    const p = room.players.find((pl) => pl.id === socket.id);
    if (!p) return;
    if (CHAR_IDS.includes(characterId)) p.characterId = characterId;
    if (room.modeId === 'equipos' && (team === 1 || team === 2)) p.team = team;
    broadcastRoom(room);
  });

  socket.on('room:config', ({ modeId, stageId, botCount } = {}) => {
    const room = rooms.get(currentCode);
    if (!room || room.hostId !== socket.id) return;
    if (modeId) room.modeId = modeId;
    if (stageId) room.stageId = stageId;
    if (typeof botCount === 'number') {
      room.botCount = Math.max(0, Math.min(MAX_PLAYERS - room.players.length, Math.floor(botCount)));
    }
    assignTeams(room);
    broadcastRoom(room);
  });

  socket.on('room:start', () => {
    const room = rooms.get(currentCode);
    if (!room || room.hostId !== socket.id) return;
    if (room.players.length + room.botCount < 2) {
      room.botCount = 1;
    }
    room.status = 'playing';
    broadcastRoom(room);
    io.to(room.code).emit('match:start', {
      modeId: room.modeId,
      stageId: room.stageId || 'patio',
      players: room.players,
      botCount: room.botCount,
      hostId: room.hostId,
      seed: Date.now()
    });
  });

  socket.on('room:backToLobby', () => {
    const room = rooms.get(currentCode);
    if (!room || room.hostId !== socket.id) return;
    room.status = 'lobby';
    broadcastRoom(room);
  });

  // Real-time player movement & animation state (~20Hz)
  socket.on('player:state', (payload) => {
    if (!currentCode) return;
    socket.to(currentCode).emit('player:state', { ...payload, id: socket.id });
  });

  // Combat events (hits, specials, taunts)
  socket.on('combat:event', (ev) => {
    if (!currentCode) return;
    socket.to(currentCode).emit('combat:event', { ...ev, fromId: socket.id });
  });

  // Host authoritative sync for bots, hazards, and timer
  socket.on('host:worldSync', (world) => {
    if (!currentCode) return;
    socket.to(currentCode).emit('host:worldSync', world);
  });

  socket.on('match:victory', (summary) => {
    const room = rooms.get(currentCode);
    if (!room) return;
    room.status = 'victory';
    io.to(room.code).emit('match:victory', summary);
  });

  socket.on('room:leave', () => leaveCurrentRoom());
  socket.on('disconnect', () => leaveCurrentRoom());
});

httpServer.listen(PORT, '0.0.0.0', () => {
  console.log(`Emil vs Jariko 8P Multiplayer Server running on http://localhost:${PORT}`);
});
