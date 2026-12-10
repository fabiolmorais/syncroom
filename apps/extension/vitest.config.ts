import { defineConfig } from 'vitest/config';
import { WxtVitest } from 'wxt/testing/vitest-plugin';

// "source": usa o TypeScript de packages/protocol direto (ver apps/server/vitest.config.ts).
export default defineConfig({
  plugins: [WxtVitest()],
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'], externalConditions: ['source'] } },
});
