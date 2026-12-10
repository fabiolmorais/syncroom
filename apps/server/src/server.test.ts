import { afterEach, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  CLOSE_REPLACED,
  CLOSE_ROOM_CLOSED,
  parseServerMessage,
  type ServerMessage,
} from '@syncroom/protocol';
import { readConfig, type ServerConfig } from './config.ts';
import { issueHostToken } from './rooms.ts';
import { startServer, type RunningServer } from './server.ts';

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

/** Cliente de teste: guarda as mensagens recebidas e deixa esperar por um tipo. */
class TestClient {
  private queue: ServerMessage[] = [];
  private waiters: (() => void)[] = [];
  closeCode: number | null = null;

  readonly ws: WebSocket;

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.on('message', (data: Buffer) => {
      const parsed = parseServerMessage(data.toString());
      if (!parsed.ok) throw new Error(`servidor mandou mensagem inválida: ${parsed.error}`);
      this.queue.push(parsed.message);
      this.wake();
    });
    ws.on('close', (code) => {
      this.closeCode = code;
      this.wake();
    });
  }

  static connect(port: number, origin?: string): Promise<TestClient> {
    const ws = new WebSocket(`ws://localhost:${port}`, origin ? { origin } : {});
    return new Promise((resolve, reject) => {
      ws.once('open', () => resolve(new TestClient(ws)));
      ws.once('error', reject);
    });
  }

  send(message: unknown) {
    this.ws.send(typeof message === 'string' ? message : JSON.stringify(message));
  }

  async next<T extends ServerMessage['type']>(type: T, timeoutMs = 1000): Promise<Of<T>> {
    const deadline = Date.now() + timeoutMs;
    for (;;) {
      const index = this.queue.findIndex((m) => m.type === type);
      if (index >= 0) return this.queue.splice(index, 1)[0] as Of<T>;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new Error(`timeout esperando "${type}"`);
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, remaining);
        this.waiters.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }

  /** Espera um pouco e devolve tudo o que chegou de um tipo. */
  async drain<T extends ServerMessage['type']>(type: T, waitMs = 150): Promise<Of<T>[]> {
    await new Promise((r) => setTimeout(r, waitMs));
    const matches = this.queue.filter((m) => m.type === type) as Of<T>[];
    this.queue = this.queue.filter((m) => m.type !== type);
    return matches;
  }

  async waitClose(timeoutMs = 1000): Promise<number> {
    const deadline = Date.now() + timeoutMs;
    while (this.closeCode === null) {
      if (Date.now() > deadline) throw new Error('timeout esperando close');
      await new Promise((r) => setTimeout(r, 10));
    }
    return this.closeCode;
  }

  close() {
    this.ws.close();
  }

  private wake() {
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w();
  }
}

let server: RunningServer | null = null;
const clients: TestClient[] = [];

async function setup(overrides: Partial<ServerConfig> = {}) {
  server = await startServer({ ...readConfig({}), port: 0, ...overrides }, { log: () => {} });
  return server.port;
}

async function connect(port: number, origin?: string) {
  const client = await TestClient.connect(port, origin);
  clients.push(client);
  return client;
}

async function createRoom(port: number) {
  const host = await connect(port);
  host.send({ type: 'hello', role: 'host', clientVersion: 'test' });
  const welcome = await host.next('welcome');
  if (!welcome.hostToken) throw new Error('welcome do host sem token');
  return { host, roomCode: welcome.roomCode, hostToken: welcome.hostToken, welcome };
}

async function joinRoom(port: number, roomCode: string) {
  const viewer = await connect(port);
  viewer.send({ type: 'hello', role: 'viewer', roomCode, clientVersion: 'test' });
  return { viewer, welcome: await viewer.next('welcome') };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const playing = (position: number) => ({ type: 'state', playing: true, position, rate: 1 });

afterEach(async () => {
  for (const c of clients.splice(0)) c.close();
  await server?.close();
  server = null;
});

describe('salas', () => {
  it('host cria sala e recebe código, token e histórico vazio', async () => {
    const port = await setup();
    const { welcome } = await createRoom(port);
    expect(welcome.role).toBe('host');
    expect(welcome.roomCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(welcome.hostToken).toMatch(/^[0-9a-f]{48}$/);
    expect(welcome.viewers).toBe(0);
    expect(welcome.history).toEqual([]);
    expect(welcome.media).toBeUndefined();
  });

  it('viewer entra (código em minúsculas também vale), sem receber o token', async () => {
    const port = await setup();
    const { host, roomCode } = await createRoom(port);
    const { welcome } = await joinRoom(port, roomCode.toLowerCase());
    expect(welcome.role).toBe('viewer');
    expect(welcome.roomCode).toBe(roomCode);
    expect(welcome.hostToken).toBeUndefined();
    expect(welcome.viewers).toBe(1);
    expect(await host.next('viewers')).toEqual({ type: 'viewers', count: 1 });
  });

  it('host é avisado quando um viewer sai', async () => {
    const port = await setup();
    const { host, roomCode } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    await host.next('viewers');
    viewer.close();
    expect(await host.next('viewers')).toEqual({ type: 'viewers', count: 0 });
  });

  it('sala inexistente', async () => {
    const port = await setup();
    const viewer = await connect(port);
    viewer.send({ type: 'hello', role: 'viewer', roomCode: 'ZZZZZZ', clientVersion: 'test' });
    expect((await viewer.next('error')).code).toBe('ROOM_NOT_FOUND');
    viewer.send({ type: 'hello', role: 'viewer', clientVersion: 'test' });
    expect((await viewer.next('error')).code).toBe('ROOM_NOT_FOUND');
  });

  it('sala cheia', async () => {
    const port = await setup({ maxViewers: 1 });
    const { roomCode } = await createRoom(port);
    await joinRoom(port, roomCode);
    const extra = await connect(port);
    extra.send({ type: 'hello', role: 'viewer', roomCode, clientVersion: 'test' });
    expect((await extra.next('error')).code).toBe('ROOM_FULL');
  });

  it('segundo hello na mesma conexão é rejeitado', async () => {
    const port = await setup();
    const { host } = await createRoom(port);
    host.send({ type: 'hello', role: 'host', clientVersion: 'test' });
    expect((await host.next('error')).code).toBe('INVALID');
  });
});

describe('host emite, viewers recebem', () => {
  it('state chega a todos os viewers com serverTime e seq crescente', async () => {
    const port = await setup();
    const { host, roomCode } = await createRoom(port);
    const { viewer: a } = await joinRoom(port, roomCode);
    const { viewer: b } = await joinRoom(port, roomCode);

    const before = Date.now();
    host.send(playing(10));
    host.send({ type: 'state', playing: false, position: 12.5, rate: 1 });

    for (const v of [a, b]) {
      const first = await v.next('state');
      const second = await v.next('state');
      expect(first).toMatchObject({ playing: true, position: 10, rate: 1, seq: 1 });
      expect(second).toMatchObject({ playing: false, position: 12.5, seq: 2 });
      expect(first.serverTime).toBeGreaterThanOrEqual(before);
    }
    // O host não recebe o próprio state de volta.
    expect(await host.drain('state')).toEqual([]);
  });

  it('media e marker chegam aos viewers', async () => {
    const port = await setup();
    const { host, roomCode } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    const media = {
      type: 'media',
      platform: 'netflix',
      contentId: '81234567',
      title: 'Ep 1',
      durationSec: 1500,
    };
    host.send(media);
    host.send({ type: 'marker', id: 'm1' });
    expect(await viewer.next('media')).toEqual(media);
    const marker = await viewer.next('marker');
    expect(marker.id).toBe('m1');
    expect(marker.serverTime).toBeGreaterThan(0);
  });

  it('viewer que entra depois recebe media e histórico', async () => {
    const port = await setup();
    const { host, roomCode } = await createRoom(port);
    host.send({ type: 'media', platform: 'test', contentId: 'ep1', title: 'T', durationSec: 900 });
    host.send(playing(1));
    host.send(playing(5));
    await sleep(50);
    const { welcome } = await joinRoom(port, roomCode);
    expect(welcome.media).toEqual({
      platform: 'test',
      contentId: 'ep1',
      title: 'T',
      durationSec: 900,
    });
    expect(welcome.history.map((s) => s.position)).toEqual([1, 5]);
  });

  it('ping responde pong com o t0 original', async () => {
    const port = await setup();
    const { roomCode } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    viewer.send({ type: 'ping', t0: 123.5 });
    const pong = await viewer.next('pong');
    expect(pong.t0).toBe(123.5);
    expect(Math.abs(pong.serverTime - Date.now())).toBeLessThan(1000);
  });
});

describe('permissões e validação', () => {
  it('viewer não consegue emitir state, media nem marker', async () => {
    const port = await setup();
    const { roomCode } = await createRoom(port);
    const { viewer: intruder } = await joinRoom(port, roomCode);
    const { viewer: other } = await joinRoom(port, roomCode);

    intruder.send(playing(99));
    expect((await intruder.next('error')).code).toBe('INVALID');
    await sleep(1000); // nova janela: respeita o limite de 2 msg/s do viewer
    intruder.send({ type: 'marker', id: 'x' });
    expect((await intruder.next('error')).code).toBe('INVALID');

    expect(await other.drain('state')).toEqual([]);
    expect(await other.drain('marker')).toEqual([]);
  });

  it('mensagem antes do hello é rejeitada', async () => {
    const port = await setup();
    const client = await connect(port);
    client.send({ type: 'ping', t0: 1 });
    expect((await client.next('error')).code).toBe('INVALID');
  });

  it('JSON inválido e schema inválido viram INVALID', async () => {
    const port = await setup();
    const { host } = await createRoom(port);
    host.send('{isso não é json');
    expect((await host.next('error')).code).toBe('INVALID');
    host.send({ type: 'state', playing: true, position: -5, rate: 1 });
    expect((await host.next('error')).code).toBe('INVALID');
  });

  it('mensagem acima de 2 KB derruba a conexão', async () => {
    const port = await setup();
    const { host } = await createRoom(port);
    host.send({ type: 'marker', id: 'x', padding: 'a'.repeat(3000) });
    expect(await host.waitClose()).toBe(1009);
  });

  it('Origin fora da lista é recusado', async () => {
    const port = await setup({ allowedOrigins: ['chrome-extension://permitida'] });
    await expect(TestClient.connect(port, 'https://malicioso.example')).rejects.toThrow('403');
    const ok = await connect(port, 'chrome-extension://permitida');
    expect(ok.ws.readyState).toBe(WebSocket.OPEN);
  });
});

describe('rate limit', () => {
  it('host passa de 10 msg/s: recebe RATE_LIMIT uma vez e o excesso é descartado', async () => {
    const port = await setup();
    const { host, roomCode } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    await sleep(1000); // começa uma janela limpa
    for (let i = 0; i < 15; i++) host.send(playing(i));
    expect((await host.next('error')).code).toBe('RATE_LIMIT');
    expect(await host.drain('error')).toEqual([]);
    expect((await viewer.drain('state', 200)).length).toBe(10);
  });

  it('viewer passa de 2 msg/s', async () => {
    const port = await setup();
    const { roomCode } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    await sleep(1000);
    for (let i = 0; i < 4; i++) viewer.send({ type: 'ping', t0: i });
    expect((await viewer.next('error')).code).toBe('RATE_LIMIT');
    expect((await viewer.drain('pong')).length).toBe(2);
  });
});

describe('reconexão e limpeza', () => {
  it('host reconecta com o token e retoma a sala, com histórico e viewers', async () => {
    const port = await setup();
    const { host, roomCode, hostToken } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    host.send(playing(30));
    await viewer.next('state');
    host.close();
    await sleep(50);

    const again = await connect(port);
    again.send({ type: 'hello', role: 'host', roomCode, hostToken, clientVersion: 'test' });
    const welcome = await again.next('welcome');
    expect(welcome.role).toBe('host');
    expect(welcome.hostToken).toBeUndefined();
    expect(welcome.history.map((s) => s.position)).toEqual([30]);
    expect(welcome.viewers).toBe(1);

    again.send(playing(31));
    expect(await viewer.next('state')).toMatchObject({ position: 31, seq: 2 });
  });

  it('token errado ou ausente é BAD_TOKEN', async () => {
    const port = await setup();
    const { roomCode } = await createRoom(port);
    const thief = await connect(port);
    thief.send({
      type: 'hello',
      role: 'host',
      roomCode,
      hostToken: '0'.repeat(48),
      clientVersion: 'test',
    });
    expect((await thief.next('error')).code).toBe('BAD_TOKEN');
    await sleep(600);
    thief.send({ type: 'hello', role: 'host', roomCode, clientVersion: 'test' });
    expect((await thief.next('error')).code).toBe('BAD_TOKEN');
  });

  it('segunda conexão do host substitui a primeira', async () => {
    const port = await setup();
    const { host, roomCode, hostToken } = await createRoom(port);
    const second = await connect(port);
    second.send({ type: 'hello', role: 'host', roomCode, hostToken, clientVersion: 'test' });
    await second.next('welcome');
    expect(await host.waitClose()).toBe(CLOSE_REPLACED);
  });

  it('sala fecha depois do prazo sem host e derruba os viewers', async () => {
    const port = await setup({ roomCloseMs: 100 });
    const { host, roomCode } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    host.close();
    expect(await viewer.waitClose()).toBe(CLOSE_ROOM_CLOSED);

    const late = await connect(port);
    late.send({ type: 'hello', role: 'viewer', roomCode, clientVersion: 'test' });
    expect((await late.next('error')).code).toBe('ROOM_NOT_FOUND');
  });

  it('host que volta antes do prazo cancela o fechamento', async () => {
    const port = await setup({ roomCloseMs: 150 });
    const { host, roomCode, hostToken } = await createRoom(port);
    const { viewer } = await joinRoom(port, roomCode);
    host.close();
    await sleep(50);
    const again = await connect(port);
    again.send({ type: 'hello', role: 'host', roomCode, hostToken, clientVersion: 'test' });
    await again.next('welcome');
    await sleep(200);
    expect(viewer.closeCode).toBeNull();
  });
});

describe('reinício do servidor', () => {
  // Simula o reinício: fecha o servidor e sobe outro (salas zeradas) na mesma porta.
  async function restart(port: number, overrides: Partial<ServerConfig> = {}) {
    await server?.close();
    server = await startServer({ ...readConfig({}), port, ...overrides }, { log: () => {} });
  }

  it('host volta com o token e a sala é recriada no mesmo código', async () => {
    const port = await setup();
    const { host, roomCode, hostToken } = await createRoom(port);
    host.send({ type: 'media', platform: 'test', contentId: 'ep1', title: 'T', durationSec: 900 });
    await sleep(50);
    await restart(port);
    expect(await host.waitClose()).toBe(1006);

    const again = await connect(port);
    again.send({ type: 'hello', role: 'host', roomCode, hostToken, clientVersion: 'test' });
    const welcome = await again.next('welcome');
    expect(welcome).toMatchObject({ role: 'host', roomCode, viewers: 0, history: [] });
    expect(welcome.media).toBeUndefined(); // o host reenvia

    const { viewer } = await joinRoom(port, roomCode);
    again.send(playing(42));
    expect(await viewer.next('state')).toMatchObject({ position: 42, seq: 1 });
  });

  it('com outro segredo, o token antigo não vale', async () => {
    const port = await setup({ roomSecret: 'a'.repeat(32) });
    const { roomCode, hostToken } = await createRoom(port);
    await restart(port, { roomSecret: 'b'.repeat(32) });
    const again = await connect(port);
    again.send({ type: 'hello', role: 'host', roomCode, hostToken, clientVersion: 'test' });
    expect((await again.next('error')).code).toBe('BAD_TOKEN');
  });

  it('token forjado para um código livre é recusado', async () => {
    const port = await setup();
    const forger = await connect(port);
    forger.send({
      type: 'hello',
      role: 'host',
      roomCode: 'ABCDEF',
      hostToken: 'a'.repeat(48),
      clientVersion: 'test',
    });
    expect((await forger.next('error')).code).toBe('BAD_TOKEN');
  });

  it('token de outra sala com o mesmo código (nonce diferente) não assume a sala atual', async () => {
    const port = await setup();
    const { roomCode, hostToken } = await createRoom(port);
    // Token válido (assinado) para o mesmo código, mas emitido para "outra" sala.
    const stale = issueHostToken(readConfig({}).roomSecret, roomCode);
    expect(stale).not.toBe(hostToken);
    const intruder = await connect(port);
    intruder.send({ type: 'hello', role: 'host', roomCode, hostToken: stale, clientVersion: 'x' });
    expect((await intruder.next('error')).code).toBe('BAD_TOKEN');
  });

  it('viewer não recria sala', async () => {
    const port = await setup();
    const { roomCode } = await createRoom(port);
    await restart(port);
    const viewer = await connect(port);
    viewer.send({ type: 'hello', role: 'viewer', roomCode, clientVersion: 'test' });
    expect((await viewer.next('error')).code).toBe('ROOM_NOT_FOUND');
  });
});

describe('DEBUG_ARTIFICIAL_LATENCY_MS', () => {
  it('atrasa a ida e a volta', async () => {
    const port = await setup({ debugLatencyMs: 100 });
    const { host } = await createRoom(port);
    const t0 = Date.now();
    host.send({ type: 'ping', t0 });
    await host.next('pong');
    expect(Date.now() - t0).toBeGreaterThanOrEqual(190);
  });
});
