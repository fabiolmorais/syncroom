import { describe, expect, it } from 'vitest';
import type { HostState, StampedState } from './messages.ts';
import {
  computeTarget,
  decideCorrection,
  estimateOffset,
  median,
  trimHistory,
  type ClockSample,
} from './sync.ts';

let seqCounter = 0;
function st(serverTime: number, position: number, playing = true, rate = 1): StampedState {
  return { playing, position, rate, serverTime, seq: ++seqCounter };
}

describe('median', () => {
  it('lida com vazio, ímpar, par e fora de ordem', () => {
    expect(median([])).toBeNull();
    expect(median([5])).toBe(5);
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('estimateOffset', () => {
  // Cliente com relógio `skew` ms adiantado em relação ao servidor e latência simétrica.
  const sample = (skew: number, sentAtServer: number, up: number, down: number): ClockSample => ({
    t0: sentAtServer + skew,
    serverTime: sentAtServer + up,
    t1: sentAtServer + up + down + skew,
  });

  it('sem amostras devolve null', () => {
    expect(estimateOffset([])).toBeNull();
  });

  it.each([0, 5000, -3000, 123_456])(
    'acha o offset exato com latência simétrica (skew %i)',
    (skew) => {
      expect(estimateOffset([sample(skew, 1000, 40, 40)])).toBeCloseTo(-skew);
    },
  );

  it('latência assimétrica erra pela metade da assimetria (limite do método)', () => {
    expect(estimateOffset([sample(0, 1000, 100, 20)])).toBe(40);
  });

  it('a mediana descarta uma amostra ruim', () => {
    const samples = [
      sample(2000, 0, 30, 30),
      sample(2000, 1000, 35, 25),
      sample(2000, 2000, 900, 20), // pico de rede na ida
      sample(2000, 3000, 30, 30),
      sample(2000, 4000, 25, 35),
    ];
    expect(estimateOffset(samples)).toBe(-2000);
  });

  it('ignora amostras com t1 < t0', () => {
    expect(estimateOffset([{ t0: 100, t1: 50, serverTime: 1 }])).toBeNull();
  });
});

describe('trimHistory', () => {
  it('mantém tudo dentro da janela', () => {
    const h = [st(100, 1), st(150, 2)];
    expect(trimHistory(h, 200, 120)).toEqual(h);
  });

  it('descarta o que é velho, mas mantém o último estado antes da janela', () => {
    const h = [st(0, 1), st(10, 2), st(50, 3), st(190, 4)];
    // A janela começa em 80: o estado de t=50 ainda vale em t=80.
    expect(trimHistory(h, 200, 120).map((s) => s.position)).toEqual([3, 4]);
  });

  it('nunca esvazia um histórico não vazio e aceita vazio', () => {
    expect(trimHistory([st(0, 1)], 1_000_000, 120)).toHaveLength(1);
    expect(trimHistory([], 1000, 120)).toEqual([]);
  });
});

describe('computeTarget', () => {
  it('buffer vazio: null', () => {
    expect(computeTarget([], 10_000, 0)).toBeNull();
    expect(computeTarget([], 10_000, 5000)).toBeNull();
  });

  it.each([0, 5000, 20_000])(
    'tocando: avança com o tempo, descontando o delay de %i ms',
    (delay) => {
      const history = [st(0, 100)];
      expect(computeTarget(history, 60_000, delay)?.position).toBeCloseTo(
        100 + (60_000 - delay) / 1000,
      );
    },
  );

  it('pausado: fica parado na posição do estado', () => {
    const target = computeTarget([st(0, 42, false)], 60_000, 5000);
    expect(target).toMatchObject({ playing: false, position: 42 });
  });

  it('respeita o rate do host', () => {
    expect(computeTarget([st(0, 10, true, 2)], 3000, 0)?.position).toBeCloseTo(16);
    expect(computeTarget([st(0, 10, true, 0.5)], 4000, 0)?.position).toBeCloseTo(12);
  });

  it('host começou há menos tempo que o delay: null (ainda não aconteceu para o viewer)', () => {
    expect(computeTarget([st(10_000, 0)], 12_000, 5000)).toBeNull();
    expect(computeTarget([st(10_000, 0)], 15_000, 5000)?.position).toBe(0);
  });

  describe('play → pause → play → seek, com e sem delay', () => {
    // t=0 play em 0; t=10s pausa em 10; t=12s volta a tocar; t=20s seek para 300.
    const history = [st(0, 0), st(10_000, 10, false), st(12_000, 10), st(20_000, 300)];

    it.each([
      // [serverNow, delay, playing, position]
      [5_000, 0, true, 5],
      [11_000, 0, false, 10],
      [14_000, 0, true, 12],
      [21_000, 0, true, 301],
      // Delay de 5 s: o viewer vê tudo 5 s depois.
      [11_000, 5000, true, 6],
      [16_000, 5000, false, 10],
      [18_000, 5000, true, 11],
      [24_000, 5000, true, 17], // o seek do host ainda não "aconteceu" para o viewer
      [26_000, 5000, true, 301],
      // Delay de 20 s
      [25_000, 20_000, true, 5],
      [41_000, 20_000, true, 301],
    ])('serverNow=%i delay=%i → playing=%s posição=%f', (now, delay, playing, position) => {
      const target = computeTarget(history, now, delay);
      expect(target?.playing).toBe(playing);
      expect(target?.position).toBeCloseTo(position);
    });
  });

  it('mudança de estado exatamente no instante efetivo já vale', () => {
    const history = [st(0, 0), st(10_000, 10, false)];
    expect(computeTarget(history, 15_000, 5000)).toMatchObject({ playing: false, position: 10 });
  });

  it('usa o estado de maior seq, mesmo com o buffer fora de ordem ou empatado', () => {
    const a = st(1000, 1);
    const b = st(1000, 50, false);
    expect(computeTarget([b, a], 5000, 0)).toMatchObject({ position: 50, seq: b.seq });
  });

  it('relógios com offset: o viewer chega no mesmo alvo usando o offset estimado', () => {
    const history = [st(0, 0), st(30_000, 200)];
    const serverNow = 35_000;
    const viewerSkew = -7_000; // relógio local 7 s atrasado
    const localNow = serverNow + viewerSkew;
    const offset = estimateOffset([
      { t0: localNow - 80, serverTime: serverNow - 40, t1: localNow },
    ]);
    expect(offset).toBe(7000);
    const fromViewer = computeTarget(history, localNow + (offset ?? 0), 3000);
    expect(fromViewer?.position).toBeCloseTo(
      computeTarget(history, serverNow, 3000)?.position ?? NaN,
    );
    // estado de t=30 s em 200, efetivo em 35 − 3 = 32 s → 202
    expect(fromViewer?.position).toBeCloseTo(202);
  });
});

describe('decideCorrection', () => {
  const playingAt = (position: number, rate = 1): HostState => ({ playing: true, position, rate });
  const pausedAt = (position: number, rate = 1): HostState => ({ playing: false, position, rate });

  it('dentro da zona morta (≤ 0,2 s): nada', () => {
    expect(
      decideCorrection({ target: playingAt(10), local: playingAt(10.15), correcting: false }),
    ).toEqual({ drift: expect.closeTo(0.15), correcting: false });
    expect(
      decideCorrection({ target: playingAt(10), local: playingAt(9.8), correcting: false }),
    ).toEqual({ drift: expect.closeTo(-0.2), correcting: false });
  });

  it('atrasado entre 0,2 e 1,5 s: acelera para 1,05', () => {
    const c = decideCorrection({ target: playingAt(10), local: playingAt(9.5), correcting: false });
    expect(c).toMatchObject({ rate: 1.05, correcting: true });
    expect(c.seekTo).toBeUndefined();
  });

  it('adiantado entre 0,2 e 1,5 s: desacelera para 0,95', () => {
    const c = decideCorrection({
      target: playingAt(10),
      local: playingAt(11.5),
      correcting: false,
    });
    expect(c).toMatchObject({ rate: 0.95, correcting: true });
  });

  it('mais de 1,5 s: seek direto e taxa do host', () => {
    const c = decideCorrection({
      target: playingAt(100),
      local: playingAt(98.4, 1.05),
      correcting: true,
    });
    expect(c).toMatchObject({ seekTo: 100, rate: 1, correcting: false });
  });

  it('histerese: continua ajustando até ficar abaixo de 0,1 s', () => {
    const mid = decideCorrection({
      target: playingAt(10),
      local: playingAt(9.85, 1.05),
      correcting: true,
    });
    // Já está em 1,05: não manda rate de novo, mas segue corrigindo.
    expect(mid).toEqual({ drift: expect.closeTo(-0.15), correcting: true });

    const done = decideCorrection({
      target: playingAt(10),
      local: playingAt(9.95, 1.05),
      correcting: true,
    });
    expect(done).toMatchObject({ rate: 1, correcting: false });
  });

  it('se passar do ponto durante o ajuste, inverte o sentido', () => {
    const c = decideCorrection({
      target: playingAt(10),
      local: playingAt(10.3, 1.05),
      correcting: true,
    });
    expect(c).toMatchObject({ rate: 0.95, correcting: true });
  });

  it('host pausado e viewer tocando: pausa; só faz seek se estiver longe', () => {
    expect(
      decideCorrection({ target: pausedAt(50), local: playingAt(50.1), correcting: false }),
    ).toEqual({ drift: expect.closeTo(0.1), pause: true, correcting: false });
    expect(
      decideCorrection({ target: pausedAt(50), local: playingAt(53), correcting: false }),
    ).toMatchObject({ pause: true, seekTo: 50 });
  });

  it('host pausado e viewer pausado no lugar: nada; e desfaz um ajuste de taxa pendente', () => {
    expect(
      decideCorrection({ target: pausedAt(50), local: pausedAt(50), correcting: false }),
    ).toEqual({ drift: 0, correcting: false });
    expect(
      decideCorrection({ target: pausedAt(50), local: pausedAt(50, 1.05), correcting: true }),
    ).toMatchObject({ rate: 1, correcting: false });
  });

  it('host tocando e viewer pausado: dá play e salta se estiver fora da zona morta', () => {
    expect(
      decideCorrection({ target: playingAt(20), local: pausedAt(20.1), correcting: false }),
    ).toEqual({ drift: expect.closeTo(0.1), play: true, correcting: false });
    expect(
      decideCorrection({ target: playingAt(20), local: pausedAt(19), correcting: false }),
    ).toMatchObject({ play: true, seekTo: 20 });
  });

  it('acompanha o rate do host, inclusive no ajuste', () => {
    expect(
      decideCorrection({ target: playingAt(10, 2), local: playingAt(10), correcting: false }),
    ).toMatchObject({ rate: 2 });
    expect(
      decideCorrection({ target: playingAt(10, 2), local: playingAt(9.5, 2), correcting: false }),
    ).toMatchObject({ rate: 2.1, correcting: true });
  });
});

describe('simulação: viewer com relógio desalinhado converge para o host', () => {
  interface HostEvent {
    at: number;
    playing: boolean;
    position: number;
  }
  // play em 0; seek para 300; pausa; volta a tocar.
  const events: HostEvent[] = [
    { at: 1_000, playing: true, position: 0 },
    { at: 31_000, playing: true, position: 300 },
    { at: 61_000, playing: false, position: 330 },
    { at: 71_000, playing: true, position: 330 },
  ];
  const NETWORK_MS = 150;
  const TICK_MS = 500;
  const SEEK_STALL_MS = 300; // o player trava um pouco depois de cada seek

  function hostHistory(): StampedState[] {
    const history: StampedState[] = [];
    let seq = 0;
    const emit = (t: number, e: HostEvent) =>
      history.push({
        playing: e.playing,
        position: e.playing ? e.position + (t - e.at) / 1000 : e.position,
        rate: 1,
        serverTime: t,
        seq: ++seq,
      });
    events.forEach((e, i) => {
      emit(e.at, e);
      const end = events[i + 1]?.at ?? 100_000;
      // heartbeat de 5 s enquanto toca
      if (e.playing) for (let t = e.at + 5000; t < end; t += 5000) emit(t, e);
    });
    return history;
  }

  function run(delayMs: number, skewMs: number) {
    const history = hostHistory();
    const local = { playing: false, position: 0, rate: 1 };
    let correcting = false;
    let stallMs = 0;

    // 5 pings com latência um pouco irregular, como ao entrar na sala.
    const offset =
      estimateOffset(
        [20, 35, 25, 60, 30].map((up, i) => {
          const sent = i * 200;
          return { t0: sent + skewMs, serverTime: sent + up, t1: sent + up + 30 + skewMs };
        }),
      ) ?? 0;

    const errors: { t: number; error: number }[] = [];
    for (let t = 0; t <= 100_000; t += TICK_MS) {
      const received = history.filter((s) => s.serverTime + NETWORK_MS <= t);
      const serverNow = t + skewMs + offset;
      const target = computeTarget(received, serverNow, delayMs);
      if (target) {
        const c = decideCorrection({ target, local, correcting });
        if (c.play) local.playing = true;
        if (c.pause) local.playing = false;
        if (c.seekTo !== undefined) {
          local.position = c.seekTo;
          stallMs = SEEK_STALL_MS;
        }
        if (c.rate !== undefined) local.rate = c.rate;
        correcting = c.correcting;
      }

      const ideal = computeTarget(history, t, delayMs);
      if (ideal) errors.push({ t, error: Math.abs(local.position - ideal.position) });

      if (local.playing) local.position += (local.rate * (TICK_MS - stallMs)) / 1000;
      stallMs = 0;
    }
    return errors;
  }

  it.each([
    [0, 0],
    [3000, 4000],
    [10_000, -9000],
    [20_000, 250],
  ])(
    'delay %i ms, relógio do viewer %i ms fora: erro < 0,5 s depois de estabilizar',
    (delay, skew) => {
      const errors = run(delay, skew);
      const settled = errors.filter(({ t }) => {
        const lastChange = Math.max(...events.map((e) => e.at + delay).filter((at) => at <= t));
        return t - lastChange >= 5000;
      });
      expect(settled.length).toBeGreaterThan(50);
      for (const { error } of settled) expect(error).toBeLessThan(0.5);
      expect(errors.at(-1)?.error).toBeLessThan(0.1);
    },
  );
});
