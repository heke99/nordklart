import { defineConfig } from 'vitest/config'
import { resolve } from 'node:path'

export default defineConfig({
  resolve: { alias: { '@': resolve('.') } },
  test: {
    environment: 'node',
    setupFiles: ['tests/unit/setup.ts'],
    include: ['tests/audit/payroll-chain.spec.ts'],
    maxWorkers: 1,
    testTimeout: 60000,
    hookTimeout: 60000,
  },
})
