// Mensagens internas da extensão (content script ↔ background ↔ popup), via runtime ports.
import type { HostState, Media, Platform } from '@syncroom/protocol';
import type { ConnectionStatus } from './connection.ts';
import type { PublicSession } from './session.ts';

export const PLAYER_PORT = 'player';
export const POPUP_PORT = 'popup';

export type PlayerEvent = 'play' | 'pause' | 'seeked' | 'ratechange' | 'loaded';
export type StateCause = PlayerEvent | 'heartbeat' | 'requested';

export type PlayerToBackground =
  | { type: 'player-media'; media: Media }
  | { type: 'player-state'; state: HostState; cause: StateCause };

export type BackgroundToPlayer = { type: 'request-state' };

export interface PopupStatus {
  connection: ConnectionStatus;
  session: PublicSession | null;
  viewers: number;
  player: { platform: Platform; title: string } | null;
  error: string | null;
}

export type PopupToBackground = { type: 'create-room' } | { type: 'leave-room' } | { type: 'mark' };

export type BackgroundToPopup = { type: 'status'; status: PopupStatus };
