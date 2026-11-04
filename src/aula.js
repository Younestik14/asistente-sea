/* global D, guardar */
// Aula Virtual por la web: la app abre el Aula en una ventana con su propia sesión, tú entras como
// siempre, y lo leído (cursos, tareas, notas, materiales) se convierte aquí en datos de la app.
const Aula = (() => {
  const fechaLocal = (seg) => { const d = new Date(seg * 1000); return { fecha: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, hora: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }; };
  const sinHtml = (s) => (s || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
  const nombreSeguro = (s) => (s || 'General').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 80) || 'General';

  // Adivina el módulo de cada curso por el código (0517…) o por palabras del nombre
  function adivinar(nombre) {
    const n = nombre.toLowerCase();
    for (const m of D.modulos) if (/^\d{4}$/.test(m.codigo) && n.includes(m.codigo)) return m.id;
    const pistas = { '0517': ['telecomunic', 'ict'], '0521': ['domótic', 'domotic', 'automátic'], '0522': ['redes', 'transformac'],
      '0602': ['gestión del montaje', 'gestion del montaje', 'mantenimiento de instalaciones eléc'], '0526': ['proyecto'],
      '1710': ['empleabilidad'], '1708': ['sostenibilidad'], OPT: ['operación y mantenimiento avanzado', 'optativ'] };
    for (const [id, ps] of Object.entries(pistas)) if (ps.some((p) => n.includes(p)) && D.modulos.some((m) => m.id === id)) return id;
    return '';
  }

  function upsertItem(id, datos) {
    if (D.borrados?.[id]) return false; // si lo borraste en la app, no se vuelve a crear
    const it = D.items.find((x) => x.id === id);
    if (!it) { D.items.push({ id, hecho: false, adjuntos: [], origen: 'aula', ...datos }); return true; }
    if (it.fecha !== datos.fecha) D.avisados = (D.avisados || []).filter((x) => x !== id);
    Object.assign(it, { titulo: datos.titulo, fecha: datos.fecha, hora: datos.hora, modulo: datos.modulo, tipo: datos.tipo });
    if (!it.descripcion) it.descripcion = datos.descripcion;
    return true;
  }

  async function actualizar(base) {
    let url;
    try { url = new URL(base.trim()); } catch { throw new Error('La dirección del Aula Virtual no es válida.'); }
    if (url.protocol !== 'https:') throw new Error('La dirección del Aula Virtual debe empezar por https://');
    const leido = await window.api.aulaLeer(url.origin);
    const m = (D.moodle = { ...D.moodle, base: url.origin });
    const informe = { tareas: 0, examenes: 0, archivos: 0, errores: [...(leido.errores || [])] };
    m.cursos = leido.cursos;
    m.mapa = m.mapa || {};
    for (const c of m.cursos) if (!(c.id in m.mapa)) m.mapa[c.id] = adivinar(c.nombre);
    const moduloDe = (cid) => m.mapa[cid] || '';

    for (const e of leido.eventos) {
      const modulo = moduloDe(e.curso);
      if (!modulo || !e.cuando) continue;
      const tipo = e.modulo === 'quiz' ? 'examen' : e.modulo === 'assign' ? 'entrega' : 'tarea';
      const id = e.modulo === 'assign' ? `mdl-a-${e.instancia}` : e.modulo === 'quiz' ? `mdl-q-${e.instancia}` : `mdl-e-${e.id}`;
      if (upsertItem(id, { tipo, modulo, titulo: (tipo === 'examen' ? 'Cuestionario: ' : '') + e.nombre, ...fechaLocal(e.cuando), descripcion: sinHtml(e.descripcion) })) {
        tipo === 'examen' ? informe.examenes++ : informe.tareas++;
      }
    }

    m.notas = {};
    for (const c of m.cursos) {
      const filas = leido.notas[c.id];
      if (moduloDe(c.id) && filas?.length) (m.notas[moduloDe(c.id)] ||= []).push({ curso: c.nombre, filas });
    }

    if (m.materiales !== false) {
      m.descargados = m.descargados || {};
      for (const c of m.cursos) {
        const mod = D.modulos.find((x) => x.id === moduloDe(c.id));
        if (!mod) continue;
        for (const r of leido.recursos[c.id] || []) {
          // shortcut: un archivo ya descargado no se vuelve a bajar aunque el profesor lo cambie; bórralo de la carpeta y del registro si lo necesitas nuevo
          if (m.descargados[r.vista]) continue;
          if (!r.url) { informe.errores.push(`${r.nombre}: no es un archivo descargable (ábrelo en el Aula)`); continue; }
          try {
            m.descargados[r.vista] = await window.api.aulaDescargar(r.url, `${mod.carpeta}/Materiales Aula/${nombreSeguro(r.seccion)}`);
            informe.archivos++;
          } catch (e) { informe.errores.push(`${r.nombre}: ${e.message}`); }
        }
      }
    }

    m.ultima = Date.now();
    m.informe = informe;
    await guardar();
    return informe;
  }

  return { actualizar, adivinar };
})();
