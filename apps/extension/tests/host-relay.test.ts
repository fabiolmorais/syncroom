import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClientMessage, HostState, Media } from '@syncroom/protocol';
import { HostRelay, STATE_THROTTLE_MS } from '../lib/host-relay.ts';

const media = (contentId: string): Media => ({
  platform: 'test',
  contentId,
  title: `Ep ${contentId}`,
  durationSec: 900,
});
const at = (position: number, playing = true): HostState => ({ playing, position, rate: 1 });

function setup() {
  const sent: ClientMessage[] = [];
  let online = true;
  const relay = new HostRelay((m) => {
    if (online) sent.push(m);
    return online;
  });
  const requests: number[] = [];
  const add = (id: number) => relay.addPlayer({ id, requestState: () => requests.push(id) });
  return {
    relay,
    sent,
    requests,
    add,
    setOnline: (value: boolean) => {
      online = value;
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('HostRelay', () => {
  it('o primeiro player vira a fonte e manda media + state', () => {
    const { relay, sent, add } = setup();
    add(1);
    relay.onMedia(1, media('a'));
    relay.onState(1, at(10), 'requested');
    expect(sent).toEqual([
      { type: 'media', ...media('a') },
      { type: 'state', playing: true, position: 10, rate: 1 },
    ]);
  });

  it('não repete media igual, mas manda quando o episódio muda', () => {
    const { relay, sent, add } = setup();
    add(1);
    relay.onMedia(1, media('a'));
    relay.onMedia(1, media('a'));
    relay.onMedia(1, media('b'));
    expect(sent.map((m) => m.type === 'media' && m.contentId)).toEqual(['a', 'b']);
  });

  it('ignora heartbeat de quem não é a fonte', () => {
    const { relay, sent, add } = setup();
    add(1);
    add(2);
    relay.onState(2, at(99), 'heartbeat');
    relay.onState(2, at(99), 'requested');
    expect(sent).toEqual([]);
  });

  it('ação do usuário em outro player troca a fonte (e manda a media dele)', () => {
    const { relay, sent, add } = setup();
    add(1);
    add(2);
    relay.onMedia(1, media('a'));
    relay.onMedia(2, media('b'));
    relay.onState(2, at(5), 'play');
    expect(sent).toEqual([
      { type: 'media', ...media('a') },
      { type: 'media', ...media('b') },
      { type: 'state', playing: true, position: 5, rate: 1 },
    ]);
    relay.onState(1, at(1), 'heartbeat');
    expect(sent).toHaveLength(3);
  });

  it('se a fonte some, a próxima assume e é consultada', () => {
    const { relay, sent, requests, add } = setup();
    add(1);
    add(2);
    relay.onMedia(2, media('b'));
    relay.removePlayer(1);
    expect(requests).toEqual([2]);
    expect(sent).toEqual([{ type: 'media', ...media('b') }]);
    expect(relay.sourceMedia).toEqual(media('b'));
    relay.removePlayer(2);
    expect(relay.sourceMedia).toBeNull();
  });

  it('a cada welcome reenvia a media e pede o estado atual da fonte', () => {
    const { relay, sent, requests, add, setOnline } = setup();
    add(1);
    relay.onMedia(1, media('a'));
    setOnline(false);
    relay.onMedia(1, media('b')); // perdida: estava offline
    setOnline(true);
    relay.onConnected();
    expect(sent.map((m) => m.type === 'media' && m.contentId)).toEqual(['a', 'b']);
    expect(requests).toEqual([1]);
    relay.onConnected();
    expect(sent.map((m) => m.type === 'media' && m.contentId)).toEqual(['a', 'b', 'b']);
  });

  it('sem fonte, welcome não faz nada', () => {
    const { relay, sent } = setup();
    relay.onConnected();
    expect(sent).toEqual([]);
  });

  it('limita states a um a cada 150 ms, mandando o mais recente no fim', () => {
    const { relay, sent, add } = setup();
    add(1);
    relay.onState(1, at(1), 'seeked');
    relay.onState(1, at(2), 'seeked');
    relay.onState(1, at(3), 'seeked');
    expect(sent.map((m) => m.type === 'state' && m.position)).toEqual([1]);
    vi.advanceTimersByTime(STATE_THROTTLE_MS);
    expect(sent.map((m) => m.type === 'state' && m.position)).toEqual([1, 3]);
    vi.advanceTimersByTime(STATE_THROTTLE_MS);
    relay.onState(1, at(4), 'pause');
    expect(sent.map((m) => m.type === 'state' && m.position)).toEqual([1, 3, 4]);
  });

  it('dispose cancela o state pendente', () => {
    const { relay, sent, add } = setup();
    add(1);
    relay.onState(1, at(1), 'seeked');
    relay.onState(1, at(2), 'seeked');
    relay.dispose();
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveLength(1);
  });

  it('ignora players desconhecidos', () => {
    const { relay, sent } = setup();
    relay.onMedia(7, media('x'));
    relay.onState(7, at(1), 'play');
    relay.removePlayer(7);
    expect(sent).toEqual([]);
  });
});
