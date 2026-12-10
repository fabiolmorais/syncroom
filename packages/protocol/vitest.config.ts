import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.test.ts'],
      // O núcleo de sync é o coração do produto: a cobertura não pode cair.
      thresholds: { lines: 95, branches: 95, functions: 95, statements: 95 },
    },
  },
});
