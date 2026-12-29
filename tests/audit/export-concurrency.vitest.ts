import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

// Requires the migrated, disposable PostgreSQL instance and a local PostgREST binary.
export default defineConfig({
  resolve: { alias: { '@': resolve('.') } },
  test: {
    environment: 'node',
    setupFiles: ['tests/pg/setup.ts'],
    include: ['tests/audit/export-concurrency.spec.ts'],
    fileParallelism: false,
    maxWorkers: 1,
    testTimeout: 120000,
    hookTimeout: 120000,
  },
})
