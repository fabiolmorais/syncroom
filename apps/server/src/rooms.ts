import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '@syncroom/protocol';

export function generateRoomCode(isTaken: (code: string) => boolean): string {
  for (;;) {
    let code = '';
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) {
      code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    }
    if (!isTaken(code)) return code;
  }
}

/**
 * Token do host = nonce aleatório (64 bits) + HMAC-SHA256(segredo, código|nonce) truncado em
 * 128 bits, tudo em hex (48 caracteres). O servidor guarda as salas só em memória: depois de um
 * reinício, ele valida o token sem estado e recria a sala para o host. O nonce faz duas salas
 * que caiam no mesmo código, em momentos diferentes, terem tokens diferentes.
 */
export function issueHostToken(secret: string, roomCode: string): string {
  const nonce = randomBytes(8).toString('hex');
  return nonce + hostTokenMac(secret, roomCode, nonce);
}

export function verifyHostToken(secret: string, roomCode: string, token: string): boolean {
  const nonce = token.slice(0, 16);
  return tokensMatch(nonce + hostTokenMac(secret, roomCode, nonce), token);
}

function hostTokenMac(secret: string, roomCode: string, nonce: string): string {
  return createHmac('sha256', secret).update(`${roomCode}|${nonce}`).digest('hex').slice(0, 32);
}

export function tokensMatch(expected: string, given: string): boolean {
  const a = Buffer.from(expected);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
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
