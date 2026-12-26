import { pathToFileURL } from 'node:url';
import path from 'node:path';
const configPath = pathToFileURL(path.resolve('pruebas/simulacion-captura/vite.config.js')).href;
export default (await import(configPath)).default;
