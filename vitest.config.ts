import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // The guide's demo repository (.capture) contains sample test files that are not DevPulse tests.
    exclude: ['**/node_modules/**', '**/dist/**', '.capture/**'],
    hookTimeout: 15_000,
    maxWorkers: 4,
    testTimeout: 15_000,
  },
})
