import type { ClientMessage, HostState, Media } from '@syncroom/protocol';
import type { StateCause } from './messages.ts';

export interface PlayerHandle {
  id: number;
  requestState(): void;
}

/** Intervalo mínimo entre `state`s: arrastar a barra gera vários `seeked` seguidos. */
export const STATE_THROTTLE_MS = 150;

const USER_ACTIONS: ReadonlySet<StateCause> = new Set(['play', 'pause', 'seeked', 'ratechange']);

/**
 * Lado host no background: decide qual player (aba/frame) é a fonte e repassa media/state
 * ao servidor. A fonte é o player em que o host mexeu por último; se ninguém mexeu,
 * o primeiro que apareceu.
 */
export class HostRelay {
  private readonly players = new Map<number, { handle: PlayerHandle; media: Media | null }>();
  private sourceId: number | null = null;
  private lastMediaKey: string | null = null;
  private lastStateAt = -Infinity;
  private queuedState: HostState | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private readonly send: (message: ClientMessage) => boolean;
  private readonly now: () => number;

  constructor(send: (message: ClientMessage) => boolean, now: () => number = Date.now) {
    this.send = send;
    this.now = now;
  }

  get sourceMedia(): Media | null {
    return this.sourceId === null ? null : (this.players.get(this.sourceId)?.media ?? null);
  }

  addPlayer(handle: PlayerHandle): void {
    this.players.set(handle.id, { handle, media: null });
    if (this.sourceId === null) this.sourceId = handle.id;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
    if (this.sourceId !== id) return;
    const remaining = [...this.players.keys()];
    const next = remaining.at(-1);
    this.sourceId = null;
    if (next !== undefined) this.switchSource(next);
  }

  onMedia(id: number, media: Media): void {
    const player = this.players.get(id);
    if (!player) return;
    player.media = media;
    if (id === this.sourceId) this.sendMedia(media);
  }

  onState(id: number, state: HostState, cause: StateCause): void {
    if (!this.players.has(id)) return;
    if (id !== this.sourceId) {
      if (!USER_ACTIONS.has(cause)) return;
      this.switchSource(id, false);
    }
    this.queueState(state);
  }

  /** Chamado a cada welcome: o servidor pode ter perdido o que mandamos enquanto caía. */
  onConnected(): void {
    this.lastMediaKey = null;
    if (this.sourceId === null) return;
    const source = this.players.get(this.sourceId);
    if (source?.media) this.sendMedia(source.media);
    source?.handle.requestState();
  }

  dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.queuedState = null;
  }

  private switchSource(id: number, requestState = true): void {
    const player = this.players.get(id);
    if (!player) return;
    this.sourceId = id;
    if (player.media) this.sendMedia(player.media);
    if (requestState) player.handle.requestState();
  }

  private sendMedia(media: Media): void {
    const key = JSON.stringify(media);
    if (key === this.lastMediaKey) return;
    if (this.send({ type: 'media', ...media })) this.lastMediaKey = key;
  }

  private queueState(state: HostState): void {
    const wait = this.lastStateAt + STATE_THROTTLE_MS - this.now();
    if (wait <= 0 && this.timer === null) {
      this.sendState(state);
      return;
    }
    this.queuedState = state;
    this.timer ??= setTimeout(
      () => {
        this.timer = null;
        const queued = this.queuedState;
        this.queuedState = null;
        if (queued) this.sendState(queued);
      },
      Math.max(wait, 0),
    );
  }

  private sendState(state: HostState): void {
    this.lastStateAt = this.now();
    this.send({ type: 'state', ...state });
  }
}
