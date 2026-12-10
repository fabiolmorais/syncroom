import { describe, expect, it } from 'vitest';
import {
  MAX_MESSAGE_BYTES,
  ROOM_CODE_ALPHABET,
  parseClientMessage,
  parseServerMessage,
} from './messages.ts';

const json = (value: unknown) => JSON.stringify(value);

describe('alfabeto do código de sala', () => {
  it('não tem caracteres ambíguos', () => {
    for (const char of '0O1IL') expect(ROOM_CODE_ALPHABET).not.toContain(char);
  });
});

describe('parseClientMessage', () => {
  it('aceita hello de host sem sala (criação)', () => {
    const result = parseClientMessage(
      json({ type: 'hello', role: 'host', clientVersion: '0.1.0' }),
    );
    expect(result).toEqual({
      ok: true,
      message: { type: 'hello', role: 'host', clientVersion: '0.1.0' },
    });
  });

  it('normaliza o código da sala para maiúsculas', () => {
    const result = parseClientMessage(
      json({ type: 'hello', role: 'viewer', roomCode: ' abc234 ', clientVersion: '1' }),
    );
    expect(result.ok && result.message.type === 'hello' && result.message.roomCode).toBe('ABC234');
  });

  it.each(['ABC12', 'ABCDEFG', 'ABC0DE', 'ABCIDE', 'ABC-DE'])('rejeita código %s', (roomCode) => {
    const result = parseClientMessage(
      json({ type: 'hello', role: 'viewer', roomCode, clientVersion: '1' }),
    );
    expect(result.ok).toBe(false);
  });

  it('aceita só token de 48 caracteres hex (nonce + HMAC)', () => {
    const base = { type: 'hello', role: 'host', roomCode: 'ABCDEF', clientVersion: '1' };
    expect(parseClientMessage(json({ ...base, hostToken: 'a'.repeat(48) })).ok).toBe(true);
    expect(parseClientMessage(json({ ...base, hostToken: 'a'.repeat(32) })).ok).toBe(false);
    expect(parseClientMessage(json({ ...base, hostToken: 'G'.repeat(48) })).ok).toBe(false);
  });

  it('rejeita papel desconhecido', () => {
    expect(parseClientMessage(json({ type: 'hello', role: 'admin', clientVersion: '1' })).ok).toBe(
      false,
    );
  });

  it('aceita state válido', () => {
    const msg = { type: 'state', playing: true, position: 12.5, rate: 1 };
    expect(parseClientMessage(json(msg))).toEqual({ ok: true, message: msg });
  });

  it.each([
    { position: -1 },
    { position: 1e9 },
    { rate: 0 },
    { rate: 20 },
    { playing: 'sim' },
    { position: null },
  ])('rejeita state com %o', (override) => {
    const msg = { type: 'state', playing: true, position: 1, rate: 1, ...override };
    expect(parseClientMessage(json(msg)).ok).toBe(false);
  });

  it.each(['crunchyroll', 'netflix', 'hbomax', 'test'])('aceita media da plataforma %s', (p) => {
    const msg = { type: 'media', platform: p, contentId: 'X1', title: 'Ep 1', durationSec: 1440 };
    expect(parseClientMessage(json(msg)).ok).toBe(true);
  });

  it('rejeita plataforma fora do MVP', () => {
    const msg = { type: 'media', platform: 'prime', contentId: 'X', title: '', durationSec: 1 };
    expect(parseClientMessage(json(msg)).ok).toBe(false);
  });

  it('remove campos desconhecidos', () => {
    const result = parseClientMessage(json({ type: 'ping', t0: 5, extra: 'x' }));
    expect(result).toEqual({ ok: true, message: { type: 'ping', t0: 5 } });
  });

  it('rejeita tipo desconhecido, JSON inválido e não-objetos', () => {
    expect(parseClientMessage(json({ type: 'chat', text: 'oi' })).ok).toBe(false);
    expect(parseClientMessage('{nope').ok).toBe(false);
    expect(parseClientMessage('42').ok).toBe(false);
  });

  it('rejeita mensagens acima de 2 KB, contando bytes UTF-8', () => {
    const asciiOk = json({ type: 'marker', id: 'a' });
    expect(parseClientMessage(asciiOk.padEnd(MAX_MESSAGE_BYTES, ' ')).ok).toBe(true);
    expect(parseClientMessage(asciiOk.padEnd(MAX_MESSAGE_BYTES + 1, ' ')).ok).toBe(false);
    // 700 caracteres de 3 bytes = 2100 bytes, embora sejam só ~700 chars.
    const wide = json({ type: 'media', platform: 'test', contentId: 'x', title: 'あ'.repeat(700) });
    expect(parseClientMessage(wide)).toEqual({ ok: false, error: 'mensagem grande demais' });
  });
});

describe('limite de bytes UTF-8', () => {
  // O tamanho é checado antes do JSON: no limite exato o erro passa a ser de JSON.
  it.each([
    ['é', 2, 1024],
    ['あ', 3, 682],
    ['😀', 4, 512],
  ])('"%s" conta %i bytes', (char, _bytes, fits) => {
    expect(parseClientMessage(char.repeat(fits))).toEqual({ ok: false, error: 'JSON inválido' });
    expect(parseClientMessage(char.repeat(fits + 1))).toEqual({
      ok: false,
      error: 'mensagem grande demais',
    });
  });
});

describe('parseServerMessage', () => {
  it('aceita welcome com histórico', () => {
    const msg = {
      type: 'welcome',
      role: 'viewer',
      roomCode: 'ABCDEF',
      serverTime: 1000,
      viewers: 3,
      history: [{ playing: true, position: 1, rate: 1, serverTime: 900, seq: 1 }],
    };
    expect(parseServerMessage(json(msg))).toEqual({ ok: true, message: msg });
  });

  it('aceita error com código conhecido e rejeita desconhecido', () => {
    expect(parseServerMessage(json({ type: 'error', code: 'ROOM_FULL', message: 'x' })).ok).toBe(
      true,
    );
    expect(parseServerMessage(json({ type: 'error', code: 'NOPE', message: 'x' })).ok).toBe(false);
  });
});
