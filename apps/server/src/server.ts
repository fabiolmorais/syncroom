import type { AddressInfo } from 'node:net';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import {
  CLOSE_REPLACED,
  CLOSE_ROOM_CLOSED,
  HISTORY_WINDOW_MS,
  MAX_MESSAGE_BYTES,
  parseClientMessage,
  trimHistory,
  type ClientMessage,
  type ErrorCode,
  type Media,
  type ServerMessage,
  type StampedState,
} from '@syncroom/protocol';
import type { ServerConfig } from './config.ts';
import {
  createRateCounter,
  generateRoomCode,
  issueHostToken,
  tokensMatch,
  verifyHostToken,
} from './rooms.ts';

const HOST_RATE_LIMIT = 10;
const VIEWER_RATE_LIMIT = 2;
const LIVENESS_INTERVAL_MS = 30_000;

interface Room {
  code: string;
  hostToken: string;
  host: WebSocket | null;
  viewers: Set<WebSocket>;
  media: Media | null;
  history: StampedState[];
  seq: number;
  closeTimer: NodeJS.Timeout | null;
}

interface Client {
  role: 'host' | 'viewer' | null;
  room: Room | null;
  countMessage: () => number;
  alive: boolean;
}

export interface RunningServer {
  port: number;
  close(): Promise<void>;
}

export interface ServerOptions {
  log?: (line: string) => void;
}

export function startServer(
  config: ServerConfig,
  { log = console.log }: ServerOptions = {},
): Promise<RunningServer> {
  const rooms = new Map<string, Room>();
  const clients = new Map<WebSocket, Client>();

  const wss = new WebSocketServer({
    port: config.port,
    maxPayload: MAX_MESSAGE_BYTES,
    verifyClient: ({ origin }, done) => {
      const allowed = config.allowedOrigins === null || config.allowedOrigins.includes(origin);
      done(allowed, 403);
    },
  });

  // Só contagens nos logs: nada de IP, código de sala ou conteúdo.
  const logCounts = (event: string) =>
    log(`[server] ${event} salas=${rooms.size} conexões=${clients.size}`);

  const withLatency = (fn: () => void) => {
    if (config.debugLatencyMs > 0) setTimeout(fn, config.debugLatencyMs);
    else fn();
  };

  const send = (ws: WebSocket, message: ServerMessage) => {
    const data = JSON.stringify(message);
    withLatency(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(data);
    });
  };

  const sendError = (ws: WebSocket, code: ErrorCode, message: string) =>
    send(ws, { type: 'error', code, message });

  const broadcastToViewers = (room: Room, message: ServerMessage) => {
    for (const viewer of room.viewers) send(viewer, message);
  };

  const notifyViewerCount = (room: Room) => {
    if (room.host) send(room.host, { type: 'viewers', count: room.viewers.size });
  };

  const welcome = (ws: WebSocket, room: Room, role: 'host' | 'viewer', hostToken?: string) => {
    const now = Date.now();
    room.history = trimHistory(room.history, now, HISTORY_WINDOW_MS);
    send(ws, {
      type: 'welcome',
      role,
      roomCode: room.code,
      ...(hostToken ? { hostToken } : {}),
      serverTime: now,
      viewers: room.viewers.size,
      ...(room.media ? { media: room.media } : {}),
      history: room.history,
    });
  };

  const closeRoom = (room: Room) => {
    rooms.delete(room.code);
    for (const viewer of room.viewers) {
      const client = clients.get(viewer);
      if (client) client.room = null;
      viewer.close(CLOSE_ROOM_CLOSED, 'ROOM_CLOSED');
    }
    room.viewers.clear();
    logCounts('sala fechada');
  };

  const attachHost = (ws: WebSocket, client: Client, room: Room) => {
    if (room.closeTimer) {
      clearTimeout(room.closeTimer);
      room.closeTimer = null;
    }
    // Uma aba nova do host substitui a antiga.
    if (room.host && room.host !== ws) {
      const previous = clients.get(room.host);
      if (previous) previous.room = null;
      room.host.close(CLOSE_REPLACED, 'REPLACED');
    }
    room.host = ws;
    client.role = 'host';
    client.room = room;
  };

  const newRoom = (code: string, hostToken: string): Room => {
    const room: Room = {
      code,
      hostToken,
      host: null,
      viewers: new Set(),
      media: null,
      history: [],
      seq: 0,
      closeTimer: null,
    };
    rooms.set(code, room);
    return room;
  };

  const handleHello = (ws: WebSocket, client: Client, msg: ClientMessage & { type: 'hello' }) => {
    if (client.role !== null) return sendError(ws, 'INVALID', 'hello já enviado');

    if (msg.role === 'host' && msg.roomCode === undefined) {
      const code = generateRoomCode((taken) => rooms.has(taken));
      const room = newRoom(code, issueHostToken(config.roomSecret, code));
      attachHost(ws, client, room);
      welcome(ws, room, 'host', room.hostToken);
      logCounts('sala criada');
      return;
    }

    if (msg.role === 'host') {
      const code = msg.roomCode;
      const token = msg.hostToken;
      if (code === undefined || token === undefined) {
        return sendError(ws, 'BAD_TOKEN', 'token do host inválido');
      }
      let room = rooms.get(code);
      if (
        room
          ? !tokensMatch(room.hostToken, token)
          : !verifyHostToken(config.roomSecret, code, token)
      ) {
        return sendError(ws, 'BAD_TOKEN', 'token do host inválido');
      }
      if (!room) {
        // Sala perdida num reinício do servidor (ou fechada por inatividade): o token prova que
        // é o mesmo host, então ela volta vazia e o host reenvia media e state.
        room = newRoom(code, token);
        logCounts('sala recriada');
      }
      attachHost(ws, client, room);
      welcome(ws, room, 'host');
      notifyViewerCount(room);
      return;
    }

    const room = msg.roomCode === undefined ? undefined : rooms.get(msg.roomCode);
    if (!room) return sendError(ws, 'ROOM_NOT_FOUND', 'sala não encontrada');
    if (room.viewers.size >= config.maxViewers) return sendError(ws, 'ROOM_FULL', 'sala cheia');
    room.viewers.add(ws);
    client.role = 'viewer';
    client.room = room;
    welcome(ws, room, 'viewer');
    notifyViewerCount(room);
  };

  const handleMessage = (ws: WebSocket, client: Client, msg: ClientMessage) => {
    if (msg.type === 'hello') return handleHello(ws, client, msg);

    const room = client.room;
    if (!room) return sendError(ws, 'INVALID', 'envie hello primeiro');

    if (msg.type === 'ping') {
      return send(ws, { type: 'pong', t0: msg.t0, serverTime: Date.now() });
    }

    if (client.role !== 'host') return sendError(ws, 'INVALID', 'só o host pode enviar isso');

    const now = Date.now();
    switch (msg.type) {
      case 'state': {
        room.seq += 1;
        const stamped: StampedState = {
          playing: msg.playing,
          position: msg.position,
          rate: msg.rate,
          serverTime: now,
          seq: room.seq,
        };
        room.history = trimHistory([...room.history, stamped], now, HISTORY_WINDOW_MS);
        broadcastToViewers(room, { type: 'state', ...stamped });
        return;
      }
      case 'media': {
        room.media = {
          platform: msg.platform,
          contentId: msg.contentId,
          title: msg.title,
          durationSec: msg.durationSec,
        };
        broadcastToViewers(room, msg);
        return;
      }
      case 'marker':
        broadcastToViewers(room, { type: 'marker', id: msg.id, serverTime: now });
        return;
    }
  };

  const handleClose = (ws: WebSocket) => {
    const client = clients.get(ws);
    clients.delete(ws);
    const room = client?.room;
    if (room && client.role === 'viewer') {
      room.viewers.delete(ws);
      notifyViewerCount(room);
    } else if (room && client.role === 'host' && room.host === ws) {
      room.host = null;
      room.closeTimer = setTimeout(() => closeRoom(room), config.roomCloseMs);
    }
    logCounts('desconexão');
  };

  wss.on('connection', (ws) => {
    const client: Client = {
      role: null,
      room: null,
      countMessage: createRateCounter(),
      alive: true,
    };
    clients.set(ws, client);

    ws.on('pong', () => {
      client.alive = true;
    });

    ws.on('message', (data: RawData, isBinary: boolean) => {
      const limit = client.role === 'host' ? HOST_RATE_LIMIT : VIEWER_RATE_LIMIT;
      const count = client.countMessage();
      if (count > limit) {
        // Avisa uma vez por janela; o resto é descartado em silêncio.
        if (count === limit + 1) sendError(ws, 'RATE_LIMIT', 'mensagens demais');
        return;
      }
      if (isBinary) return sendError(ws, 'INVALID', 'só texto');
      const parsed = parseClientMessage(data.toString());
      withLatency(() => {
        if (!parsed.ok) return sendError(ws, 'INVALID', parsed.error);
        if (clients.has(ws)) handleMessage(ws, client, parsed.message);
      });
    });

    ws.on('close', () => handleClose(ws));
    ws.on('error', () => ws.terminate());
  });

  // Derruba conexões que pararam de responder ao ping do protocolo WebSocket.
  const liveness = setInterval(() => {
    for (const [ws, client] of clients) {
      if (!client.alive) {
        ws.terminate();
        continue;
      }
      client.alive = false;
      ws.ping();
    }
  }, LIVENESS_INTERVAL_MS);

  const close = () =>
    new Promise<void>((resolve, reject) => {
      clearInterval(liveness);
      for (const room of rooms.values()) if (room.closeTimer) clearTimeout(room.closeTimer);
      rooms.clear();
      for (const ws of clients.keys()) ws.terminate();
      wss.close((err) => (err ? reject(err) : resolve()));
    });

  return new Promise((resolve, reject) => {
    wss.once('error', reject);
    wss.once('listening', () => {
      const { port } = wss.address() as AddressInfo;
      resolve({ port, close });
    });
  });
}
