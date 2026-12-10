import type { HostState } from '@syncroom/protocol';
import type { PlayerEvent } from '../lib/messages.ts';
import { clampRate, type PlayerAdapter } from './types.ts';

// Contrato com fixtures/test-player.html: o <video> carrega o id do episódio em data-content-id.
const SELECTOR = 'video[data-content-id]';

const EVENTS: Record<string, PlayerEvent> = {
  play: 'play',
  pause: 'pause',
  seeked: 'seeked',
  ratechange: 'ratechange',
  loadedmetadata: 'loaded',
};

export class TestPageAdapter implements PlayerAdapter {
  readonly platform = 'test' as const;
  private readonly doc: Document;

  constructor(doc: Document = document) {
    this.doc = doc;
  }

  private get video(): HTMLVideoElement | null {
    return this.doc.querySelector<HTMLVideoElement>(SELECTOR);
  }

  matches(): boolean {
    return this.video !== null;
  }

  getContentId(): string | null {
    return this.video?.dataset.contentId || null;
  }

  getMeta(): { title: string; durationSec: number } | null {
    const video = this.video;
    if (!video || !Number.isFinite(video.duration)) return null;
    return { title: this.doc.title.slice(0, 200), durationSec: video.duration };
  }

  getState(): HostState | null {
    const video = this.video;
    if (!video) return null;
    return {
      playing: !video.paused,
      position: video.currentTime,
      rate: clampRate(video.playbackRate),
    };
  }

  async play(): Promise<void> {
    await this.video?.play();
  }

  pause(): void {
    this.video?.pause();
  }

  seek(sec: number): void {
    const video = this.video;
    if (video) video.currentTime = sec;
  }

  setRate(r: number): void {
    const video = this.video;
    if (video) video.playbackRate = clampRate(r);
  }

  onEvent(cb: (e: PlayerEvent) => void): () => void {
    const video = this.video;
    if (!video) return () => {};
    const listeners = Object.entries(EVENTS).map(([dom, event]) => {
      const listener = () => cb(event);
      video.addEventListener(dom, listener);
      return () => video.removeEventListener(dom, listener);
    });
    return () => listeners.forEach((remove) => remove());
  }
}
