/* global D, guardar, render */
// Conexión con el Aula Virtual (Moodle) usando el mismo servicio que la app oficial de Moodle.
// La contraseña solo se usa para pedir el token; el token se guarda cifrado en este dispositivo.
const Moodle = (() => {
  const TOKEN = 'moodle_token';
  const limpiarBase = (u) => u.trim().replace(/\/+$/, '').replace(/\/login(\/index\.php)?$/, '');
  const fechaLocal = (seg) => { const d = new Date(seg * 1000); return { fecha: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, hora: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }; };
  const sinHtml = (s) => (s || '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim().slice(0, 1500);
  const nombreSeguro = (s) => (s || 'sin nombre').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 80) || 'sin nombre';

  // Aplana {courseids:[1,2]} → courseids[0]=1, courseids[1]=2 como espera Moodle
  function aplanar(obj, pre = '', out = {}) {
    for (const [k, v] of Object.entries(obj || {})) {
      const clave = pre ? `${pre}[${k}]` : k;
      if (v !== null && typeof v === 'object') aplanar(v, clave, out); else out[clave] = String(v);
    }
    return out;
  }

  async function ws(fn, params = {}) {
    const token = await window.api.secreto(TOKEN);
    if (!token || !D.moodle?.base) throw new Error('No conectado al Aula Virtual');
    const r = await window.api.http({ url: `${D.moodle.base}/webservice/rest/server.php`, method: 'POST',
      form: { wstoken: token, wsfunction: fn, moodlewsrestformat: 'json', ...aplanar(params) } });
    let j;
    try { j = JSON.parse(r.texto); } catch { throw new Error(`Respuesta no válida del Aula Virtual (HTTP ${r.status})`); }
    if (j && j.exception) {
      if (j.errorcode === 'invalidtoken') { await window.api.setSecreto(TOKEN, null); throw new Error('La sesión del Aula Virtual ha caducado: vuelve a conectar.'); }
      throw new Error(j.message || j.errorcode);
    }
    return j;
  }

  async function conectar(base, usuario, clave) {
    base = limpiarBase(base);
    const r = await window.api.http({ url: `${base}/login/token.php`, method: 'POST',
      form: { username: usuario, password: clave, service: 'moodle_mobile_app' } });
    let j;
    try { j = JSON.parse(r.texto); } catch { throw new Error('Esa dirección no parece un Aula Virtual Moodle.'); }
    if (!j.token) throw new Error(j.error || 'Usuario o contraseña incorrectos.');
    await window.api.setSecreto(TOKEN, j.token);
    D.moodle = { ...D.moodle, base, usuario };
    const info = await ws('core_webservice_get_site_info');
    Object.assign(D.moodle, { userid: info.userid, sitio: info.sitename, nombre: info.fullname });
    await guardar();
    return sincronizar();
  }

  async function desconectar() { await window.api.setSecreto(TOKEN, null); render(); }
  const conectado = async () => !!(await window.api.secreto(TOKEN)) && !!D.moodle?.base;

  // Intenta adivinar el módulo de cada curso por el código (0517…) o por palabras del nombre
  function adivinar(nombre) {
    const n = nombre.toLowerCase();
    for (const m of D.modulos) if (/^\d{4}$/.test(m.codigo) && n.includes(m.codigo)) return m.id;
    const pistas = { '0517': ['telecomunic', 'ict'], '0521': ['domótic', 'domotic', 'automátic'], '0522': ['redes', 'transformac'],
      '0602': ['gestión del montaje', 'gestion del montaje', 'mantenimiento de instalaciones'], '0526': ['proyecto'],
      '1710': ['empleabilidad'], '1708': ['sostenibilidad'] };
    for (const [id, ps] of Object.entries(pistas)) if (ps.some((p) => n.includes(p)) && D.modulos.some((m) => m.id === id)) return id;
    return '';
  }

  function upsertItem(id, datos) {
    if (D.borrados?.[id]) return; // si lo borraste en la app, no se vuelve a crear
    const it = D.items.find((x) => x.id === id);
    if (!it) { D.items.push({ id, hecho: false, adjuntos: [], origen: 'aula', ...datos }); return; }
    if (it.fecha !== datos.fecha) D.avisados = (D.avisados || []).filter((x) => x !== id);
    Object.assign(it, { titulo: datos.titulo, fecha: datos.fecha, hora: datos.hora, modulo: datos.modulo });
    if (!it.descripcion) it.descripcion = datos.descripcion;
  }

  async function sincronizar({ materiales = true } = {}) {
    const m = D.moodle, informe = { tareas: 0, examenes: 0, archivos: 0, errores: [] };
    m.cursos = (await ws('core_enrol_get_users_courses', { userid: m.userid })).map((c) => ({ id: c.id, nombre: c.fullname }));
    m.mapa = m.mapa || {};
    for (const c of m.cursos) if (!(c.id in m.mapa)) m.mapa[c.id] = adivinar(c.nombre);
    const cursos = m.cursos.filter((c) => m.mapa[c.id]);
    const ids = cursos.map((c) => c.id);
    const moduloDe = (cid) => m.mapa[cid];

    if (ids.length) {
      try {
        const a = await ws('mod_assign_get_assignments', { courseids: ids });
        for (const c of a.courses || []) for (const t of c.assignments || []) {
          if (!t.duedate) continue;
          upsertItem(`mdl-a-${t.id}`, { tipo: 'entrega', modulo: moduloDe(c.id), titulo: t.name, ...fechaLocal(t.duedate), descripcion: sinHtml(t.intro) });
          informe.tareas++;
        }
      } catch (e) { informe.errores.push('Tareas: ' + e.message); }
      try {
        const q = await ws('mod_quiz_get_quizzes_by_courses', { courseids: ids });
        for (const z of q.quizzes || []) {
          if (!z.timeclose) continue;
          upsertItem(`mdl-q-${z.id}`, { tipo: 'examen', modulo: moduloDe(z.course), titulo: 'Cuestionario: ' + z.name, ...fechaLocal(z.timeclose), descripcion: sinHtml(z.intro) });
          informe.examenes++;
        }
      } catch (e) { informe.errores.push('Cuestionarios: ' + e.message); }
    }

    m.notas = {};
    for (const c of cursos) {
      try {
        const g = await ws('gradereport_user_get_grade_items', { courseid: c.id, userid: m.userid });
        const filas = (g.usergrades?.[0]?.gradeitems || []).map((x) => ({
          nombre: x.itemtype === 'course' ? 'Total del curso' : (x.itemname || 'Sin nombre'),
          nota: sinHtml(x.gradeformatted) || '—', rango: sinHtml(x.rangeformatted), porcentaje: sinHtml(x.percentageformatted),
          total: x.itemtype === 'course',
        }));
        (m.notas[moduloDe(c.id)] ||= []).push({ curso: c.nombre, filas });
      } catch (e) { informe.errores.push(`Notas de ${c.nombre}: ${e.message}`); }
    }

    if (materiales) {
      const token = await window.api.secreto('moodle_token');
      m.descargados = m.descargados || {};
      for (const c of cursos) {
        let secciones;
        try { secciones = await ws('core_course_get_contents', { courseid: c.id }); } catch (e) { informe.errores.push(`Materiales de ${c.nombre}: ${e.message}`); continue; }
        const mod = D.modulos.find((x) => x.id === moduloDe(c.id));
        for (const s of secciones) for (const md of s.modules || []) for (const f of md.contents || []) {
          if (f.type !== 'file' || !f.fileurl) continue;
          const rel = `${mod.carpeta}/Materiales Aula/${nombreSeguro(s.name)}/${nombreSeguro(f.filename)}`;
          if (m.descargados[rel] === f.timemodified) continue;
          try {
            await window.api.descargar(f.fileurl + (f.fileurl.includes('?') ? '&' : '?') + 'token=' + encodeURIComponent(token), rel);
            m.descargados[rel] = f.timemodified; informe.archivos++;
          } catch (e) { informe.errores.push(`${f.filename}: ${e.message}`); }
        }
      }
    }

    m.ultima = Date.now();
    m.informe = informe;
    await guardar();
    return informe;
  }

  async function autoSincronizar() {
    if (await conectado() && Date.now() - (D.moodle.ultima || 0) > 6 * 3600 * 1000) await sincronizar();
  }

  return { conectar, desconectar, conectado, sincronizar, autoSincronizar };
})();
