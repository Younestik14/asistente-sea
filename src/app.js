/* global Calc */
let D = null;                 // datos en memoria (espejo de datos.json)
let estado = { vista: 'inicio', modulo: null, pestana: 'tareas', mes: null };

// ---------- utilidades ----------
function h(tag, attrs = {}, ...hijos) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) p.startsWith('--') ? el.style.setProperty(p, x) : (el.style[p] = x);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of hijos.flat()) if (c !== null && c !== undefined && c !== false) el.append(c.nodeType ? c : String(c));
  return el;
}
const id = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const hoyISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const mod = (mid) => D.modulos.find((m) => m.id === mid);
const fmtFecha = (f) => f ? new Date(f + 'T12:00').toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' }) : 'Sin fecha';
const diasHasta = (f) => Math.round((new Date(f + 'T12:00') - new Date(hoyISO() + 'T12:00')) / 86400000);
const fmtNota = (n) => n === null ? '—' : n.toFixed(2).replace('.', ',');
const TIPOS = { tarea: 'Tarea', entrega: 'Entrega', examen: 'Examen' };

let previo = null;            // última versión guardada, para saber qué ha cambiado
const clon = (o) => JSON.parse(JSON.stringify(o));
function adoptar(datos) { D = datos; previo = clon(D); }
async function guardar() {
  Calc.marcarCambios(previo, D, Date.now());
  adoptar(await window.api.guardar(D)); // devuelve lo fusionado con otros dispositivos
  render();
}
async function recargar() {
  // Con un formulario abierto se espera a cerrarlo, para no editar un objeto ya sustituido
  const dlg = document.getElementById('modal');
  if (dlg.open) { dlg.addEventListener('close', () => setTimeout(recargar, 800), { once: true }); return; }
  adoptar(await window.api.cargar()); render();
}

// ---------- formulario modal genérico ----------
function formulario(titulo, campos, valores = {}) {
  const dlg = document.getElementById('modal'), form = document.getElementById('modal-form');
  form.replaceChildren(h('h3', {}, titulo));
  for (const c of campos) {
    let input;
    const v = valores[c.k] ?? c.def ?? '';
    if (c.tipo === 'select') input = h('select', { name: c.k }, c.ops.map(([val, txt]) => h('option', { value: val, selected: val === v }, txt)));
    else if (c.tipo === 'textarea') { input = h('textarea', { name: c.k }); input.value = v; }
    else input = h('input', { name: c.k, type: c.tipo || 'text', value: v, required: c.req, step: c.step, min: c.min, max: c.max });
    form.append(h('label', {}, c.etq, input));
  }
  form.append(h('div', { class: 'acciones' },
    h('button', { class: 'btn', value: 'cancelar', formnovalidate: true }, 'Cancelar'),
    h('button', { class: 'btn prim', value: 'ok' }, 'Guardar')));
  dlg.showModal();
  form.querySelector('input,select,textarea')?.focus();
  return new Promise((res) => {
    dlg.addEventListener('close', () => {
      if (dlg.returnValue !== 'ok') return res(null);
      res(Object.fromEntries(new FormData(form)));
    }, { once: true });
  });
}

// ---------- elementos (tareas, entregas, exámenes) ----------
async function editarItem(item, defectos = {}) {
  const nuevo = !item;
  const v = await formulario(nuevo ? 'Nuevo' : 'Editar', [
    { k: 'tipo', etq: 'Tipo', tipo: 'select', ops: Object.entries(TIPOS) },
    { k: 'modulo', etq: 'Módulo', tipo: 'select', ops: D.modulos.map((m) => [m.id, `${m.codigo} · ${m.corto}`]) },
    { k: 'titulo', etq: 'Título', req: true },
    { k: 'fecha', etq: 'Fecha (entrega o examen)', tipo: 'date' },
    { k: 'hora', etq: 'Hora (opcional)', tipo: 'time' },
    { k: 'descripcion', etq: 'Descripción / temario', tipo: 'textarea' },
  ], item || defectos);
  if (!v) return;
  if (nuevo) D.items.push({ id: id(), hecho: false, adjuntos: [], ...v });
  else {
    // si cambia la fecha, vuelve a avisar
    if (v.fecha !== item.fecha) D.avisados = D.avisados.filter((x) => x !== item.id);
    Object.assign(item, v);
  }
  await guardar();
}

async function adjuntarA(obj, mid, sub) {
  const rutas = await window.api.adjuntar(mod(mid).carpeta, sub);
  if (!rutas.length) return;
  obj.adjuntos = [...(obj.adjuntos || []), ...rutas];
  await guardar();
}

function vistaAdjuntos(obj) {
  if (!obj.adjuntos?.length) return null;
  return h('div', { class: 'adjuntos' }, obj.adjuntos.map((r) =>
    h('button', { title: 'Abrir ' + r, onclick: () => window.api.abrir(r) }, '📎 ' + r.split(/[\\/]/).pop())));
}

function filaItem(it, conModulo) {
  const m = mod(it.modulo), d = it.fecha ? diasHasta(it.fecha) : null;
  const claseFecha = it.hecho || d === null ? '' : d < 0 ? 'tarde' : d <= 7 ? 'pronto' : '';
  const cuando = d === null ? '' : d === 0 ? ' (hoy)' : d === 1 ? ' (mañana)' : d < 0 ? ` (hace ${-d} d)` : ` (en ${d} d)`;
  return h('div', { class: 'fila' + (it.hecho ? ' hecho' : '') },
    it.tipo !== 'examen' ? h('input', { type: 'checkbox', checked: it.hecho, 'aria-label': 'Hecho', onchange: async (e) => { it.hecho = e.target.checked; await guardar(); } }) : null,
    conModulo ? h('span', { class: 'punto', style: { background: m?.color }, title: m?.nombre }) : null,
    h('div', { class: 'crece' },
      h('div', { class: 'titulo' }, it.titulo),
      h('div', { class: 'meta' },
        h('span', { class: 'fecha ' + claseFecha }, fmtFecha(it.fecha) + (it.hora ? ' · ' + it.hora : '') + cuando),
        conModulo && m ? ' · ' + m.corto : ''),
      it.descripcion ? h('div', { class: 'desc' }, it.descripcion) : null,
      vistaAdjuntos(it)),
    it.origen === 'aula' ? h('span', { class: 'etiqueta', title: 'Importado del Aula Virtual' }, 'Aula') : null,
    h('span', { class: 'etiqueta ' + it.tipo }, TIPOS[it.tipo]),
    h('button', { class: 'btn mini', onclick: () => adjuntarA(it, it.modulo, 'Entregas') }, 'Adjuntar'),
    h('button', { class: 'btn mini', onclick: () => editarItem(it) }, 'Editar'),
    h('button', { class: 'btn mini peligro', onclick: async () => {
      if (!confirm(`¿Borrar "${it.titulo}"? (los archivos adjuntos se quedan en la carpeta)`)) return;
      D.items = D.items.filter((x) => x !== it); await guardar();
    } }, 'Borrar'));
}

const ordenar = (lista) => [...lista].sort((a, b) => (a.hecho - b.hecho) || (a.fecha || '9999').localeCompare(b.fecha || '9999'));
const listaOVacio = (lista, conModulo, txt) => lista.length ? h('div', { class: 'lista' }, ordenar(lista).map((i) => filaItem(i, conModulo))) : h('div', { class: 'vacio' }, txt);

// ---------- vistas ----------
function vistaInicio() {
  const hoy = hoyISO();
  const pend = D.items.filter((i) => !i.hecho && !(i.tipo === 'examen' && i.fecha && i.fecha < hoy));
  const atrasados = pend.filter((i) => i.fecha && i.fecha < hoy);
  const proximos = pend.filter((i) => i.fecha && i.fecha >= hoy && diasHasta(i.fecha) <= 14);
  const sinFecha = pend.filter((i) => !i.fecha);
  return [
    h('div', { class: 'cabecera' },
      h('div', { class: 'crece' }, h('h1', {}, 'Inicio'),
        h('p', { class: 'sub' }, new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }))),
      h('button', { class: 'btn prim', onclick: () => editarItem(null, { fecha: hoy }) }, '+ Nuevo')),
    atrasados.length ? [h('h2', {}, `Atrasado (${atrasados.length})`), listaOVacio(atrasados, true)] : null,
    h('h2', {}, 'Próximos 14 días'), listaOVacio(proximos, true, 'Nada en las próximas dos semanas.'),
    sinFecha.length ? [h('h2', {}, 'Sin fecha'), listaOVacio(sinFecha, true)] : null,
    h('h2', {}, 'Módulos'),
    h('div', { class: 'tarjetas' }, D.modulos.map((m) => {
      const p = D.items.filter((i) => i.modulo === m.id && !i.hecho && i.tipo !== 'examen').length;
      return h('div', { class: 'tarjeta', style: { '--c': m.color }, tabindex: 0, role: 'button',
        onclick: () => ir('modulo', m.id), onkeydown: (e) => e.key === 'Enter' && ir('modulo', m.id) },
        h('div', { class: 'meta' }, m.codigo), h('div', { class: 'titulo' }, m.corto),
        h('div', { class: 'resumen' }, `${p} pendiente(s) · nota ${fmtNota(Calc.notaModulo(m))}`));
    })),
  ];
}

function vistaCalendario() {
  const base = estado.mes || hoyISO().slice(0, 7);
  const [y, mo] = base.split('-').map(Number);
  const primero = new Date(y, mo - 1, 1);
  const inicio = new Date(y, mo - 1, 1 - ((primero.getDay() + 6) % 7)); // lunes
  const cambiar = (delta) => { const d = new Date(y, mo - 1 + delta, 1); estado.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); };
  const celdas = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(inicio); d.setDate(inicio.getDate() + i);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const delDia = D.items.filter((it) => it.fecha === iso);
    celdas.push(h('div', { class: 'dia' + (d.getMonth() !== mo - 1 ? ' fuera' : '') + (iso === hoyISO() ? ' hoy' : ''),
      title: 'Añadir el ' + fmtFecha(iso), onclick: () => editarItem(null, { fecha: iso }) },
      h('span', { class: 'n' }, d.getDate()),
      delDia.map((it) => h('button', { class: 'chip' + (it.hecho ? ' hecho' : ''), style: { background: mod(it.modulo)?.color },
        title: `${TIPOS[it.tipo]} · ${mod(it.modulo)?.corto}: ${it.titulo}`,
        onclick: (e) => { e.stopPropagation(); editarItem(it); } }, (it.tipo === 'examen' ? '📝 ' : '') + it.titulo))));
  }
  return [
    h('div', { class: 'cabecera' },
      h('div', { class: 'crece' }, h('h1', {}, primero.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })),
        h('p', { class: 'sub' }, 'Pulsa un día para añadir algo.')),
      h('button', { class: 'btn', onclick: () => cambiar(-1) }, '‹ Anterior'),
      h('button', { class: 'btn', onclick: () => { estado.mes = null; render(); } }, 'Hoy'),
      h('button', { class: 'btn', onclick: () => cambiar(1) }, 'Siguiente ›')),
    h('div', { class: 'cal' }, ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((d) => h('div', { class: 'dsem' }, d)), celdas),
  ];
}

function vistaModulo() {
  const m = mod(estado.modulo);
  const pest = [['tareas', 'Tareas y entregas'], ['examenes', 'Exámenes'], ['apuntes', 'Apuntes'], ['notas', 'Notas (RA)']];
  let cuerpo;
  if (estado.pestana === 'tareas') cuerpo = [
    h('button', { class: 'btn prim', onclick: () => editarItem(null, { modulo: m.id, tipo: 'entrega' }) }, '+ Tarea o entrega'), h('p'),
    listaOVacio(D.items.filter((i) => i.modulo === m.id && i.tipo !== 'examen'), false, 'Sin tareas ni entregas.')];
  else if (estado.pestana === 'examenes') cuerpo = [
    h('button', { class: 'btn prim', onclick: () => editarItem(null, { modulo: m.id, tipo: 'examen' }) }, '+ Examen'), h('p'),
    listaOVacio(D.items.filter((i) => i.modulo === m.id && i.tipo === 'examen'), false, 'Sin exámenes.')];
  else if (estado.pestana === 'apuntes') cuerpo = vistaApuntes(m);
  else cuerpo = vistaNotas(m);

  return [
    h('div', { class: 'cabecera' },
      h('span', { class: 'punto', style: { background: m.color, width: '16px', height: '16px', marginTop: '6px' } }),
      h('div', { class: 'crece' }, h('h1', {}, m.corto), h('p', { class: 'sub' }, `${m.codigo} · ${m.nombre}`)),
      h('button', { class: 'btn', onclick: async () => {
        const v = await formulario('Editar módulo', [
          { k: 'corto', etq: 'Nombre corto', req: true }, { k: 'nombre', etq: 'Nombre completo', req: true },
          { k: 'color', etq: 'Color', tipo: 'color' }], m);
        if (v) { Object.assign(m, v); await guardar(); } // la carpeta no se renombra para no romper adjuntos
      } }, 'Editar'),
      h('button', { class: 'btn', onclick: () => window.api.carpeta(m.carpeta) }, '📁 Abrir carpeta')),
    h('div', { class: 'pestanas', role: 'tablist' }, pest.map(([k, t]) =>
      h('button', { role: 'tab', 'aria-selected': String(estado.pestana === k), class: estado.pestana === k ? 'activo' : '',
        onclick: () => { estado.pestana = k; render(); } }, t))),
    cuerpo,
  ];
}

function vistaApuntes(m) {
  const lista = D.apuntes.filter((a) => a.modulo === m.id).sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
  const editar = async (ap) => {
    const v = await formulario(ap ? 'Editar apunte' : 'Nuevo apunte', [
      { k: 'titulo', etq: 'Título / tema', req: true }, { k: 'texto', etq: 'Apuntes', tipo: 'textarea' }], ap || {});
    if (!v) return;
    if (ap) Object.assign(ap, v, { fecha: hoyISO() });
    else D.apuntes.push({ id: id(), modulo: m.id, adjuntos: [], fecha: hoyISO(), ...v });
    await guardar();
  };
  return [
    h('button', { class: 'btn prim', onclick: () => editar(null) }, '+ Apunte'), h('p'),
    lista.length ? h('div', { class: 'lista' }, lista.map((ap) => h('div', { class: 'fila' },
      h('div', { class: 'crece' },
        h('div', { class: 'titulo' }, ap.titulo), h('div', { class: 'meta' }, 'Actualizado ' + fmtFecha(ap.fecha)),
        ap.texto ? h('div', { class: 'desc' }, ap.texto) : null, vistaAdjuntos(ap)),
      h('button', { class: 'btn mini', onclick: () => adjuntarA(ap, m.id, 'Apuntes') }, 'Adjuntar'),
      h('button', { class: 'btn mini', onclick: () => editar(ap) }, 'Editar'),
      h('button', { class: 'btn mini peligro', onclick: async () => {
        if (!confirm(`¿Borrar el apunte "${ap.titulo}"? (los adjuntos se quedan en la carpeta)`)) return;
        D.apuntes = D.apuntes.filter((x) => x !== ap); await guardar();
      } }, 'Borrar'))))
      : h('div', { class: 'vacio' }, 'Sin apuntes. Puedes escribirlos aquí o adjuntar PDFs e imágenes.'),
  ];
}

function vistaNotas(m) {
  // Guardan al salir del campo; data-f permite que render() devuelva el foco al campo siguiente
  const campo = (obj, k, tipo, clase) => h('input', { type: tipo, value: obj[k] ?? '', class: clase, step: tipo === 'number' ? 'any' : null,
    'data-f': obj.id + ':' + k, 'aria-label': { nombre: 'Nombre', peso: 'Peso %', nota: 'Nota' }[k],
    min: tipo === 'number' ? 0 : null, max: k === 'nota' ? 10 : null,
    onchange: async (e) => {
      let v = e.target.value;
      if (tipo === 'number' && v !== '') { v = Number(v.replace(',', '.')); if (k === 'nota') v = Math.min(10, Math.max(0, v)); }
      obj[k] = v; await guardar();
    } });
  const sumaRA = m.ras.reduce((s, r) => s + (Number(r.peso) || 0), 0);
  return [
    h('div', { class: 'cabecera' },
      h('div', { class: 'crece' },
        h('div', { class: 'meta' }, 'Nota del módulo'),
        h('div', { class: 'nota-final' }, fmtNota(Calc.notaModulo(m))),
        m.ras.length && Math.abs(sumaRA - 100) > 0.01 ? h('div', { class: 'alerta' }, `Los pesos de los RA suman ${sumaRA}% (deberían sumar 100%).`) : null),
      h('button', { class: 'btn prim', onclick: async () => {
        m.ras.push({ id: id(), nombre: `RA${m.ras.length + 1}`, peso: '', notas: [] }); await guardar();
      } }, '+ Resultado de aprendizaje')),
    h('p', { class: 'sub' }, 'Cada RA tiene su peso en el módulo, y cada actividad su peso dentro del RA. Solo cuentan las actividades con nota.'),
    m.ras.length ? m.ras.map((ra) => {
      const sumaAct = ra.notas.reduce((s, n) => s + (Number(n.peso) || 0), 0);
      return h('div', { class: 'ra' },
        h('div', { class: 'ra-cab' },
          h('div', { class: 'nombre' }, campo(ra, 'nombre', 'text')),
          h('label', {}, 'Peso % ', campo(ra, 'peso', 'number', 'num-in')),
          h('strong', {}, 'Nota RA: ' + fmtNota(Calc.notaRA(ra))),
          h('button', { class: 'btn mini peligro', onclick: async () => {
            if (!confirm(`¿Borrar ${ra.nombre} y sus notas?`)) return;
            m.ras = m.ras.filter((x) => x !== ra); await guardar();
          } }, 'Borrar RA')),
        h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Actividad / instrumento'), h('th', {}, 'Peso %'), h('th', {}, 'Nota (0-10)'), h('th'))),
          h('tbody', {}, ra.notas.map((n) => h('tr', {},
            h('td', {}, campo(n, 'nombre', 'text')), h('td', {}, campo(n, 'peso', 'number', 'num-in')),
            h('td', {}, campo(n, 'nota', 'number', 'num-in')),
            h('td', {}, h('button', { class: 'btn mini peligro', 'aria-label': 'Borrar actividad', onclick: async () => {
              ra.notas = ra.notas.filter((x) => x !== n); await guardar(); } }, '✕')))))),
        ra.notas.length && Math.abs(sumaAct - 100) > 0.01 ? h('div', { class: 'alerta' }, `Las actividades de este RA suman ${sumaAct}%.`) : null,
        h('p'), h('button', { class: 'btn mini', onclick: async () => {
          ra.notas.push({ id: id(), nombre: 'Examen', peso: '', nota: '' }); await guardar();
        } }, '+ Actividad'));
    }) : h('div', { class: 'vacio' }, 'Añade los RA del módulo (los tienes en la programación didáctica).'),
    vistaNotasAula(m),
  ];
}

function vistaNotasAula(m) {
  const cursos = D.moodle?.notas?.[m.id];
  if (!D.moodle?.base) return null;
  return [
    h('h2', {}, 'Calificaciones del Aula Virtual'),
    !cursos?.length ? h('div', { class: 'vacio' }, 'Sin calificaciones importadas para este módulo (revisa en Ajustes a qué curso corresponde).')
      : cursos.map((c) => h('div', { class: 'ra' },
        h('div', { class: 'ra-cab' }, h('div', { class: 'nombre' }, c.curso)),
        h('table', {},
          h('thead', {}, h('tr', {}, h('th', {}, 'Elemento'), h('th', {}, 'Nota'), h('th', {}, 'Rango'), h('th', {}, '%'))),
          h('tbody', {}, c.filas.map((f) => h('tr', { class: f.total ? 'total' : '' },
            h('td', {}, f.nombre), h('td', {}, f.nota), h('td', {}, f.rango), h('td', {}, f.porcentaje))))))),
    D.moodle.ultima ? h('p', { class: 'meta' }, 'Actualizado ' + new Date(D.moodle.ultima).toLocaleString('es-ES')) : null,
  ];
}

// ---------- Markdown mínimo y seguro (se escapa todo antes de dar formato) ----------
function mdHtml(t) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  const out = []; let lista = null, codigo = null, tabla = null;
  const cerrar = () => { if (lista) { out.push(`</${lista}>`); lista = null; } if (tabla) { out.push(tablaHtml(tabla)); tabla = null; } };
  const tablaHtml = (filas) => {
    const celdas = filas.filter((f) => !/^\|?\s*:?-{2,}/.test(f)).map((f) => f.replace(/^\||\|$/g, '').split('|').map((c) => inline(c.trim())));
    return '<table>' + celdas.map((c, i) => '<tr>' + c.map((x) => i ? `<td>${x}</td>` : `<th>${x}</th>`).join('') + '</tr>').join('') + '</table>';
  };
  for (const l of t.split('\n')) {
    if (l.trim().startsWith('```')) { if (codigo) { out.push(`<pre>${esc(codigo.join('\n'))}</pre>`); codigo = null; } else { cerrar(); codigo = []; } continue; }
    if (codigo) { codigo.push(l); continue; }
    if (/^\s*\|/.test(l)) { if (lista) cerrar(); (tabla ||= []).push(l.trim()); continue; }
    if (tabla) cerrar();
    let m;
    if ((m = l.match(/^(#{1,4})\s+(.*)/))) { cerrar(); out.push(`<h4>${inline(m[2])}</h4>`); }
    else if ((m = l.match(/^\s*[-*•]\s+(.*)/))) { if (lista !== 'ul') { cerrar(); out.push('<ul>'); lista = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { if (lista !== 'ol') { cerrar(); out.push('<ol>'); lista = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
    else if (!l.trim()) cerrar();
    else { cerrar(); out.push(`<p>${inline(l)}</p>`); }
  }
  if (codigo) out.push(`<pre>${esc(codigo.join('\n'))}</pre>`);
  cerrar();
  return out.join('');
}
const md = (t) => { const d = h('div', { class: 'md' }); d.innerHTML = mdHtml(t); return d; };

// ---------- Asistente IA ----------
let iaOcupado = false, iaError = '', iaBorrador = '';
async function preguntarIA(texto) {
  if (!texto.trim() || iaOcupado) return;
  iaOcupado = true; iaError = ''; iaBorrador = ''; estado.alFinal = true; render();
  try { await IA.enviar(texto); } catch (e) { iaError = e.message; iaBorrador = texto; }
  iaOcupado = false; estado.alFinal = true; render();
}

async function vistaIA() {
  const cab = h('div', { class: 'cabecera' },
    h('div', { class: 'crece' }, h('h1', {}, 'Asistente IA'),
      h('p', { class: 'sub' }, 'Claude Sonnet · conoce tus módulos, apuntes, tareas y notas. Puede apuntarte tareas y exámenes.')),
    IA.historial.length ? h('button', { class: 'btn', onclick: () => { IA.limpiar(); render(); } }, 'Nueva conversación') : null);
  if (!(await IA.tieneClave())) {
    return [cab, h('div', { class: 'vacio' }, 'Falta tu clave de API de Anthropic. ', h('button', { class: 'btn mini', onclick: () => ir('ajustes') }, 'Ir a Ajustes'))];
  }
  const burbujas = [];
  for (const msg of IA.historial) {
    if (msg.role === 'user' && typeof msg.content === 'string') burbujas.push(h('div', { class: 'burbuja yo' }, msg.content));
    if (msg.role !== 'assistant') continue;
    for (const b of msg.content) {
      if (b.type === 'text' && b.text.trim()) burbujas.push(h('div', { class: 'burbuja ia' }, md(b.text)));
      if (b.type === 'tool_use' && b.name === 'crear_elemento') {
        burbujas.push(h('div', { class: 'apuntado' }, `📌 Apuntado: ${TIPOS[b.input.tipo] || ''} "${b.input.titulo}" · ${mod(b.input.modulo)?.corto || ''} · ${b.input.fecha ? fmtFecha(b.input.fecha) : 'sin fecha'}`));
      }
    }
  }
  if (iaOcupado) burbujas.push(h('div', { class: 'burbuja ia pensando' }, 'Pensando…'));
  if (iaError) burbujas.push(h('div', { class: 'alerta', role: 'alert' }, '⚠ ' + iaError));

  const selMod = h('select', { 'aria-label': 'Módulo para el repaso' }, D.modulos.map((m) => h('option', { value: m.id }, m.corto)));
  const caja = h('textarea', { rows: 2, placeholder: 'Escribe tu pregunta… (Enter envía, Mayús+Enter salto de línea)', 'aria-label': 'Mensaje',
    oninput: (e) => { iaBorrador = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); preguntarIA(caja.value); } } });
  caja.value = iaBorrador;
  setTimeout(() => caja.focus(), 0);
  return [cab,
    burbujas.length ? h('div', { class: 'chat' }, burbujas) : h('div', { class: 'vacio' },
      'Pregúntale dudas del temario (REBT, ICT, automatismos, CT…), pídele preguntas de repaso de tus apuntes o dile "apúntame el examen de redes el día 20".'),
    h('div', { class: 'rapidas' },
      h('button', { class: 'btn mini', onclick: () => preguntarIA('¿Qué tengo pendiente esta semana y la próxima? Ordénalo por prioridad.') }, '¿Qué tengo pendiente?'),
      h('span', {}, selMod, h('button', { class: 'btn mini', onclick: () => preguntarIA(`Hazme 5 preguntas de repaso del módulo ${mod(selMod.value).codigo} ${mod(selMod.value).nombre}, basadas en mis apuntes de ese módulo si los hay. Pon las soluciones al final.`) }, 'Preguntas de repaso'))),
    h('div', { class: 'entrada' }, caja, h('button', { class: 'btn prim', disabled: iaOcupado, onclick: () => preguntarIA(caja.value) }, 'Enviar')),
  ];
}

const campoTexto = (etq, attrs) => h('label', { class: 'campo' }, etq, h('input', attrs));
let ajustesMsg = {}; // mensajes de estado por sección

async function seccionOneDrive() {
  if (PLATAFORMA === 'pc') {
    const raiz = await window.api.raiz(), enOneDrive = /onedrive/i.test(raiz);
    return [
      h('h2', {}, 'Carpeta de datos y OneDrive'),
      h('p', {}, h('code', {}, raiz), ' ', h('button', { class: 'btn mini', onclick: () => window.api.carpeta('.') }, 'Abrir')),
      h('p', { class: enOneDrive ? 'ok' : 'alerta' }, enOneDrive
        ? '✅ La carpeta está dentro de OneDrive: se sincroniza con tu otro PC y con el móvil. Si cambias algo en otro dispositivo, aquí se actualiza solo.'
        : '⚠ Esta carpeta no parece estar en OneDrive. Activa en OneDrive (Configuración → Sincronizar y hacer copia de seguridad) la copia de seguridad del Escritorio.'),
      h('p', { class: 'sub' }, 'datos.json guarda todo (datos.json.bak es la copia anterior). Si dos dispositivos editan a la vez, la app fusiona los cambios y guarda las copias de conflicto de OneDrive en _conflictos_fusionados.'),
    ];
  }
  const od = window.api.onedrive;
  if (await od.conectado()) {
    return [h('h2', {}, 'OneDrive'),
      h('p', { class: 'ok' }, `✅ Conectado como ${await od.cuenta()}. Carpeta: ${await window.api.raiz()}`),
      h('button', { class: 'btn', onclick: async () => { await recargar(); } }, 'Sincronizar ahora'), ' ',
      h('button', { class: 'btn peligro', onclick: async () => { if (confirm('¿Desconectar OneDrive en este móvil?')) { await od.desconectar(); render(); } } }, 'Desconectar')];
  }
  const cid = h('input', { value: (await od.clientId()) || '', placeholder: 'xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx' });
  const msg = ajustesMsg.onedrive;
  return [h('h2', {}, 'Conectar OneDrive'),
    h('p', { class: 'sub' }, 'Pega el "Id. de aplicación (cliente)" que creaste en el portal de Microsoft y pulsa Conectar.'),
    h('label', { class: 'campo' }, 'Id. de aplicación (cliente)', cid),
    h('button', { class: 'btn prim', onclick: async () => {
      try {
        const r = await od.iniciar(cid.value.trim());
        ajustesMsg.onedrive = r; render();
        await r.esperar;
        ajustesMsg.onedrive = null; await recargar();
      } catch (e) { ajustesMsg.onedrive = { error: e.message }; render(); }
    } }, 'Conectar'),
    msg?.codigo ? h('div', { class: 'codigo' },
      h('p', {}, '1. Pulsa este botón para abrir la página de Microsoft:'),
      h('button', { class: 'btn', onclick: () => window.api.abrirWeb(msg.url) }, msg.url),
      h('p', {}, '2. Escribe este código y entra con tu cuenta de Microsoft (la de OneDrive):'),
      h('div', { class: 'nota-final' }, msg.codigo),
      h('p', { class: 'meta' }, '3. Vuelve aquí: se conectará solo en unos segundos.')) : null,
    msg?.error ? h('p', { class: 'alerta' }, '⚠ ' + msg.error) : null];
}

async function seccionAula() {
  const msg = ajustesMsg.aula;
  if (!(await Moodle.conectado())) {
    const url = h('input', { value: D.moodle?.base || '', placeholder: 'https://… (la dirección que usas en la app Moodle)', type: 'url' });
    const usu = h('input', { value: D.moodle?.usuario || '', autocomplete: 'username' });
    const pas = h('input', { type: 'password', autocomplete: 'current-password' });
    return [h('h2', {}, 'Aula Virtual'),
      h('p', { class: 'sub' }, 'Con los mismos datos que usas en la app Moodle. La contraseña no se guarda: solo se usa para obtener un permiso de acceso que queda cifrado en este dispositivo.'),
      h('label', { class: 'campo' }, 'Dirección del Aula Virtual', url),
      h('label', { class: 'campo' }, 'Usuario', usu),
      h('label', { class: 'campo' }, 'Contraseña', pas),
      h('button', { class: 'btn prim', disabled: msg === 'conectando', onclick: async () => {
        ajustesMsg.aula = 'conectando'; render();
        try { await Moodle.conectar(url.value, usu.value, pas.value); ajustesMsg.aula = null; }
        catch (e) { ajustesMsg.aula = { error: e.message }; }
        render();
      } }, msg === 'conectando' ? 'Conectando y sincronizando…' : 'Conectar'),
      msg?.error ? h('p', { class: 'alerta' }, '⚠ ' + msg.error) : null];
  }
  const m = D.moodle, inf = m.informe;
  return [h('h2', {}, 'Aula Virtual'),
    h('p', { class: 'ok' }, `✅ Conectado como ${m.nombre || m.usuario} en ${m.sitio || m.base}`),
    h('p', { class: 'meta' }, m.ultima ? 'Última sincronización: ' + new Date(m.ultima).toLocaleString('es-ES') + ' (se repite sola cada 6 h al abrir la app)' : ''),
    inf ? h('p', { class: 'meta' }, `Última vez: ${inf.tareas} entregas, ${inf.examenes} cuestionarios, ${inf.archivos} archivos nuevos.`) : null,
    inf?.errores?.length ? h('details', {}, h('summary', { class: 'alerta' }, `${inf.errores.length} aviso(s)`), h('ul', {}, inf.errores.map((e) => h('li', {}, e)))) : null,
    h('label', { class: 'interruptor' },
      h('input', { type: 'checkbox', checked: m.materiales !== false, onchange: async (e) => { m.materiales = e.target.checked; await guardar(); } }),
      h('div', {}, h('strong', {}, 'Descargar materiales'), h('div', { class: 'meta' }, 'Guarda los archivos de cada curso en la carpeta del módulo, en "Materiales Aula".'))),
    h('p'),
    h('button', { class: 'btn prim', disabled: msg === 'sincronizando', onclick: async () => {
      ajustesMsg.aula = 'sincronizando'; render();
      try { await Moodle.sincronizar({ materiales: m.materiales !== false }); ajustesMsg.aula = null; }
      catch (e) { ajustesMsg.aula = { error: e.message }; }
      render();
    } }, msg === 'sincronizando' ? 'Sincronizando…' : 'Sincronizar ahora'), ' ',
    h('button', { class: 'btn peligro', onclick: async () => { if (confirm('¿Desconectar el Aula Virtual en este dispositivo?')) await Moodle.desconectar(); } }, 'Desconectar'),
    msg?.error ? h('p', { class: 'alerta' }, '⚠ ' + msg.error) : null,
    m.cursos?.length ? [
      h('h3', {}, '¿A qué módulo corresponde cada curso?'),
      h('table', {}, h('tbody', {}, m.cursos.map((c) => h('tr', {},
        h('td', {}, c.nombre),
        h('td', {}, h('select', { 'aria-label': 'Módulo de ' + c.nombre, onchange: async (e) => { m.mapa[c.id] = e.target.value; await guardar(); } },
          h('option', { value: '', selected: !m.mapa[c.id] }, 'No importar'),
          D.modulos.map((x) => h('option', { value: x.id, selected: m.mapa[c.id] === x.id }, `${x.codigo} · ${x.corto}`)))))))),
      h('p', { class: 'meta' }, 'Al cambiar un curso de módulo, pulsa "Sincronizar ahora".')] : null];
}

async function seccionIA() {
  const tiene = await IA.tieneClave();
  const clave = h('input', { type: 'password', placeholder: tiene ? '•••••••• (guardada)' : 'sk-ant-…', autocomplete: 'off' });
  return [h('h2', {}, 'Asistente IA (Claude Sonnet)'),
    h('p', { class: 'sub' }, 'La clave de API se guarda cifrada solo en este dispositivo (no va a OneDrive). En el móvil tendrás que ponerla también.'),
    h('label', { class: 'campo' }, 'Clave de API de Anthropic', clave),
    h('button', { class: 'btn prim', onclick: async () => { await IA.guardarClave(clave.value); ajustesMsg.ia = clave.value.trim() ? 'Clave guardada.' : 'Clave borrada.'; render(); } }, 'Guardar clave'),
    ajustesMsg.ia ? h('span', { class: 'ok' }, ' ' + ajustesMsg.ia) : null,
    tiene ? [' ', h('button', { class: 'btn peligro', onclick: async () => { await IA.guardarClave(''); ajustesMsg.ia = 'Clave borrada.'; render(); } }, 'Borrar clave')] : null];
}

async function vistaAjustes() {
  const avisos = PLATAFORMA === 'pc' ? [
    h('h2', {}, 'Avisos'),
    h('label', { class: 'interruptor' },
      h('input', { type: 'checkbox', checked: await window.api.autoarranque(), onchange: async (e) => { e.target.checked = await window.api.setAutoarranque(e.target.checked); } }),
      h('div', {}, h('strong', {}, 'Arrancar con Windows'),
        h('div', { class: 'meta' }, 'Se inicia minimizada en la bandeja y avisa 1 semana antes de cada entrega, tarea o examen.'))),
    h('p', { class: 'sub' }, 'Al cerrar la ventana la app sigue en la bandeja del sistema (junto al reloj). Para cerrarla del todo: clic derecho en el icono → Salir.'),
  ] : [h('h2', {}, 'Avisos'), h('p', { class: 'sub' }, 'El móvil te avisará 1 semana antes de cada entrega, tarea o examen (acepta el permiso de notificaciones).')];
  return [h('h1', {}, 'Ajustes'), await seccionOneDrive(), await seccionAula(), await seccionIA(), avisos];
}

// ---------- navegación ----------
function ir(vista, modulo) { estado.vista = vista; if (modulo) { estado.modulo = modulo; estado.pestana = 'tareas'; } render(); document.getElementById('vista').focus(); }

function renderNav() {
  const b = (txt, activo, fn, color) => h('button', { class: activo ? 'activo' : '', onclick: fn, 'aria-current': activo ? 'page' : null },
    color ? h('span', { class: 'punto', style: { background: color } }) : null, txt);
  document.getElementById('nav').replaceChildren(
    b('🏠  Inicio', estado.vista === 'inicio', () => ir('inicio')),
    b('📅  Calendario', estado.vista === 'calendario', () => ir('calendario')),
    b('🤖  Asistente IA', estado.vista === 'ia', () => { estado.alFinal = true; ir('ia'); }),
    h('div', { class: 'sep' }, 'Módulos'),
    ...D.modulos.map((m) => b(m.corto, estado.vista === 'modulo' && estado.modulo === m.id, () => ir('modulo', m.id), m.color)),
    h('div', { class: 'sep' }, ''),
    b('⚙  Ajustes', estado.vista === 'ajustes', () => ir('ajustes')));
}

let pintando = 0;
async function render() {
  const turno = ++pintando;
  renderNav();
  const v = { inicio: vistaInicio, calendario: vistaCalendario, modulo: vistaModulo, ia: vistaIA, ajustes: vistaAjustes }[estado.vista];
  const contenido = await v();
  if (turno !== pintando) return;
  const vista = document.getElementById('vista'), scroll = vista.scrollTop;
  const foco = document.activeElement?.dataset?.f;
  vista.replaceChildren(...[contenido].flat(Infinity).filter(Boolean));
  vista.scrollTop = estado.alFinal ? vista.scrollHeight : scroll;
  estado.alFinal = false;
  if (foco) vista.querySelector(`[data-f="${CSS.escape(foco)}"]`)?.focus();
}

let PLATAFORMA = 'pc';
window.api.alCambiar(recargar);
(async () => {
  PLATAFORMA = await window.api.plataforma();
  document.body.dataset.plataforma = PLATAFORMA;
  adoptar(await window.api.cargar());
  if (PLATAFORMA === 'android' && !(await window.api.onedrive.conectado())) estado.vista = 'ajustes';
  render();
  Moodle.autoSincronizar().catch(() => {}); // en silencio; los errores se ven en Ajustes
})();
