import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH, type StampedState } from '@syncroom/protocol';

export function generateRoomCode(isTaken: (code: string) => boolean): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!isTaken(code)) return code;
  }
}

export function generateHostToken(): string {
  return randomBytes(16).toString('hex');
}

export function tokensMatch(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Mantém os estados da janela [now - windowMs, now] e também o último estado anterior à janela,
 * porque é ele que vale no início da janela (ex.: host pausou há 10 min e não mexeu mais).
 */
export function trimHistory(
  history: readonly StampedState[],
  now: number,
  windowMs: number,
): StampedState[] {
  const windowStart = now - windowMs;
  let anchor = -1;
  history.forEach((state, i) => {
    if (state.serverTime <= windowStart) anchor = i;
  });
  return history.slice(Math.max(anchor, 0));
}

/** Janela fixa de 1 s. Devolve quantas mensagens já chegaram na janela atual (incluindo esta). */
export function createRateCounter(now: () => number = Date.now): () => number {
  let windowStart = -Infinity;
  let count = 0;
  return () => {
    const t = now();
    if (t - windowStart >= 1000) {
      windowStart = t;
      count = 0;
    }
    return ++count;
  };
}
