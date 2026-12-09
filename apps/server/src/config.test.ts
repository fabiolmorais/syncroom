import { describe, expect, it } from 'vitest';
import { readConfig } from './config.ts';

describe('readConfig', () => {
  it('usa a porta 8787 por padrão', () => {
    expect(readConfig({}).port).toBe(8787);
  });

  it('lê PORT do ambiente', () => {
    expect(readConfig({ PORT: '9000' }).port).toBe(9000);
  });

  it('rejeita PORT inválida', () => {
    expect(() => readConfig({ PORT: 'abc' })).toThrow();
    expect(() => readConfig({ PORT: '70000' })).toThrow();
  });
});
