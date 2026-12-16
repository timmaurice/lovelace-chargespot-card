import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'jsdom',
    globals: true,
    exclude: ['**/node_modules/**', '**/dist/**', 'test/e2e/**', 'test/demo/**'],
    setupFiles: './test/setup.ts',
    alias: { '\\.scss$': './test/styleMock.ts' },
  },
});
