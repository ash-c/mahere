import { defineConfig } from 'vitest/config';

export default defineConfig({
  oxc: { jsx: { runtime: 'automatic' } },
  test: {
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    isolate: true,
    allowOnly: !process.env.CI,
    passWithNoTests: false,
    projects: [
      {
        extends: true,
        test: {
          name: 'web',
          environment: 'jsdom',
          environmentOptions: { jsdom: { url: 'http://localhost/' } },
          include: ['src/web/**/*.test.{ts,tsx}'],
          setupFiles: ['src/web/testing/setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'server',
          environment: 'node',
          include: ['src/server/**/*.test.ts'],
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/web/main.tsx',
        'src/web/routeTree.gen.ts',
        'src/**/*.d.ts',
        'src/**/*.test.{ts,tsx}',
        'src/server/testing/**',
        'src/web/testing/**',
      ],
      thresholds: {
        perFile: true,
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
        autoUpdate: false,
      },
      reporter: ['text', 'html', 'lcov'],
      reportsDirectory: 'coverage',
      reportOnFailure: true,
      clean: true,
    },
  },
});
