import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const cacheDir = process.env.SIMULATION_CACHE_DIR;
if (!cacheDir || !path.isAbsolute(cacheDir)) throw new Error('SIMULATION_CACHE_DIR debe ser una ruta absoluta dentro del directorio temporal de la prueba.');
export default defineConfig({
  root: here,
  envDir: '/dev/null',
  cacheDir,
  plugins: [react()],
  resolve: { alias: [
    { find: /(?:\.\/|\.\.\/)services\/firebaseAuth\.ts$/, replacement: path.join(here, 'auth.js') },
    { find: /(?:\.\/|\.\.\/)services\/googleDrive\.ts$/, replacement: path.join(here, 'drive.js') },
    { find: /(?:\.\/|\.\.\/)services\/vaultPreferences\.ts$/, replacement: path.join(here, 'preferences.js') },
  ] },
  server: { host: '127.0.0.1', fs: { allow: [path.resolve(here, '../..')] } },
});
