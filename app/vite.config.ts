import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import wasm from 'vite-plugin-wasm';
import { fileURLToPath } from 'node:url';
import { cpSync, createReadStream, existsSync, statSync } from 'node:fs';
import { join, normalize, resolve, sep } from 'node:path';

// Contract sources live one workspace up; the app imports the same simulator
// and witnesses the tests drive.
const contractSrc = fileURLToPath(new URL('../contracts/src', import.meta.url));
const judgesDir = fileURLToPath(new URL('../judges', import.meta.url));

// compactc output: prover/verifier keys, zkir and the integrity manifest.
// In Preprod mode the wallet proves each call with these, fetched from /zk/vault/.
const zkSource = join(contractSrc, 'managed', 'vault');
const ZK_URL = '/zk/vault/';
const ZK_PARTS = ['compiler', 'keys', 'zkir'];

function serveZkArtifacts(): Plugin {
  return {
    name: 'silent-alarm-zk:serve',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = req.url?.split('?')[0] ?? '';
        if (!url.startsWith(ZK_URL)) return next();
        const file = join(zkSource, normalize(decodeURIComponent(url.slice(ZK_URL.length))));
        const inside = ZK_PARTS.some((p) => file.startsWith(join(zkSource, p) + sep));
        if (!inside || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          res.end('not found');
          return;
        }
        res.setHeader('Content-Type', file.endsWith('.json') ? 'application/json' : 'application/octet-stream');
        res.setHeader('Content-Length', String(statSync(file).size));
        createReadStream(file).pipe(res);
      });
    },
  };
}

function copyZkArtifacts(): Plugin {
  let outDir = 'dist';
  return {
    name: 'silent-alarm-zk:copy',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const missing = ZK_PARTS.filter((p) => !existsSync(join(zkSource, p)));
      if (missing.length) {
        this.warn(`ZK artifacts missing (${missing.join(', ')}): run "npm run compile". Simulator mode still works.`);
      }
      for (const p of ZK_PARTS) {
        if (existsSync(join(zkSource, p))) cpSync(join(zkSource, p), join(outDir, 'zk', 'vault', p), { recursive: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [wasm(), react(), serveZkArtifacts(), copyZkArtifacts()],
  resolve: { alias: { '@contract': contractSrc, '@judges': judgesDir } },
  server: { fs: { allow: ['..'] } },
  build: { target: 'esnext', chunkSizeWarningLimit: 4096 },
});
