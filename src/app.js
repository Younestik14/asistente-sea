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

// ---------- iconos (trazos simples, heredan el color del texto) ----------
const ICONOS = {
  inicio: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  calendario: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  modulos: '<rect x="3" y="4" width="18" height="4" rx="1"/><rect x="3" y="10" width="18" height="4" rx="1"/><rect x="3" y="16" width="18" height="4" rx="1"/>',
  ia: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  mas: '<path d="M12 5v14M5 12h14"/>',
  clip: '<path d="M21 11.5l-8.5 8.5a5 5 0 0 1-7-7l9-9a3.3 3.3 0 0 1 4.7 4.7l-9 9a1.7 1.7 0 0 1-2.4-2.4l8.3-8.3"/>',
  lapiz: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M14 6l4 4"/>',
  papelera: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
  carpeta: '<path d="M3 6a1 1 0 0 1 1-1h5l2 2h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/>',
  izq: '<path d="M15 5l-7 7 7 7"/>', der: '<path d="M9 5l7 7-7 7"/>',
  rayo: '<path d="M13 2L5 13h6l-1 9 8-11h-6z"/>',
};
function ico(n, cls = 'ico') {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', cls); s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONOS[n]; // contenido fijo, no viene del usuario
  return s;
}
const btnIco = (n, etq, fn, extra = '') => h('button', { class: 'btn-ico ' + extra, title: etq, 'aria-label': etq, onclick: fn }, ico(n));

// ---------- añadir rápido ----------
// Una línea: título + tipo + módulo + fecha; Enter añade y deja el cursor listo para el siguiente
function barraRapida(def = {}) {
  const tipo = h('select', { 'aria-label': 'Tipo' }, Object.entries(TIPOS).map(([k, t]) => h('option', { value: k, selected: k === (def.tipo || estado.ultimoTipo || 'tarea') }, t)));
  const moduloSel = def.modulo || estado.ultimoModulo || D.modulos[0].id;
  const modulo = h('select', { 'aria-label': 'Módulo' }, D.modulos.map((m) => h('option', { value: m.id, selected: m.id === moduloSel }, `${m.codigo} · ${m.corto}`)));
  const titulo = h('input', { placeholder: 'Añade una tarea, entrega o examen…', 'aria-label': 'Título', 'data-f': 'rapida', required: true });
  const fecha = h('input', { type: 'date', 'aria-label': 'Fecha', value: estado.fechaRapida || def.fecha || '' });
  const pintaModulo = () => { form.style.setProperty('--c', mod(modulo.value)?.color); };
  modulo.addEventListener('change', pintaModulo);
  const form = h('form', { class: 'rapida', onsubmit: async (e) => {
    e.preventDefault();
    if (!titulo.value.trim()) return titulo.focus();
    D.items.push({ id: id(), hecho: false, adjuntos: [], tipo: tipo.value, modulo: modulo.value, titulo: titulo.value.trim(), fecha: fecha.value, hora: '', descripcion: '' });
    Object.assign(estado, { ultimoModulo: modulo.value, ultimoTipo: tipo.value, fechaRapida: '' });
    await guardar();
    document.querySelector('[data-f="rapida"]')?.focus(); // listo para el siguiente
  } }, ico('mas', 'ico mas'), titulo, tipo, modulo, fecha, h('button', { class: 'btn prim', type: 'submit' }, 'Añadir'));
  pintaModulo();
  return form;
}
// Pulsar un día del calendario prepara la barra con esa fecha
function prepararDia(iso) {
  estado.fechaRapida = iso; render();
  setTimeout(() => document.querySelector('[data-f="rapida"]')?.focus(), 0);
}

// ---------- filas ----------
function filaItem(it, conModulo) {
  const m = mod(it.modulo), d = it.fecha ? diasHasta(it.fecha) : null;
  const claseFecha = it.hecho || d === null ? '' : d < 0 ? 'tarde' : d <= 7 ? 'pronto' : '';
  const cuando = d === null ? 'Sin fecha' : d === 0 ? 'Hoy' : d === 1 ? 'Mañana' : d < 0 ? `Hace ${-d} d` : d <= 7 ? `En ${d} d` : fmtFecha(it.fecha);
  return h('div', { class: 'fila' + (it.hecho ? ' hecho' : ''), style: { '--c': m?.color } },
    it.tipo !== 'examen'
      ? h('input', { type: 'checkbox', checked: it.hecho, 'aria-label': 'Marcar como hecho', onchange: async (e) => { it.hecho = e.target.checked; await guardar(); } })
      : h('span', { class: 'marca-examen', title: 'Examen' }, '!'),
    h('div', { class: 'crece' },
      h('button', { class: 'titulo', onclick: () => editarItem(it), title: 'Editar' }, it.titulo),
      h('div', { class: 'meta' },
        h('span', { class: 'fecha ' + claseFecha }, cuando + (it.hora ? ' · ' + it.hora : '')),
        conModulo && m ? h('span', { class: 'mod' }, m.corto) : null,
        h('span', { class: 'etiqueta ' + it.tipo }, TIPOS[it.tipo]),
        it.origen === 'aula' ? h('span', { class: 'etiqueta', title: 'Importado del Aula Virtual' }, 'Aula') : null),
      it.descripcion ? h('div', { class: 'desc' }, it.descripcion) : null,
      vistaAdjuntos(it)),
    h('div', { class: 'acciones-fila' },
      btnIco('clip', 'Adjuntar archivo', () => adjuntarA(it, it.modulo, 'Entregas')),
      btnIco('lapiz', 'Editar', () => editarItem(it)),
      btnIco('papelera', 'Borrar', async () => {
        if (!confirm(`¿Borrar "${it.titulo}"? (los archivos adjuntos se quedan en la carpeta)`)) return;
        D.items = D.items.filter((x) => x !== it); await guardar();
      }, 'peligro')));
}

const ordenar = (lista) => [...lista].sort((a, b) => (a.hecho - b.hecho) || (a.fecha || '9999').localeCompare(b.fecha || '9999'));
const listaOVacio = (lista, conModulo, txt) => lista.length ? h('div', { class: 'lista' }, ordenar(lista).map((i) => filaItem(i, conModulo))) : h('div', { class: 'vacio' }, txt);

// ---------- vistas ----------
const isoDe = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const lunesDe = (d) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

function chip(it) {
  const m = mod(it.modulo);
  return h('button', { class: 'chip' + (it.hecho ? ' hecho' : '') + (it.tipo === 'examen' ? ' examen' : ''), style: { '--c': m?.color },
    title: `${TIPOS[it.tipo]} · ${m?.corto}: ${it.titulo}`, onclick: (e) => { e.stopPropagation(); editarItem(it); } },
    h('span', { class: 'chip-mod' }, m?.corto || ''), h('span', { class: 'chip-tit' }, it.titulo));
}

function tarjetasModulos() {
  return h('div', { class: 'tarjetas' }, D.modulos.map((m) => {
    const nota = Calc.notaModulo(m);
    const pend = D.items.filter((i) => i.modulo === m.id && !i.hecho && i.tipo !== 'examen').length;
    const examen = D.items.filter((i) => i.modulo === m.id && i.tipo === 'examen' && i.fecha >= hoyISO()).sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    return h('button', { class: 'tarjeta', style: { '--c': m.color }, onclick: () => ir('modulo', m.id) },
      h('div', { class: 'tarjeta-cab' }, h('span', { class: 'codigo' }, m.codigo), h('span', { class: 'nota' }, fmtNota(nota))),
      h('div', { class: 'tarjeta-nombre' }, m.corto),
      h('div', { class: 'barra', role: 'img', 'aria-label': nota === null ? 'Sin nota' : `Nota ${fmtNota(nota)} de 10` },
        h('span', { style: { width: nota === null ? '0' : Math.min(100, nota * 10) + '%' } })),
      h('div', { class: 'tarjeta-pie' },
        h('span', {}, pend ? `${pend} pendiente${pend > 1 ? 's' : ''}` : 'Al día'),
        examen ? h('span', { class: 'examen-prox' }, `Examen ${diasHasta(examen.fecha) === 0 ? 'hoy' : 'en ' + diasHasta(examen.fecha) + ' d'}`) : null));
  }));
}

function vistaInicio() {
  const hoy = hoyISO();
  const lunes = lunesDe(new Date()); lunes.setDate(lunes.getDate() + 7 * (estado.semana || 0));
  const dias = [...Array(7)].map((_, i) => { const d = new Date(lunes); d.setDate(lunes.getDate() + i); return d; });
  const domingo = dias[6];
  const pend = D.items.filter((i) => !i.hecho && i.fecha);
  const urgente = pend.filter((i) => (i.tipo !== 'examen' && i.fecha < hoy) || (i.fecha >= hoy && diasHasta(i.fecha) <= 7));
  const sinFecha = D.items.filter((i) => !i.hecho && !i.fecha);
  const rango = `${lunes.getDate()} ${lunes.toLocaleDateString('es-ES', { month: 'short' })} – ${domingo.getDate()} ${domingo.toLocaleDateString('es-ES', { month: 'short' })}`;
  return [
    h('div', { class: 'cabecera' },
      h('div', { class: 'crece' },
        h('h1', {}, estado.semana ? (estado.semana > 0 ? 'Próximas semanas' : 'Semanas anteriores') : 'Esta semana'),
        h('p', { class: 'sub' }, rango)),
      h('div', { class: 'grupo' },
        btnIco('izq', 'Semana anterior', () => { estado.semana = (estado.semana || 0) - 1; render(); }),
        h('button', { class: 'btn', onclick: () => { estado.semana = 0; render(); } }, 'Hoy'),
        btnIco('der', 'Semana siguiente', () => { estado.semana = (estado.semana || 0) + 1; render(); }))),
    barraRapida(),
    h('div', { class: 'semana' }, dias.map((d) => {
      const iso = isoDe(d), items = D.items.filter((i) => i.fecha === iso);
      return h('div', { class: 'dia-sem' + (iso === hoy ? ' hoy' : '') + (iso < hoy ? ' pasado' : ''), onclick: () => prepararDia(iso), title: 'Añadir el ' + fmtFecha(iso) },
        h('div', { class: 'dia-cab' },
          h('span', { class: 'dia-nombre' }, d.toLocaleDateString('es-ES', { weekday: 'short' })),
          h('span', { class: 'dia-num' }, d.getDate())),
        items.length ? items.map(chip) : null);
    })),
    h('h2', {}, urgente.length ? `Lo urgente (${urgente.length})` : 'Lo urgente'),
    listaOVacio(urgente, true, 'Nada atrasado ni para los próximos 7 días.'),
    sinFecha.length ? [h('h2', {}, 'Sin fecha'), listaOVacio(sinFecha, true)] : null,
    h('h2', {}, 'Módulos'),
    tarjetasModulos(),
  ];
}

function vistaCalendario() {
  const base = estado.mes || hoyISO().slice(0, 7);
  const [y, mo] = base.split('-').map(Number);
  const primero = new Date(y, mo - 1, 1);
  const inicio = lunesDe(primero);
  const cambiar = (delta) => { const d = new Date(y, mo - 1 + delta, 1); estado.mes = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; render(); };
  const celdas = [];
  for (let i = 0; i < 42; i++) {
    const d = new Date(inicio); d.setDate(inicio.getDate() + i);
    const iso = isoDe(d);
    celdas.push(h('div', { class: 'dia' + (d.getMonth() !== mo - 1 ? ' fuera' : '') + (iso === hoyISO() ? ' hoy' : ''),
      title: 'Añadir el ' + fmtFecha(iso), onclick: () => prepararDia(iso) },
      h('span', { class: 'n' }, d.getDate()),
      D.items.filter((it) => it.fecha === iso).map(chip)));
  }
  return [
    h('div', { class: 'cabecera' },
      h('div', { class: 'crece' }, h('h1', {}, primero.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })),
        h('p', { class: 'sub' }, 'Pulsa un día para añadir algo en esa fecha.')),
      h('div', { class: 'grupo' },
        btnIco('izq', 'Mes anterior', () => cambiar(-1)),
        h('button', { class: 'btn', onclick: () => { estado.mes = null; render(); } }, 'Hoy'),
        btnIco('der', 'Mes siguiente', () => cambiar(1)))),
    barraRapida(),
    h('div', { class: 'cal' }, ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map((d) => h('div', { class: 'dsem' }, d)), celdas),
  ];
}

function vistaModulo() {
  const m = mod(estado.modulo);
  const pest = [['tareas', 'Tareas y entregas'], ['examenes', 'Exámenes'], ['apuntes', 'Apuntes'], ['notas', 'Notas (RA)']];
  let cuerpo;
  if (estado.pestana === 'tareas') cuerpo = [barraRapida({ modulo: m.id, tipo: 'entrega' }),
    listaOVacio(D.items.filter((i) => i.modulo === m.id && i.tipo !== 'examen'), false, 'Sin tareas ni entregas. Añade la primera con la barra de arriba.')];
  else if (estado.pestana === 'examenes') cuerpo = [barraRapida({ modulo: m.id, tipo: 'examen' }),
    listaOVacio(D.items.filter((i) => i.modulo === m.id && i.tipo === 'examen'), false, 'Sin exámenes apuntados.')];
  else if (estado.pestana === 'apuntes') cuerpo = vistaApuntes(m);
  else cuerpo = vistaNotas(m);
  const nota = Calc.notaModulo(m);

  return [
    h('div', { class: 'banda-modulo', style: { '--c': m.color } },
      h('div', { class: 'crece' },
        h('div', { class: 'codigo' }, m.codigo),
        h('h1', {}, m.corto),
        h('p', { class: 'sub' }, m.nombre)),
      h('div', { class: 'nota-banda' }, h('span', { class: 'nota-num' }, fmtNota(nota)), h('span', { class: 'meta' }, 'media')),
      h('div', { class: 'grupo' },
        btnIco('lapiz', 'Editar módulo', async () => {
          const v = await formulario('Editar módulo', [
            { k: 'corto', etq: 'Nombre corto', req: true }, { k: 'nombre', etq: 'Nombre completo', req: true },
            { k: 'color', etq: 'Color', tipo: 'color' }], m);
          if (v) { Object.assign(m, v); await guardar(); } // la carpeta no se renombra para no romper adjuntos
        }),
        btnIco('carpeta', 'Abrir carpeta del módulo', () => window.api.carpeta(m.carpeta)))),
    h('div', { class: 'pestanas', role: 'tablist', style: { '--c': m.color } }, pest.map(([k, t]) =>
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
    lista.length ? h('div', { class: 'lista' }, lista.map((ap) => h('div', { class: 'fila', style: { '--c': m.color } },
      h('div', { class: 'crece' },
        h('button', { class: 'titulo', onclick: () => editar(ap), title: 'Editar' }, ap.titulo), h('div', { class: 'meta' }, 'Actualizado ' + fmtFecha(ap.fecha)),
        ap.texto ? h('div', { class: 'desc recorte' }, ap.texto) : null, vistaAdjuntos(ap)),
      h('div', { class: 'acciones-fila' },
        btnIco('clip', 'Adjuntar archivo', () => adjuntarA(ap, m.id, 'Apuntes')),
        btnIco('lapiz', 'Editar', () => editar(ap)),
        btnIco('papelera', 'Borrar', async () => {
          if (!confirm(`¿Borrar el apunte "${ap.titulo}"? (los adjuntos se quedan en la carpeta)`)) return;
          D.apuntes = D.apuntes.filter((x) => x !== ap); await guardar();
        }, 'peligro')))))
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
      h('p', { class: 'sub' }, 'Claude Opus 5.5 · conoce tus módulos, apuntes, tareas y notas. Puede apuntarte tareas y exámenes.')),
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
    msg?.codigo ? h('div', { class: 'caja-codigo' },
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
  return [h('h2', {}, 'Asistente IA (Claude Opus 5.5)'),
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
function ir(vista, modulo) { estado.vista = vista; estado.fechaRapida = ''; if (modulo) { estado.modulo = modulo; estado.pestana = 'tareas'; } render(); document.getElementById('vista').focus(); }

// Menú de iconos que se despliega al pasar el ratón; los módulos van en un desplegable
function renderNav() {
  const b = (icono, txt, activo, fn) => h('button', { class: 'nav-btn' + (activo ? ' activo' : ''), onclick: fn, 'aria-current': activo ? 'page' : null, title: txt },
    ico(icono), h('span', { class: 'txt' }, txt));
  const abierto = estado.modsAbierto ?? true;
  const enModulo = estado.vista === 'modulo';
  document.getElementById('nav').replaceChildren(
    b('inicio', 'Inicio', estado.vista === 'inicio', () => ir('inicio')),
    b('calendario', 'Calendario', estado.vista === 'calendario', () => ir('calendario')),
    h('button', { class: 'nav-btn' + (enModulo && !abierto ? ' activo' : ''), 'aria-expanded': String(abierto), title: 'Módulos',
      onclick: () => { estado.modsAbierto = !abierto; renderNav(); } },
      ico('modulos'), h('span', { class: 'txt' }, 'Módulos'), h('span', { class: 'txt flecha' + (abierto ? ' abierta' : '') }, '▾')),
    abierto ? h('div', { class: 'submenu' }, D.modulos.map((m) => h('button', {
      class: 'sub-btn' + (enModulo && estado.modulo === m.id ? ' activo' : ''), style: { '--c': m.color }, title: `${m.codigo} · ${m.nombre}`,
      'aria-current': enModulo && estado.modulo === m.id ? 'page' : null, onclick: () => ir('modulo', m.id) },
      h('span', { class: 'punto' }), h('span', { class: 'txt' }, m.corto)))) : null,
    b('ia', 'Asistente IA', estado.vista === 'ia', () => { estado.alFinal = true; ir('ia'); }),
    h('div', { class: 'relleno' }),
    b('ajustes', 'Ajustes', estado.vista === 'ajustes', () => ir('ajustes')));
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
