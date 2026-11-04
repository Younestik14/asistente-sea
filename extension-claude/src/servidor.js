// Extensión "Asistente SEA" para Claude Desktop: le da a Claude acceso a los datos de la app
// (carpeta "Asistente SEA" del Escritorio de OneDrive). Escribe con la misma fusión que la app.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import Calc from '../../src/calc.js';

// ---------- dónde están los datos ----------
const tieneDatos = (r) => { try { return fs.statSync(path.join(r, 'datos.json')).isFile(); } catch { return false; } };
export function localizarCarpeta() {
  if (process.env.ASISTENTE_SEA_CARPETA && tieneDatos(process.env.ASISTENTE_SEA_CARPETA)) return process.env.ASISTENTE_SEA_CARPETA;
  try { // la app deja aquí la ruta real del Escritorio (puede estar redirigido a OneDrive)
    const r = JSON.parse(fs.readFileSync(path.join(os.homedir(), '.asistente-sea.json'), 'utf8')).raiz;
    if (tieneDatos(r)) return r;
  } catch { /* se prueba lo habitual */ }
  const casa = os.homedir();
  let bases = [];
  try { bases = fs.readdirSync(casa).filter((d) => /^OneDrive/i.test(d)).map((d) => path.join(casa, d)); } catch { /* nada */ }
  for (const b of [...bases, casa]) for (const e of ['Escritorio', 'Desktop']) {
    const r = path.join(b, e, 'Asistente SEA');
    if (tieneDatos(r)) return r;
  }
  throw new Error('No encuentro la carpeta "Asistente SEA". Abre una vez la app Asistente SEA en este ordenador y vuelve a intentarlo.');
}

const archivo = () => path.join(localizarCarpeta(), 'datos.json');
function completar(d) { if (!d.horario?.length) d.horario = Calc.horarioInicial(); d.recordatorios ||= []; d.items ||= []; d.apuntes ||= []; return d; }
const leer = () => completar(JSON.parse(fs.readFileSync(archivo(), 'utf8')));

// Lee, aplica el cambio, sella lo cambiado y fusiona con lo que haya en disco justo antes de escribir
function modificar(cambiar) {
  const f = archivo();
  const antes = JSON.parse(fs.readFileSync(f, 'utf8'));
  const d = completar(JSON.parse(JSON.stringify(antes)));
  const resultado = cambiar(d);
  if (resultado?.isError) return resultado; // nada que guardar
  Calc.marcarCambios(antes, d, Date.now());
  const fusion = Calc.fusionar(JSON.parse(fs.readFileSync(f, 'utf8')), d);
  const tmp = f + '.tmp-claude';
  fs.writeFileSync(tmp, JSON.stringify(fusion, null, 2));
  fs.copyFileSync(f, f + '.bak');
  fs.renameSync(tmp, f);
  return resultado;
}

// ---------- utilidades ----------
const TIPOS = { tarea: 'Tarea', entrega: 'Entrega', examen: 'Examen' };
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const hoy = () => iso(new Date());
const dias = (f) => Math.round((new Date(f + 'T12:00') - new Date(hoy() + 'T12:00')) / 86400000);
const fmt = (f) => f ? new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' }) : 'sin fecha';
const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const texto = (t) => ({ content: [{ type: 'text', text: t }] });
const fallo = (t) => ({ content: [{ type: 'text', text: t }], isError: true });

export function resolverModulo(d, q) {
  if (!q) return null;
  const n = String(q).toLowerCase().trim();
  return d.modulos.find((m) => m.id.toLowerCase() === n || m.codigo.toLowerCase() === n)
    || d.modulos.find((m) => m.corto.toLowerCase() === n)
    || d.modulos.find((m) => m.corto.toLowerCase().includes(n) || m.nombre.toLowerCase().includes(n)) || null;
}
const nombreMod = (d, id) => { const m = d.modulos.find((x) => x.id === id); return m ? `${m.codigo} ${m.corto}` : id; };
function lineaItem(d, i) {
  const x = i.fecha ? dias(i.fecha) : null;
  const cuando = x === null ? 'sin fecha' : x === 0 ? 'HOY' : x === 1 ? 'mañana' : x < 0 ? `hace ${-x} días` : `en ${x} días`;
  return `- [id ${i.id}] ${TIPOS[i.tipo] || i.tipo}${i.hecho ? ' (HECHO)' : ''}: ${i.titulo} · ${nombreMod(d, i.modulo)} · ${fmt(i.fecha)}${i.hora ? ' ' + i.hora : ''} (${cuando})${i.origen === 'aula' ? ' · del Aula Virtual' : ''}${i.descripcion ? '\n    ' + i.descripcion.slice(0, 400).replace(/\n/g, ' ') : ''}`;
}
const ordenar = (l) => [...l].sort((a, b) => (a.fecha || '9999').localeCompare(b.fecha || '9999'));
const fechaValida = (f) => !f || (/^\d{4}-\d{2}-\d{2}$/.test(f) && !isNaN(new Date(f + 'T12:00')));

// ---------- textos de las herramientas ----------
export function agenda(d, fecha = hoy()) {
  const dt = new Date(fecha + 'T12:00'), dia = ((dt.getDay() + 6) % 7) + 1;
  const clases = Calc.clasesDelDia(d.horario, dia);
  const notas = d.recordatorios.filter((r) => r.fecha === fecha);
  const viejas = fecha === hoy() ? d.recordatorios.filter((r) => !r.hecho && r.fecha < fecha) : [];
  const out = [`Agenda del ${fmt(fecha)} (${fecha}).`, '', clases.length ? 'Clases:' : 'No hay clases ese día.'];
  for (const c of clases) {
    out.push(`- ${c.desde === c.hasta ? c.desde + 'ª' : c.desde + 'ª–' + c.hasta + 'ª'} hora: ${nombreMod(d, c.modulo)}`);
    const pend = ordenar(d.items.filter((i) => i.modulo === c.modulo && !i.hecho && i.fecha && (i.fecha >= fecha || i.tipo !== 'examen'))).slice(0, 5);
    for (const i of pend) out.push('  ' + lineaItem(d, i));
  }
  out.push('', 'Apuntes mentales del día:', ...(notas.length ? notas.map((r) => `- [id ${r.id}] ${r.hecho ? '(hecho) ' : ''}${r.texto}`) : ['- (ninguno)']));
  if (viejas.length) out.push('', 'Apuntes mentales pendientes de días anteriores:', ...viejas.map((r) => `- [id ${r.id}] ${r.texto} (del ${r.fecha})`));
  return out.join('\n');
}

export function pendientes(d, { dias: n = 14, modulo, incluir_hechos = false } = {}) {
  const m = modulo ? resolverModulo(d, modulo) : null;
  if (modulo && !m) return null;
  const lim = iso(new Date(Date.now() + n * 86400000));
  const l = d.items.filter((i) => (incluir_hechos || !i.hecho) && (!m || i.modulo === m.id)
    && (!i.fecha || i.fecha <= lim) && !(i.tipo === 'examen' && i.fecha && i.fecha < hoy()));
  return l.length ? ordenar(l).map((i) => lineaItem(d, i)).join('\n') : 'Nada pendiente con esos criterios.';
}

export function modulos(d) {
  return d.modulos.map((m) => {
    const media = Calc.notaModulo(m);
    const ras = (m.ras || []).map((r) => `    · ${r.nombre} (peso ${r.peso || '?'}%): nota ${Calc.notaRA(r)?.toFixed(2) ?? 'sin nota'} — ${(r.notas || []).map((x) => `${x.nombre} ${x.nota === '' ? 'sin nota' : x.nota} (${x.peso || '?'}%)`).join(', ') || 'sin actividades'}`);
    const aula = (d.moodle?.notas?.[m.id] || []).flatMap((c) => c.filas.map((f) => `    · Aula Virtual — ${f.nombre}: ${f.nota}${f.rango ? ' (' + f.rango + ')' : ''}`));
    return [`- ${m.codigo} ${m.nombre} ("${m.corto}", id ${m.id}). Media por RA: ${media === null ? 'sin notas' : media.toFixed(2)}`, ...ras, ...aula].join('\n');
  }).join('\n');
}

export function apuntes(d, { modulo, buscar } = {}) {
  const m = modulo ? resolverModulo(d, modulo) : null;
  if (modulo && !m) return null;
  const q = buscar?.toLowerCase();
  const l = d.apuntes.filter((a) => (!m || a.modulo === m.id) && (!q || `${a.titulo} ${a.texto}`.toLowerCase().includes(q)));
  if (!l.length) return 'No hay apuntes con esos criterios.';
  let resto = 60000;
  return l.map((a) => {
    const t = (a.texto || '').slice(0, Math.max(0, resto)); resto -= t.length;
    return `### ${a.titulo} (${nombreMod(d, a.modulo)}, actualizado ${a.fecha || '?'})\n${t || '(sin texto)'}${a.adjuntos?.length ? '\nAdjuntos: ' + a.adjuntos.join(', ') : ''}`;
  }).join('\n\n');
}

export function horario(d) {
  const nombres = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes'];
  return nombres.map((n, i) => `${n}: ${Calc.clasesDelDia(d.horario, i + 1).map((c) => `${c.desde}ª${c.hasta > c.desde ? '–' + c.hasta + 'ª' : ''} ${nombreMod(d, c.modulo)}`).join(', ') || 'sin clase'}`).join('\n');
}

// ---------- servidor MCP ----------
const INSTRUCCIONES = `Asistente SEA: datos del curso de Younes, alumno de 2º del ciclo de Grado Superior "Sistemas Electrotécnicos y Automatizados" (CIFP Politécnico de Cartagena, FP Dual).
Usa estas herramientas cuando pregunte por su agenda, clases, tareas, entregas, exámenes, notas o apuntes, o cuando pida apuntar algo. Responde en español.
Antes de crear algo, si falta el módulo o la fecha y no se deduce, pregúntalo. Calcula las fechas relativas ("el jueves") a partir de la fecha de hoy que devuelve ver_agenda.
Para preguntas de repaso, lee primero sus apuntes del módulo con leer_apuntes y pon las soluciones al final. Para dudas técnicas del temario (REBT e ITC-BT, ICT, redes y CT, automatismos, domótica) cita la norma cuando corresponda y avisa si no estás seguro de un valor.`;

export function crearServidor() {
  const s = new McpServer({ name: 'asistente-sea', version: '1.0.0' }, { instructions: INSTRUCCIONES });
  const seguro = (fn) => async (args) => { try { return await fn(args || {}); } catch (e) { return fallo(e.message); } };

  s.registerTool('ver_agenda', {
    title: 'Ver agenda del día',
    description: 'Agenda de un día: clases que tiene según su horario, entregas y exámenes próximos de esos módulos, y sus apuntes mentales. Sin fecha = hoy.',
    inputSchema: { fecha: z.string().optional().describe('AAAA-MM-DD; por defecto hoy') },
  }, seguro(({ fecha }) => {
    if (!fechaValida(fecha)) return fallo('Fecha no válida, usa AAAA-MM-DD');
    return texto(`Hoy es ${fmt(hoy())} (${hoy()}).\n\n` + agenda(leer(), fecha || hoy()));
  }));

  s.registerTool('listar_pendientes', {
    title: 'Listar tareas, entregas y exámenes',
    description: 'Tareas, entregas y exámenes pendientes en los próximos días (incluye lo atrasado). Opcionalmente de un módulo.',
    inputSchema: {
      dias: z.number().int().min(1).max(365).optional().describe('Días hacia delante (por defecto 14)'),
      modulo: z.string().optional().describe('Código (0517), nombre corto (ICT) o parte del nombre'),
      incluir_hechos: z.boolean().optional(),
    },
  }, seguro((a) => { const r = pendientes(leer(), a); return r === null ? fallo('No encuentro ese módulo') : texto(r); }));

  s.registerTool('ver_modulos', {
    title: 'Ver módulos y notas',
    description: 'Lista de módulos de 2º con su media, notas por resultado de aprendizaje (RA) y calificaciones importadas del Aula Virtual.',
    inputSchema: {},
  }, seguro(() => texto(modulos(leer()))));

  s.registerTool('ver_horario', {
    title: 'Ver horario semanal',
    description: 'Horario de clases de lunes a viernes por franjas (1ª a 6ª hora).',
    inputSchema: {},
  }, seguro(() => texto(horario(leer()))));

  s.registerTool('leer_apuntes', {
    title: 'Leer apuntes',
    description: 'Texto de los apuntes del alumno, opcionalmente de un módulo o que contengan una palabra.',
    inputSchema: { modulo: z.string().optional(), buscar: z.string().optional() },
  }, seguro((a) => { const r = apuntes(leer(), a); return r === null ? fallo('No encuentro ese módulo') : texto(r); }));

  s.registerTool('crear_elemento', {
    title: 'Apuntar tarea, entrega o examen',
    description: 'Apunta una tarea, entrega o examen en la app.',
    inputSchema: {
      tipo: z.enum(['tarea', 'entrega', 'examen']),
      modulo: z.string().describe('Código (0517), nombre corto (ICT) o parte del nombre'),
      titulo: z.string().min(1),
      fecha: z.string().optional().describe('AAAA-MM-DD'),
      hora: z.string().optional().describe('HH:MM'),
      descripcion: z.string().optional(),
    },
  }, seguro((a) => {
    if (!fechaValida(a.fecha)) return fallo('Fecha no válida, usa AAAA-MM-DD');
    return modificar((d) => {
      const m = resolverModulo(d, a.modulo);
      if (!m) return fallo(`No encuentro el módulo "${a.modulo}". Módulos: ${d.modulos.map((x) => x.codigo + ' ' + x.corto).join(', ')}`);
      const it = { id: nid(), hecho: false, adjuntos: [], origen: 'claude', tipo: a.tipo, modulo: m.id, titulo: a.titulo, fecha: a.fecha || '', hora: a.hora || '', descripcion: a.descripcion || '' };
      d.items.push(it);
      return texto(`Apuntado:\n${lineaItem(d, it)}`);
    });
  }));

  s.registerTool('editar_elemento', {
    title: 'Editar o marcar como hecho',
    description: 'Cambia una tarea/entrega/examen existente (por su id): marcar hecho, cambiar fecha, título o descripción.',
    inputSchema: {
      id: z.string(), hecho: z.boolean().optional(), titulo: z.string().optional(),
      fecha: z.string().optional().describe('AAAA-MM-DD'), hora: z.string().optional(), descripcion: z.string().optional(),
    },
  }, seguro((a) => {
    if (!fechaValida(a.fecha)) return fallo('Fecha no válida, usa AAAA-MM-DD');
    return modificar((d) => {
      const it = d.items.find((i) => i.id === a.id);
      if (!it) return fallo('No existe ningún elemento con ese id; usa listar_pendientes para verlos.');
      for (const k of ['hecho', 'titulo', 'fecha', 'hora', 'descripcion']) if (a[k] !== undefined) it[k] = a[k];
      if (a.fecha !== undefined) d.avisados = (d.avisados || []).filter((x) => x !== it.id);
      return texto(`Actualizado:\n${lineaItem(d, it)}`);
    });
  }));

  s.registerTool('anotar', {
    title: 'Añadir apunte mental',
    description: 'Añade una nota rápida ("apunte mental") a la agenda de un día. Sin fecha = hoy.',
    inputSchema: { texto: z.string().min(1), fecha: z.string().optional().describe('AAAA-MM-DD') },
  }, seguro((a) => {
    if (!fechaValida(a.fecha)) return fallo('Fecha no válida, usa AAAA-MM-DD');
    return modificar((d) => {
      d.recordatorios.push({ id: nid(), fecha: a.fecha || hoy(), texto: a.texto, hecho: false });
      return texto(`Anotado en la agenda del ${fmt(a.fecha || hoy())}: ${a.texto}`);
    });
  }));
  return s;
}

if (process.env.ASISTENTE_SEA_NO_ARRANCAR !== '1') {
  await crearServidor().connect(new StdioServerTransport());
}
