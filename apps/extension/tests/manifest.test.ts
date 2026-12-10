import { describe, expect, it } from 'vitest';
import { manifest } from '../wxt.config.ts';

describe('manifest', () => {
  it('pede só storage (seção 7 do CLAUDE.md)', () => {
    expect(manifest.permissions).toEqual(['storage']);
  });

  it('declara não afiliação', () => {
    expect(manifest.description).toContain('Não afiliado');
  });
});
