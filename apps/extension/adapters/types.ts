import type { HostState, Platform } from '@syncroom/protocol';
import type { PlayerEvent } from '../lib/messages.ts';

/** Seção 6.7 do CLAUDE.md. Toda lógica específica de um site fica num adapter. */
export interface PlayerAdapter {
  platform: Platform;
  /** Este frame tem o player? */
  matches(): boolean;
  getContentId(): string | null;
  getMeta(): { title: string; durationSec: number } | null;
  getState(): HostState | null;
  play(): Promise<void>;
  pause(): void;
  seek(sec: number): void;
  setRate(r: number): void;
  onEvent(cb: (e: PlayerEvent) => void): () => void;
}

// Faixa aceita pelo protocolo e pelo <video> do Chrome.
export function clampRate(rate: number): number {
  return Math.min(16, Math.max(0.0625, rate));
}
