import { describe, expect, it } from 'vitest';
import { readServerUrl } from '../lib/config.ts';

describe('readServerUrl', () => {
  it('aceita ws:// e wss://', () => {
    expect(readServerUrl('ws://localhost:8787')).toBe('ws://localhost:8787');
    expect(readServerUrl('wss://sync.example.com')).toBe('wss://sync.example.com');
  });

  it.each([undefined, '', 'http://localhost', 'localhost:8787', 'ws:// x'])('rejeita %s', (raw) => {
    expect(readServerUrl(raw)).toBeNull();
  });
});
