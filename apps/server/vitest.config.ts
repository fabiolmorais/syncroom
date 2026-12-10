import { defineConfig } from 'vitest/config';

// "source" faz o vitest usar o TypeScript de packages/protocol sem precisar de build antes.
// No Node o vitest resolve como SSR, por isso a condição vai também em ssr.resolve.
export default defineConfig({
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'], externalConditions: ['source'] } },
  test: {
    coverage: { provider: 'v8', include: ['src/**/*.ts'], exclude: ['src/**/*.test.ts'] },
  },
});
