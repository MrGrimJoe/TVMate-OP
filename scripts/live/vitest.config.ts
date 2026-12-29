import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['scripts/live/*.live.ts'], environment: 'node', testTimeout: 900_000 } });
