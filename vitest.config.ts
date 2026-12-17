import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Fast-fail in CI when --bail is passed; clear verbose reporting locally
    passWithNoTests: true,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'lcov', 'json-summary'],
      reportsDirectory: './coverage',
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/cdk.out/**',
        '**/*.config.*',
        '**/*.d.ts',
        '**/scripts/**',
      ],
    },
    projects: [
      {
        test: {
          name: 'shared',
          root: './packages/shared',
          environment: 'node',
          include: ['src/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'backend',
          root: './packages/backend',
          environment: 'node',
          include: ['src/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'infra',
          root: './packages/infra',
          environment: 'node',
          include: ['test/**/*.test.ts', 'lib/**/*.test.ts'],
        },
      },
      {
        test: {
          name: 'frontend',
          root: './packages/frontend',
          environment: 'happy-dom',
          include: ['src/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
});
