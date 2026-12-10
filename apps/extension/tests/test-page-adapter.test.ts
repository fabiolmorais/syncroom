import { describe, expect, it } from 'vitest';
import { TestPageAdapter } from '../adapters/test-page.ts';
import type { PlayerEvent } from '../lib/messages.ts';

/** <video> mínimo sobre o EventTarget do Node, suficiente para o adapter. */
class FakeVideo extends EventTarget {
  paused = true;
  currentTime = 0;
  playbackRate = 1;
  duration = Number.NaN;
  dataset: Record<string, string> = { contentId: 'ep-1' };
  async play() {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
  }
  pause() {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  }
}

function setup(video: FakeVideo | null) {
  const doc = {
    title: 'Player de teste',
    querySelector: (selector: string) => (selector === 'video[data-content-id]' ? video : null),
  } as unknown as Document;
  return { adapter: new TestPageAdapter(doc) };
}

describe('TestPageAdapter', () => {
  it('sem <video> marcado não casa e não quebra', async () => {
    const { adapter } = setup(null);
    expect(adapter.matches()).toBe(false);
    expect(adapter.getState()).toBeNull();
    expect(adapter.getMeta()).toBeNull();
    expect(adapter.getContentId()).toBeNull();
    await adapter.play();
    adapter.pause();
    adapter.seek(1);
    adapter.setRate(1);
    expect(adapter.onEvent(() => {})()).toBeUndefined();
  });

  it('lê id, meta (só com duração conhecida) e estado', () => {
    const video = new FakeVideo();
    const { adapter } = setup(video);
    expect(adapter.matches()).toBe(true);
    expect(adapter.getContentId()).toBe('ep-1');
    expect(adapter.getMeta()).toBeNull();
    video.duration = 900;
    expect(adapter.getMeta()).toEqual({ title: 'Player de teste', durationSec: 900 });
    video.currentTime = 12.5;
    expect(adapter.getState()).toEqual({ playing: false, position: 12.5, rate: 1 });
  });

  it('comanda o vídeo e limita o rate à faixa do protocolo', async () => {
    const video = new FakeVideo();
    const { adapter } = setup(video);
    await adapter.play();
    expect(video.paused).toBe(false);
    adapter.seek(42);
    expect(video.currentTime).toBe(42);
    adapter.setRate(100);
    expect(video.playbackRate).toBe(16);
    video.playbackRate = 0;
    expect(adapter.getState()?.rate).toBe(0.0625);
    adapter.pause();
    expect(video.paused).toBe(true);
  });

  it('traduz eventos do <video> e para de ouvir no unsubscribe', () => {
    const video = new FakeVideo();
    const { adapter } = setup(video);
    const events: PlayerEvent[] = [];
    const stop = adapter.onEvent((e) => events.push(e));
    for (const dom of ['play', 'pause', 'seeked', 'ratechange', 'loadedmetadata', 'timeupdate']) {
      video.dispatchEvent(new Event(dom));
    }
    expect(events).toEqual(['play', 'pause', 'seeked', 'ratechange', 'loaded']);
    stop();
    video.dispatchEvent(new Event('play'));
    expect(events).toHaveLength(5);
  });
});
