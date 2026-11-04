// Lectura del Aula Virtual (Moodle) a través de su web, con una sesión de navegador propia de la app.
const { BrowserWindow, session } = require('electron');
const path = require('path');
const fs = require('fs');

const PARTICION = 'persist:aula';
let origenAula = null;

// Se ejecuta DENTRO de la página del Aula Virtual (misma sesión que el usuario): usa los
// servicios AJAX que usa la propia web de Moodle y lee las páginas de notas y recursos.
async function extraer(sesskey) {
  const errores = [];
  const ajax = async (methodname, args) => {
    const r = await fetch(`/lib/ajax/service.php?sesskey=${sesskey}&info=${methodname}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify([{ index: 0, methodname, args }]) });
    const j = await r.json();
    if (!Array.isArray(j) || j[0].error) throw new Error(j?.[0]?.exception?.message || j?.error || 'respuesta no válida');
    return j[0].data;
  };
  const pagina = async (url) => new DOMParser().parseFromString(await (await fetch(url, { credentials: 'include' })).text(), 'text/html');
  const texto = (el) => (el?.textContent || '').replace(/\s+/g, ' ').trim();

  let cursos = [];
  try {
    const c = await ajax('core_course_get_enrolled_courses_by_timeline_classification', { offset: 0, limit: 0, classification: 'inprogress', sort: 'fullname' });
    cursos = (c.courses || []).map((x) => ({ id: x.id, nombre: x.fullname }));
  } catch (e) { errores.push('Cursos: ' + e.message); }

  let eventos = [];
  try {
    const ev = await ajax('core_calendar_get_action_events_by_timesort', { timesortfrom: Math.floor(Date.now() / 1000) - 30 * 86400, limitnum: 50 });
    eventos = (ev.events || []).map((e) => ({ id: e.id, nombre: e.activityname || e.name, modulo: e.modulename, instancia: e.instance,
      cuando: e.timesort, curso: e.course?.id, descripcion: e.description || '' }));
  } catch (e) { errores.push('Tareas: ' + e.message); }

  const notas = {}, recursos = {};
  for (const c of cursos) {
    try {
      const doc = await pagina(`/grade/report/user/index.php?id=${c.id}`);
      notas[c.id] = [...doc.querySelectorAll('table.user-grade tr')].map((tr) => {
        const nombre = texto(tr.querySelector('.column-itemname')), nota = tr.querySelector('td.column-grade');
        return nombre && nota ? { nombre, nota: texto(nota) || '—', rango: texto(tr.querySelector('td.column-range')),
          porcentaje: texto(tr.querySelector('td.column-percentage')), total: /total/i.test(nombre) } : null;
      }).filter(Boolean);
    } catch (e) { errores.push(`Notas de ${c.nombre}: ${e.message}`); }
    try {
      const doc = await pagina(`/course/resources.php?id=${c.id}`);
      let seccion = 'General';
      recursos[c.id] = [];
      for (const tr of doc.querySelectorAll('table tr')) {
        const primera = tr.querySelector('td');
        const a = tr.querySelector('a[href*="/mod/resource/view.php"]');
        if (primera && !primera.contains(a) && texto(primera)) seccion = texto(primera);
        if (!a) continue;
        // La dirección final (pluginfile.php/.../archivo.pdf) da el nombre real del archivo
        let final = null;
        try { final = (await fetch(a.href + (a.href.includes('?') ? '&' : '?') + 'redirect=1', { method: 'HEAD', credentials: 'include' })).url; } catch { /* se informa abajo */ }
        recursos[c.id].push({ nombre: texto(a), vista: a.href, url: final && final.includes('/pluginfile.php/') ? final : null, seccion });
      }
    } catch (e) { errores.push(`Materiales de ${c.nombre}: ${e.message}`); }
  }
  return { cursos, eventos, notas, recursos, errores };
}

function leer(origen, padre) {
  origenAula = origen;
  const w = new BrowserWindow({ width: 1000, height: 760, show: false, parent: padre, title: 'Aula Virtual — entra con tu usuario', autoHideMenuBar: true,
    webPreferences: { partition: PARTICION, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  w.loadURL(origen + '/my/');
  return new Promise((resolve, reject) => {
    let terminado = false;
    const fin = (err, datos) => { if (terminado) return; terminado = true; clearInterval(t); clearTimeout(limite); if (!w.isDestroyed()) w.close(); err ? reject(err) : resolve(datos); };
    w.on('closed', () => fin(new Error('Has cerrado la ventana del Aula Virtual antes de terminar.')));
    const limite = setTimeout(() => fin(new Error('Se agotó el tiempo esperando a que entraras en el Aula Virtual.')), 10 * 60 * 1000);
    let leyendo = false;
    const t = setInterval(async () => {
      if (leyendo || w.isDestroyed() || w.webContents.isLoading()) return;
      let estado;
      try {
        estado = await w.webContents.executeJavaScript(`({
          origen: location.origin,
          sesskey: (window.M && M.cfg && M.cfg.sesskey) || null,
          dentro: !!document.body && !document.body.classList.contains('notloggedin') && !/\\/login\\//.test(location.pathname)
        })`, true);
      } catch { return; }
      if (estado.origen === origen && estado.sesskey && estado.dentro) {
        leyendo = true;
        w.setTitle('Leyendo el Aula Virtual… no cierres esta ventana');
        try { fin(null, await w.webContents.executeJavaScript(`(${extraer.toString()})(${JSON.stringify(estado.sesskey)})`, true)); }
        catch (e) { fin(new Error('No se pudo leer el Aula Virtual: ' + e.message)); }
      } else if (!w.isVisible()) w.show(); // hay que iniciar sesión
    }, 1200);
  });
}

// Descarga un archivo del Aula (con la sesión de la ventana) dentro de la carpeta indicada
async function descargar(url, relDir, ruta) {
  if (!origenAula || new URL(url).origin !== origenAula || !new URL(url).pathname.includes('/pluginfile.php/')) throw new Error('Enlace fuera del Aula Virtual');
  const r = await session.fromPartition(PARTICION).fetch(url);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const base = decodeURIComponent(new URL(url).pathname.split('/').pop() || 'archivo').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || 'archivo';
  const ext = path.extname(base), raizNombre = base.slice(0, base.length - ext.length);
  let rel = path.join(relDir, base), i = 1;
  while (fs.existsSync(ruta(rel))) rel = path.join(relDir, `${raizNombre} (${i++})${ext}`); // dos archivos distintos con el mismo nombre
  const destino = ruta(rel);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
  return rel;
}

const salir = () => session.fromPartition(PARTICION).clearStorageData();

module.exports = { leer, descargar, salir, extraer };
