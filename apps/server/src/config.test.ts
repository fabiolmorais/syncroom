import { describe, expect, it } from 'vitest';
import { DEV_ROOM_SECRET, readConfig } from './config.ts';

describe('readConfig', () => {
  it('usa os padrões', () => {
    expect(readConfig({})).toEqual({
      port: 8787,
      maxViewers: 500,
      allowedOrigins: null,
      debugLatencyMs: 0,
      roomCloseMs: 30 * 60 * 1000,
      roomSecret: DEV_ROOM_SECRET,
    });
  });

  it('lê as variáveis de ambiente', () => {
    const config = readConfig({
      PORT: '9000',
      MAX_VIEWERS: '10',
      ALLOWED_ORIGINS: 'chrome-extension://abc, chrome-extension://def',
      DEBUG_ARTIFICIAL_LATENCY_MS: '250',
      ROOM_CLOSE_MS: '1000',
      ROOM_SECRET: 'segredo',
    });
    expect(config).toEqual({
      port: 9000,
      maxViewers: 10,
      allowedOrigins: ['chrome-extension://abc', 'chrome-extension://def'],
      debugLatencyMs: 250,
      roomCloseMs: 1000,
      roomSecret: 'segredo',
    });
  });

  it.each([
    ['PORT', 'abc'],
    ['PORT', '70000'],
    ['MAX_VIEWERS', '0'],
    ['DEBUG_ARTIFICIAL_LATENCY_MS', '-5'],
    ['ROOM_CLOSE_MS', '1.5'],
  ])('rejeita %s=%s', (name, value) => {
    expect(() => readConfig({ [name]: value })).toThrow(name);
  });

  it('exige ALLOWED_ORIGINS em produção', () => {
    const secret = 'z'.repeat(32);
    expect(() => readConfig({ NODE_ENV: 'production', ROOM_SECRET: secret })).toThrow(
      'ALLOWED_ORIGINS',
    );
    expect(
      readConfig({ NODE_ENV: 'production', ROOM_SECRET: secret, ALLOWED_ORIGINS: 'x' })
        .allowedOrigins,
    ).toEqual(['x']);
  });

  it('exige ROOM_SECRET forte em produção', () => {
    expect(() => readConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'x' })).toThrow(
      'ROOM_SECRET',
    );
    expect(() =>
      readConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'x', ROOM_SECRET: 'curto' }),
    ).toThrow('ROOM_SECRET');
  });
});
