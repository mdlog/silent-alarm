import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

// Unit tests for the app's pure logic (guardian scheduling, bundle codec,
// formatting) and the simulator client the demo runs on. No DOM needed.
export default defineConfig({
  resolve: { alias: { '@contract': fileURLToPath(new URL('../contracts/src', import.meta.url)) } },
  test: { include: ['src/**/*.test.ts'], globals: true, environment: 'node' },
});
