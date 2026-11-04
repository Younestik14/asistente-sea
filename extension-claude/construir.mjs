// Empaqueta el servidor en un solo archivo y genera asistente-sea.mcpb para Claude Desktop
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

fs.rmSync('paquete', { recursive: true, force: true });
fs.mkdirSync('paquete/server', { recursive: true });
await build({ entryPoints: ['src/servidor.js'], bundle: true, platform: 'node', format: 'esm', target: 'node18', outfile: 'paquete/server/index.js',
  banner: { js: "import { createRequire } from 'module'; const require = createRequire(import.meta.url);" } });
fs.writeFileSync('paquete/server/package.json', JSON.stringify({ type: 'module' }));
fs.copyFileSync('manifest.json', 'paquete/manifest.json');
fs.copyFileSync('icon.png', 'paquete/icon.png');
execFileSync('npx', ['mcpb', 'validate', 'paquete/manifest.json'], { stdio: 'inherit' });
execFileSync('npx', ['mcpb', 'pack', 'paquete', 'asistente-sea.mcpb'], { stdio: 'inherit' });
