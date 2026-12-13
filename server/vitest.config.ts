import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
    // Vitest 4 uses top-level maxWorkers: 1 + fileParallelism: false in place of poolOptions.forks.singleFork.
    pool: 'forks',
    maxWorkers: 1,
    restoreMocks: true,
    clearMocks: true,
    globalSetup: ['./src/test/globalSetup.ts'],
    setupFiles: ['./src/test/setupDbGuard.ts'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: './coverage',
      include: ['src/services/**/*.ts', 'src/utils/**/*.ts'],
      exclude: ['src/**/*.test.ts', 'src/test/**'],
      thresholds: {
        statements: 50,
        branches: 35,
        functions: 55,
        lines: 50
      }
    }
  }
});
