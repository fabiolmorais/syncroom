import { defineConfig } from 'wxt';

export const manifest = {
  name: 'SyncRoom',
  description:
    'Sincroniza play, pause e posição do vídeo com o streamer. Não afiliado a nenhum serviço de streaming.',
  // Permissões e host_permissions entram nas Fases 3, 3b e 5 (seção 7 do CLAUDE.md).
  permissions: [] as string[],
};

export default defineConfig({
  manifest,
  vite: () => ({
    resolve: { conditions: ['source'] },
  }),
});
