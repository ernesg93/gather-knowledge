import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root,
  base: './',
  envDir: false,
  envPrefix: [],
  publicDir: false,
  build: { outDir: 'dist', emptyOutDir: true },
  plugins: [{
    name: 'share-android-static-files',
    buildStart() {
      for (const name of ['sw.js', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png']) {
        this.emitFile({ type: 'asset', fileName: name, source: readFileSync(new URL(name, import.meta.url)) });
      }
    },
  }],
});
