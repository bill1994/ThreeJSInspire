import { defineConfig } from 'vite';
import basicSsl from '@vitejs/plugin-basic-ssl';

// `VITE_HTTPS=1 npm run dev` serves TLS with a self-signed cert. It exists for one reason:
// `navigator.gpu` is [SecureContext], so a LAN address such as http://192.168.1.24:5173 gets
// no WebGPU at all — WebGPURenderer silently falls back to WebGL2 and src/renderer.ts refuses
// to boot. `http://localhost` is a secure context and needs none of this, so the flag is off by
// default and plain `npm run dev` keeps its old behaviour.
const https = process.env.VITE_HTTPS === '1';

export default defineConfig({
  plugins: https ? [basicSsl({ name: 'porco-dev' })] : [],
  server: {
    port: 5173,
    // The ZCode harness ("DeepSeek Harness.exe") writes files atomically via
    // `.<name>.<pid>.<uuid>.tmpdir/<name>.tmp` inside watched directories; on
    // Windows vite's fs.watch hits EBUSY on those transient files and the unhandled
    // watcher error kills the dev server. They are never real sources — never watch them.
    watch: {
      ignored: [
        '**/.*.tmpdir/**',
        '**/*.tmp',
        '**/docs/**',
        '**/artifacts/**',
        '**/public/**',
        '**/scripts/**',
        '**/*.glb',
        '**/*.gltf',
        '**/*.bin',
      ],
    },
  },
  build: { target: 'es2022' },
});
