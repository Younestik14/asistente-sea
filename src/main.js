const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, Notification, nativeImage, safeStorage } = require('electron');
const path = require('path');
const fs = require('fs');
const Calc = require('./calc');

let raiz, archivo, win, tray, salir = false, ultimoEscrito = null;

function leer(f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }

function cargar() {
  for (const f of [archivo, archivo + '.bak']) {
    try { return leer(f); } catch { /* prueba la copia */ }
  }
  if (fs.existsSync(archivo)) {
    // No pisar un datos.json que no se pudo leer: se aparta para recuperarlo a mano
    fs.renameSync(archivo, archivo.replace('.json', `.dañado-${Date.now()}.json`));
  }
  return Calc.datosIniciales();
}

function escribir(datos) {
  // Escritura atómica + copia anterior para no perder datos si se corta la luz
  const tmp = archivo + '.tmp';
  ultimoEscrito = JSON.stringify(datos, null, 2); // para no confundir nuestra escritura con un cambio externo
  fs.writeFileSync(tmp, ultimoEscrito);
  if (fs.existsSync(archivo)) fs.copyFileSync(archivo, archivo + '.bak');
  fs.renameSync(tmp, archivo);
}

// Siempre se fusiona con lo que haya en disco (puede venir de otro PC o del móvil vía OneDrive)
function guardarFusionando(datos) {
  const fusion = Calc.fusionar(fs.existsSync(archivo) ? cargar() : null, datos);
  escribir(fusion);
  prepararCarpetas(fusion);
  return fusion;
}

// OneDrive crea "datos-NOMBREPC.json" cuando dos equipos editan a la vez: se fusionan y se apartan
function absorberConflictos() {
  const copias = fs.readdirSync(raiz).filter((f) => /^datos-.+\.json$/i.test(f));
  if (!copias.length) return false;
  let datos = cargar();
  const destino = path.join(raiz, '_conflictos_fusionados');
  fs.mkdirSync(destino, { recursive: true });
  for (const f of copias) {
    try { datos = Calc.fusionar(datos, leer(path.join(raiz, f))); } catch { continue; } // si no se lee, se deja donde está
    fs.renameSync(path.join(raiz, f), path.join(destino, `${Date.now()}-${f}`));
  }
  escribir(datos);
  return true;
}

function prepararCarpetas(datos) {
  for (const m of datos.modulos) {
    for (const sub of ['Apuntes', 'Entregas']) fs.mkdirSync(path.join(raiz, m.carpeta, sub), { recursive: true });
  }
}

function ruta(rel) {
  const abs = path.resolve(raiz, rel);
  if (abs !== path.resolve(raiz) && !abs.startsWith(path.resolve(raiz) + path.sep)) throw new Error('Ruta fuera de la carpeta');
  return abs;
}

function avisarCambio() { if (win) win.webContents.send('datos-cambiados'); }

function vigilar() {
  let t;
  fs.watch(raiz, (_ev, f) => {
    if (!f || !/^datos(-.+)?\.json$/i.test(f)) return;
    if (f === 'datos.json') { try { if (fs.readFileSync(archivo, 'utf8') === ultimoEscrito) return; } catch { /* a medio escribir */ } }
    clearTimeout(t);
    t = setTimeout(() => { try { absorberConflictos(); } catch { /* OneDrive aún escribiendo */ } avisarCambio(); }, 1500);
  });
}

function comprobarAvisos() {
  const datos = cargar();
  const nuevos = Calc.pendientesDeAviso(datos.items, datos.avisados || [], Date.now(), 7);
  if (!nuevos.length) return;
  for (const it of nuevos) {
    const m = datos.modulos.find((x) => x.id === it.modulo);
    const tipo = { examen: 'Examen', entrega: 'Entrega', tarea: 'Tarea' }[it.tipo] || 'Tarea';
    const n = new Notification({
      title: `${tipo}: ${it.titulo}`,
      body: `${m ? m.corto : ''} · ${new Date(it.fecha + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}`,
    });
    n.on('click', mostrar);
    n.show();
  }
  guardarFusionando({ ...datos, avisados: [...(datos.avisados || []), ...nuevos.map((i) => i.id)] });
  avisarCambio();
}

// Claves (Aula Virtual, Claude): cifradas con la cuenta de Windows y fuera de OneDrive, solo en este equipo
const archivoSecretos = () => path.join(app.getPath('userData'), 'secretos.json');
function secretos() { try { return leer(archivoSecretos()); } catch { return {}; } }
function getSecreto(k) {
  const v = secretos()[k];
  if (!v) return null;
  if (typeof v === 'object') return v.plano; // equipo sin cifrado disponible (no ocurre en Windows)
  try { return safeStorage.decryptString(Buffer.from(v, 'base64')); } catch { return null; }
}
function setSecreto(k, v) {
  const s = secretos();
  if (!v) delete s[k];
  else s[k] = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(v).toString('base64') : { plano: v };
  fs.writeFileSync(archivoSecretos(), JSON.stringify(s));
}

async function http({ url, method = 'GET', headers = {}, form, json }) {
  const opts = { method, headers: { ...headers } };
  if (form) { opts.body = new URLSearchParams(form).toString(); opts.headers['content-type'] = 'application/x-www-form-urlencoded'; }
  if (json) { opts.body = JSON.stringify(json); opts.headers['content-type'] = 'application/json'; }
  const r = await fetch(url, opts);
  return { status: r.status, texto: await r.text() };
}

function mostrar() {
  if (!win) crearVentana();
  win.show(); win.focus();
}

function crearVentana() {
  win = new BrowserWindow({
    width: 1200, height: 800, minWidth: 820, minHeight: 560, show: false,
    title: 'Asistente SEA', autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false },
  });
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => { if (!process.argv.includes('--oculto')) win.show(); });
  win.on('close', (e) => { if (!salir) { e.preventDefault(); win.hide(); } });
  // Los enlaces externos se abren en el navegador, no dentro de la app
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', mostrar);
  app.whenReady().then(() => {
    app.setAppUserModelId('es.younes.asistentesea'); // necesario para notificaciones en Windows
    raiz = path.join(app.getPath('desktop'), 'Asistente SEA');
    archivo = path.join(raiz, 'datos.json');
    fs.mkdirSync(raiz, { recursive: true });
    absorberConflictos();
    guardarFusionando(cargar());

    ipcMain.handle('plataforma', () => 'pc');
    ipcMain.handle('cargar', () => cargar());
    ipcMain.handle('guardar', (_e, d) => guardarFusionando(d));
    ipcMain.handle('adjuntar', async (_e, carpetaModulo, sub) => {
      const r = await dialog.showOpenDialog(win, { properties: ['openFile', 'multiSelections'] });
      if (r.canceled) return [];
      const destino = ruta(path.join(carpetaModulo, sub));
      fs.mkdirSync(destino, { recursive: true });
      return r.filePaths.map((orig) => {
        const ext = path.extname(orig), base = path.basename(orig, ext);
        let nombre = base + ext, i = 1;
        while (fs.existsSync(path.join(destino, nombre))) nombre = `${base} (${i++})${ext}`;
        fs.copyFileSync(orig, path.join(destino, nombre));
        return path.join(carpetaModulo, sub, nombre);
      });
    });
    ipcMain.handle('abrir', (_e, rel) => shell.openPath(ruta(rel)));
    ipcMain.handle('carpeta', (_e, rel) => shell.openPath(ruta(rel || '.')));
    ipcMain.handle('raiz', () => raiz);
    ipcMain.handle('http', (_e, req) => http(req));
    ipcMain.handle('abrir-web', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
    ipcMain.handle('descargar', async (_e, url, rel) => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const destino = ruta(rel);
      fs.mkdirSync(path.dirname(destino), { recursive: true });
      fs.writeFileSync(destino, Buffer.from(await r.arrayBuffer()));
      return true;
    });
    ipcMain.handle('secreto', (_e, k) => getSecreto(k));
    ipcMain.handle('set-secreto', (_e, k, v) => setSecreto(k, v));
    ipcMain.handle('autoarranque', () => app.getLoginItemSettings().openAtLogin);
    ipcMain.handle('set-autoarranque', (_e, on) => {
      app.setLoginItemSettings({ openAtLogin: !!on, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath, args: ['--oculto'] });
      return app.getLoginItemSettings().openAtLogin;
    });

    crearVentana();
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icono.png')));
    tray.setToolTip('Asistente SEA');
    tray.setContextMenu(Menu.buildFromTemplate([
      { label: 'Abrir Asistente SEA', click: mostrar },
      { label: 'Abrir carpeta', click: () => shell.openPath(raiz) },
      { type: 'separator' },
      { label: 'Salir', click: () => { salir = true; app.quit(); } },
    ]));
    tray.on('click', mostrar);

    vigilar();
    comprobarAvisos();
    setInterval(comprobarAvisos, 60 * 60 * 1000);
  });
}
