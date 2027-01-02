import { defineConfig } from 'vitest/config';

// One worker for each of the four files: they wait for each other, so all must run at once.
export default defineConfig({
  test: { include: ['*.case.ts'], maxWorkers: 4, testTimeout: 120_000 },
});
