// Copia la interfaz compartida de ../src a www/ y empaqueta la capa Android
import { build } from 'esbuild';
import fs from 'node:fs';

fs.rmSync('www', { recursive: true, force: true });
fs.mkdirSync('www');
for (const f of ['style.css', 'calc.js', 'moodle.js', 'ia.js', 'app.js', 'icono.png']) fs.copyFileSync(`../src/${f}`, `www/${f}`);
let html = fs.readFileSync('../src/index.html', 'utf8')
  .replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,
    `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' https://graph.microsoft.com">`)
  .replace('<script src="calc.js"></script>', '<script src="calc.js"></script>\n  <script src="plataforma.js"></script>');
if (!html.includes('plataforma.js')) throw new Error('No se pudo insertar plataforma.js en index.html');
fs.writeFileSync('www/index.html', html);
await build({ entryPoints: ['plataforma-android.js'], bundle: true, format: 'iife', target: 'chrome100', outfile: 'www/plataforma.js' });
console.log('www listo');
