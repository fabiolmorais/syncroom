import { describe, expect, it } from 'vitest';
import { manifest } from '../wxt.config.ts';

describe('manifest', () => {
  it('não pede permissões na Fase 0', () => {
    expect(manifest.permissions).toEqual([]);
  });

  it('declara não afiliação', () => {
    expect(manifest.description).toContain('Não afiliado');
  });
});
