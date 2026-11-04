// Prueba del servidor empaquetado con un cliente MCP real (como haría Claude Desktop)
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const Calc = createRequire(import.meta.url)('../src/calc.js');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'asea-'));
const d = Calc.datosIniciales(); delete d.horario; // como un datos.json antiguo
d.items.push({ id: 'x1', tipo: 'entrega', modulo: '0522', titulo: 'Práctica CT', fecha: new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10), hecho: false, adjuntos: [] });
d.apuntes.push({ id: 'p1', modulo: '0517', titulo: 'Tema 3', texto: 'Atenuación del derivador', fecha: '2026-11-03', adjuntos: [] });
fs.writeFileSync(path.join(dir, 'datos.json'), JSON.stringify(d));

const t = new StdioClientTransport({ command: 'node', args: ['paquete/server/index.js'], env: { ...process.env, ASISTENTE_SEA_CARPETA: dir } });
const c = new Client({ name: 'prueba', version: '1' });
await c.connect(t);
const txt = async (name, args = {}) => { const r = await c.callTool({ name, arguments: args }); return { t: r.content[0].text, err: !!r.isError }; };

const herramientas = (await c.listTools()).tools.map((x) => x.name).sort();
assert.deepStrictEqual(herramientas, ['anotar', 'crear_elemento', 'editar_elemento', 'leer_apuntes', 'listar_pendientes', 'ver_agenda', 'ver_horario', 'ver_modulos']);
assert.match((await c.getServerVersion()).name, /asistente-sea/);
assert.match(c.getInstructions(), /Grado Superior/);

const martes = '2026-11-10'; // martes: Redes y CT 1ª–2ª, Gestión montaje 3ª–6ª
const ag = await txt('ver_agenda', { fecha: martes });
assert.match(ag.t, /1ª–2ª hora: 0522 Redes y CT/); assert.match(ag.t, /3ª–6ª hora: 0602/);
assert.match((await txt('ver_horario')).t, /viernes: .*Optativa/);

const cr = await txt('crear_elemento', { tipo: 'examen', modulo: 'ict', titulo: 'Examen tema 3', fecha: '2026-11-19' });
assert.ok(!cr.err, cr.t); assert.match(cr.t, /0517 ICT/);
assert.ok((await txt('crear_elemento', { tipo: 'examen', modulo: 'química', titulo: 'x' })).err);
assert.ok((await txt('crear_elemento', { tipo: 'tarea', modulo: '0517', titulo: 'x', fecha: '19/11' })).err);
await txt('anotar', { texto: 'Llevar el polímetro' });
assert.match((await txt('ver_agenda')).t, /Llevar el polímetro/);
assert.match((await txt('listar_pendientes', { modulo: 'redes' })).t, /Práctica CT/);
const ed = await txt('editar_elemento', { id: 'x1', hecho: true });
assert.match(ed.t, /HECHO/);
assert.match((await txt('leer_apuntes', { buscar: 'derivador' })).t, /Tema 3/);
assert.match((await txt('ver_modulos')).t, /0602 Gestión del montaje/);

// Lo escrito se guarda con marcas de sincronización y conserva lo anterior
const final = JSON.parse(fs.readFileSync(path.join(dir, 'datos.json'), 'utf8'));
assert.strictEqual(final.items.length, 2);
assert.ok(final.items.every((i) => i.mod), 'sellos de sincronización');
assert.strictEqual(final.horario.length, 30);
assert.strictEqual(final.recordatorios.length, 1);
assert.ok(fs.existsSync(path.join(dir, 'datos.json.bak')));
await c.close();
console.log('OK extensión: 8 herramientas probadas');
