import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { clearSession, loadSession, publicSessionItem, saveSession } from '../lib/session.ts';

beforeEach(() => {
  fakeBrowser.reset();
});

describe('sessão', () => {
  it('guarda o token só em storage.session; storage.local fica com papel e código', async () => {
    await saveSession({ role: 'host', roomCode: 'ABCDEF', hostToken: 'f'.repeat(48) });
    expect(await loadSession()).toEqual({
      role: 'host',
      roomCode: 'ABCDEF',
      hostToken: 'f'.repeat(48),
    });
    expect(await publicSessionItem.getValue()).toEqual({ role: 'host', roomCode: 'ABCDEF' });
    const local = await fakeBrowser.storage.local.get(null);
    expect(JSON.stringify(local)).not.toContain('f'.repeat(48));
  });

  it('clearSession apaga as duas partes', async () => {
    await saveSession({ role: 'viewer', roomCode: 'ABCDEF' });
    await clearSession();
    expect(await loadSession()).toBeNull();
    expect(await publicSessionItem.getValue()).toBeNull();
  });
});
