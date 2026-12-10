import { describe, expect, it } from 'vitest';
import { ROOM_CODE_ALPHABET } from '@syncroom/protocol';
import {
  createRateCounter,
  generateRoomCode,
  issueHostToken,
  tokensMatch,
  verifyHostToken,
} from './rooms.ts';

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
  const secret = 's'.repeat(32);

  it('tem 48 caracteres hex e não se repete, mesmo para o mesmo código', () => {
    const a = issueHostToken(secret, 'ABCDEF');
    expect(a).toMatch(/^[0-9a-f]{48}$/);
    expect(issueHostToken(secret, 'ABCDEF')).not.toBe(a);
  });

  it('é verificado sem estado, só com o segredo', () => {
    const token = issueHostToken(secret, 'ABCDEF');
    expect(verifyHostToken(secret, 'ABCDEF', token)).toBe(true);
    expect(verifyHostToken(secret, 'ABCDEG', token)).toBe(false);
    expect(verifyHostToken('x'.repeat(32), 'ABCDEF', token)).toBe(false);
  });

  it('não aceita token adulterado', () => {
    const token = issueHostToken(secret, 'ABCDEF');
    const flipped = (i: number) =>
      token.slice(0, i) + (token[i] === '0' ? '1' : '0') + token.slice(i + 1);
    expect(verifyHostToken(secret, 'ABCDEF', flipped(0))).toBe(false); // nonce
    expect(verifyHostToken(secret, 'ABCDEF', flipped(47))).toBe(false); // MAC
    expect(verifyHostToken(secret, 'ABCDEF', token.slice(0, 40))).toBe(false);
  });

  it('compara tokens', () => {
    const t = issueHostToken(secret, 'ABCDEF');
    expect(tokensMatch(t, t)).toBe(true);
    expect(tokensMatch(t, issueHostToken(secret, 'ABCDEF'))).toBe(false);
    expect(tokensMatch(t, t.slice(1))).toBe(false);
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
