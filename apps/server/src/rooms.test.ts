import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET, type StampedState } from '@syncroom/protocol';
import {
  createRateCounter,
  generateHostToken,
  generateRoomCode,
  tokensMatch,
  trimHistory,
} from './rooms.ts';

const state = (serverTime: number, seq: number): StampedState => ({
  playing: true,
  position: seq,
  rate: 1,
  serverTime,
  seq,
});

describe('generateRoomCode', () => {
  it('gera 6 caracteres do alfabeto', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateRoomCode(() => false);
      expect(code).toHaveLength(6);
      for (const char of code) expect(ROOM_CODE_ALPHABET).toContain(char);
    }
  });

  it('tenta de novo se o código já existe', () => {
    const taken = new Set<string>();
    let calls = 0;
    const code = generateRoomCode((c) => {
      calls++;
      if (calls < 3) {
        taken.add(c);
        return true;
      }
      return false;
    });
    expect(calls).toBe(3);
    expect(taken.has(code)).toBe(false);
  });
});

describe('hostToken', () => {
  it('tem 128 bits em hex e não se repete', () => {
    const a = generateHostToken();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(generateHostToken()).not.toBe(a);
  });

  it('compara tokens', () => {
    const t = generateHostToken();
    expect(tokensMatch(t, t)).toBe(true);
    expect(tokensMatch(t, generateHostToken())).toBe(false);
    expect(tokensMatch(t, t.slice(1))).toBe(false);
  });
});

describe('trimHistory', () => {
  it('mantém tudo dentro da janela', () => {
    const h = [state(100, 1), state(150, 2)];
    expect(trimHistory(h, 200, 120)).toEqual(h);
  });

  it('descarta o que é velho, mas mantém o último estado antes da janela', () => {
    const h = [state(0, 1), state(10, 2), state(50, 3), state(190, 4)];
    // janela começa em 80: o estado 3 (t=50) ainda vale em t=80.
    expect(trimHistory(h, 200, 120).map((s) => s.seq)).toEqual([3, 4]);
  });

  it('nunca esvazia um histórico não vazio', () => {
    expect(trimHistory([state(0, 1)], 1_000_000, 120).map((s) => s.seq)).toEqual([1]);
  });

  it('aceita histórico vazio', () => {
    expect(trimHistory([], 1000, 120)).toEqual([]);
  });
});

describe('createRateCounter', () => {
  it('conta por janela de 1 s', () => {
    let t = 0;
    const count = createRateCounter(() => t);
    expect([count(), count(), count()]).toEqual([1, 2, 3]);
    t = 999;
    expect(count()).toBe(4);
    t = 1000;
    expect(count()).toBe(1);
  });
});
