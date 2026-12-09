import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION } from './index.ts';

describe('protocol', () => {
  it('exporta a versão do protocolo', () => {
    expect(PROTOCOL_VERSION).toBe(1);
  });
});
