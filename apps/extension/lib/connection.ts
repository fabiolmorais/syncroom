import {
  CLOSE_REPLACED,
  CLOSE_ROOM_CLOSED,
  parseServerMessage,
  type ClientMessage,
  type ServerMessage,
} from '@syncroom/protocol';
import { backoffDelay } from './backoff.ts';

export type ConnectionStatus = 'idle' | 'connecting' | 'open' | 'reconnecting';

/** O que usamos do WebSocket: permite trocar por um falso nos testes. */
export interface SocketLike {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

const OPEN = 1;
export const PING_INTERVAL_MS = 20_000;

export interface ConnectionOptions {
  url: string;
  /** Montado a cada (re)conexão: depois de criar a sala, o hello passa a levar código e token. */
  hello: () => ClientMessage;
  onMessage: (message: ServerMessage) => void;
  onStatus: (status: ConnectionStatus) => void;
  /** O servidor encerrou de vez (sala fechada ou host substituído): não reconecta. */
  onTerminated: (code: number) => void;
  createSocket?: (url: string) => SocketLike;
  random?: () => number;
}

/**
 * WebSocket com o servidor: manda hello ao abrir, ping a cada 20 s (também mantém o service
 * worker vivo) e reconecta com backoff até ser parado.
 */
export class ServerConnection {
  private socket: SocketLike | null = null;
  private attempt = 0;
  private stopped = true;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly options: ConnectionOptions;

  constructor(options: ConnectionOptions) {
    this.options = options;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.attempt = 0;
    this.open('connecting');
  }

  stop(): void {
    this.stopped = true;
    this.clearTimers();
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onclose = null;
      socket.close(1000, 'bye');
    }
    this.options.onStatus('idle');
  }

  send(message: ClientMessage): boolean {
    if (this.socket?.readyState !== OPEN) return false;
    this.socket.send(JSON.stringify(message));
    return true;
  }

  private open(status: 'connecting' | 'reconnecting'): void {
    this.options.onStatus(status);
    const create = this.options.createSocket ?? ((url) => new WebSocket(url) as SocketLike);
    const socket = create(this.options.url);
    this.socket = socket;

    socket.onopen = () => {
      this.send(this.options.hello());
      this.pingTimer = setInterval(
        () => this.send({ type: 'ping', t0: Date.now() }),
        PING_INTERVAL_MS,
      );
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== 'string') return;
      const parsed = parseServerMessage(event.data);
      if (!parsed.ok) return;
      if (parsed.message.type === 'welcome') {
        this.attempt = 0;
        this.options.onStatus('open');
      }
      this.options.onMessage(parsed.message);
    };

    // Erros sempre terminam em close; quem decide é o onclose.
    socket.onerror = () => {};

    socket.onclose = ({ code }) => {
      this.clearTimers();
      this.socket = null;
      if (this.stopped) return;
      if (code === CLOSE_ROOM_CLOSED || code === CLOSE_REPLACED) {
        this.stopped = true;
        this.options.onStatus('idle');
        this.options.onTerminated(code);
        return;
      }
      this.options.onStatus('reconnecting');
      const delay = backoffDelay(this.attempt++, this.options.random);
      this.retryTimer = setTimeout(() => this.open('reconnecting'), delay);
    };
  }

  private clearTimers(): void {
    if (this.pingTimer) clearInterval(this.pingTimer);
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.pingTimer = null;
    this.retryTimer = null;
  }
}
