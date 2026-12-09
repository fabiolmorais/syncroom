import { defineConfig } from 'vitest/config';

// "source" faz o vitest usar o TypeScript de packages/protocol sem precisar de build antes.
export default defineConfig({
  resolve: { conditions: ['source'] },
});
