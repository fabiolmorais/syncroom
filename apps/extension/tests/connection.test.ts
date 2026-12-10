import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CLOSE_REPLACED, CLOSE_ROOM_CLOSED, type ServerMessage } from '@syncroom/protocol';
import {
  PING_INTERVAL_MS,
  ServerConnection,
  type ConnectionStatus,
  type SocketLike,
} from '../lib/connection.ts';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: unknown[] = [];
  closedWith: number | null = null;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event: { code: number }) => void) | null = null;
  onerror: (() => void) | null = null;

  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000) {
    this.closedWith = code;
    this.readyState = 3;
  }
  // Helpers do teste
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(message: ServerMessage | string) {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

const welcome: ServerMessage = {
  type: 'welcome',
  role: 'host',
  roomCode: 'ABCDEF',
  serverTime: 1,
  viewers: 0,
  history: [],
};

function setup() {
  const sockets: FakeSocket[] = [];
  const statuses: ConnectionStatus[] = [];
  const messages: ServerMessage[] = [];
  const terminated: number[] = [];
  let helloCount = 0;
  const connection = new ServerConnection({
    url: 'ws://test',
    hello: () => ({ type: 'hello', role: 'host', clientVersion: `v${++helloCount}` }),
    onMessage: (m) => messages.push(m),
    onStatus: (s) => statuses.push(s),
    onTerminated: (code) => terminated.push(code),
    createSocket: () => {
      const socket = new FakeSocket();
      sockets.push(socket);
      return socket;
    },
    random: () => 0.5,
  });
  const last = () => {
    const socket = sockets.at(-1);
    if (!socket) throw new Error('nenhum socket criado');
    return socket;
  };
  return { connection, sockets, statuses, messages, terminated, last };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('ServerConnection', () => {
  it('manda hello ao abrir e fica "open" só depois do welcome', () => {
    const { connection, statuses, messages, last } = setup();
    connection.start();
    last().open();
    expect(last().sent).toEqual([{ type: 'hello', role: 'host', clientVersion: 'v1' }]);
    expect(statuses).toEqual(['connecting']);
    last().receive(welcome);
    expect(statuses).toEqual(['connecting', 'open']);
    expect(messages).toEqual([welcome]);
  });

  it('manda ping a cada 20 s', () => {
    const { connection, last } = setup();
    connection.start();
    last().open();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 2);
    expect(last().sent.filter((m) => (m as { type: string }).type === 'ping')).toHaveLength(2);
  });

  it('ignora mensagens inválidas do servidor', () => {
    const { connection, messages, last } = setup();
    connection.start();
    last().open();
    last().receive('{lixo');
    last().receive(JSON.stringify({ type: 'state', playing: 'x' }));
    expect(messages).toEqual([]);
  });

  it('reconecta com backoff crescente e refaz o hello (montado de novo)', () => {
    const { connection, sockets, statuses, last } = setup();
    connection.start();
    last().drop();
    expect(statuses.at(-1)).toBe('reconnecting');
    vi.advanceTimersByTime(999);
    expect(sockets).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    last().drop();
    vi.advanceTimersByTime(1999);
    expect(sockets).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    last().open();
    expect(last().sent[0]).toMatchObject({ type: 'hello', clientVersion: 'v1' });
  });

  it('o backoff volta ao início depois de um welcome', () => {
    const { connection, sockets, last } = setup();
    connection.start();
    last().drop();
    vi.advanceTimersByTime(1000);
    last().drop();
    vi.advanceTimersByTime(2000);
    last().open();
    last().receive(welcome);
    last().drop();
    vi.advanceTimersByTime(1000);
    expect(sockets).toHaveLength(4);
  });

  it('para de pingar depois de cair', () => {
    const { connection, last } = setup();
    connection.start();
    const first = last();
    first.open();
    first.drop();
    vi.advanceTimersByTime(PING_INTERVAL_MS * 3);
    expect(first.sent.filter((m) => (m as { type: string }).type === 'ping')).toHaveLength(0);
  });

  it.each([CLOSE_ROOM_CLOSED, CLOSE_REPLACED])(
    'não reconecta quando o servidor fecha com %i',
    (code) => {
      const { connection, sockets, statuses, terminated, last } = setup();
      connection.start();
      last().open();
      last().drop(code);
      vi.advanceTimersByTime(60_000);
      expect(sockets).toHaveLength(1);
      expect(terminated).toEqual([code]);
      expect(statuses.at(-1)).toBe('idle');
    },
  );

  it('stop fecha o socket e cancela a reconexão', () => {
    const { connection, sockets, statuses, last } = setup();
    connection.start();
    last().drop();
    connection.stop();
    vi.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
    expect(statuses.at(-1)).toBe('idle');

    const again = setup();
    again.connection.start();
    again.last().open();
    again.connection.stop();
    expect(again.last().closedWith).toBe(1000);
  });

  it('send devolve false sem conexão aberta', () => {
    const { connection, last } = setup();
    expect(connection.send({ type: 'marker', id: 'x' })).toBe(false);
    connection.start();
    expect(connection.send({ type: 'marker', id: 'x' })).toBe(false);
    last().open();
    expect(connection.send({ type: 'marker', id: 'x' })).toBe(true);
  });
});
