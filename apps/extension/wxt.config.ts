import { defineConfig } from 'wxt';

export const manifest = {
  name: 'SyncRoom',
  description:
    'Sincroniza play, pause e posição do vídeo com o streamer. Não afiliado a nenhum serviço de streaming.',
  // storage: sessão da sala (token em storage.session) e preferências.
  // host_permissions dos sites reais entram depois dos spikes (seção 7 do CLAUDE.md).
  permissions: ['storage'],
};

export default defineConfig({
  manifest,
  vite: () => ({
    resolve: { conditions: ['source'] },
  }),
});
