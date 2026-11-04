// Implementación de window.api para Android: los datos viven en tu OneDrive (misma carpeta que el PC)
// y se leen/escriben con Microsoft Graph. Se mantiene una copia local para usarla sin conexión.
import { CapacitorHttp } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { FileOpener } from '@capawesome-team/capacitor-file-opener';
import { LocalNotifications } from '@capacitor/local-notifications';
import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';

const GRAPH = 'https://graph.microsoft.com/v1.0';
const LOGIN = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const SCOPE = 'Files.ReadWrite User.Read offline_access';

const get = async (k) => (await Preferences.get({ key: k })).value;
const set = (k, v) => (v === null || v === undefined ? Preferences.remove({ key: k }) : Preferences.set({ key: k, value: String(v) }));
const getJ = async (k) => { try { return JSON.parse(await get(k)); } catch { return null; } };
const setJ = (k, v) => set(k, v === null ? null : JSON.stringify(v));
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const rutaGraph = (rel) => rel.split(/[\\/]/).filter(Boolean).map(encodeURIComponent).join('/');

// ---------- peticiones nativas (sin restricciones CORS) ----------
async function http({ url, method = 'GET', headers = {}, form, json }) {
  const opt = { url, method, headers: { ...headers } };
  if (form) { opt.headers['Content-Type'] = 'application/x-www-form-urlencoded'; opt.data = form; }
  if (json) { opt.headers['Content-Type'] = 'application/json'; opt.data = json; }
  const r = await CapacitorHttp.request(opt);
  return { status: r.status, texto: typeof r.data === 'string' ? r.data : JSON.stringify(r.data) };
}

// ---------- inicio de sesión de Microsoft (flujo "código de dispositivo") ----------
async function token() {
  const t = await getJ('od_token');
  if (!t) throw new Error('OneDrive no conectado');
  if (Date.now() < t.expira - 60000) return t.access;
  const r = await http({ url: `${LOGIN}/token`, method: 'POST',
    form: { client_id: await get('od_client'), grant_type: 'refresh_token', refresh_token: t.refresh, scope: SCOPE } });
  const j = JSON.parse(r.texto);
  if (!j.access_token) { if (j.error === 'invalid_grant') await setJ('od_token', null); throw new Error('Sesión de OneDrive caducada: vuelve a conectar.'); }
  await setJ('od_token', { access: j.access_token, refresh: j.refresh_token || t.refresh, expira: Date.now() + j.expires_in * 1000 });
  return j.access_token;
}

async function graph(ruta, opts = {}) {
  const r = await fetch(GRAPH + ruta, { ...opts, headers: { Authorization: 'Bearer ' + await token(), ...(opts.headers || {}) } });
  return r;
}

async function iniciar(clientId) {
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) throw new Error('El Id. de aplicación debe tener el formato xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx');
  await set('od_client', clientId);
  const r = JSON.parse((await http({ url: `${LOGIN}/devicecode`, method: 'POST', form: { client_id: clientId, scope: SCOPE } })).texto);
  if (!r.device_code) throw new Error(r.error_description || 'Microsoft rechazó la petición. Revisa el Id. y que "Permitir flujos de clientes públicos" esté activado.');
  const esperar = (async () => {
    let intervalo = (r.interval || 5) * 1000;
    const limite = Date.now() + (r.expires_in || 900) * 1000;
    while (Date.now() < limite) {
      await espera(intervalo);
      const j = JSON.parse((await http({ url: `${LOGIN}/token`, method: 'POST',
        form: { client_id: clientId, grant_type: 'urn:ietf:params:oauth:grant-type:device_code', device_code: r.device_code } })).texto);
      if (j.access_token) {
        await setJ('od_token', { access: j.access_token, refresh: j.refresh_token, expira: Date.now() + j.expires_in * 1000 });
        const yo = await (await graph('/me')).json();
        await set('od_cuenta', yo.userPrincipalName || yo.displayName || 'tu cuenta');
        await localizarCarpeta();
        return true;
      }
      if (j.error === 'slow_down') intervalo += 5000;
      else if (j.error !== 'authorization_pending') throw new Error(j.error_description || j.error);
    }
    throw new Error('Se agotó el tiempo. Vuelve a pulsar Conectar.');
  })();
  return { codigo: r.user_code, url: r.verification_uri, esperar };
}

// Busca "Asistente SEA/datos.json" en el Escritorio de OneDrive (lo crea la app del PC)
async function localizarCarpeta() {
  for (const esc of ['Desktop', 'Escritorio']) {
    const r = await graph(`/me/drive/root:/${esc}/Asistente%20SEA/datos.json`);
    if (r.ok) { const j = await r.json(); return guardarUbicacion(j); }
  }
  const r = await graph(`/me/drive/root/search(q='datos.json')`);
  const j = await r.json();
  const it = (j.value || []).find((x) => x.name === 'datos.json' && /\/Asistente SEA$/.test(x.parentReference?.path || ''));
  if (!it) {
    await setJ('od_token', null);
    throw new Error('No encuentro la carpeta "Asistente SEA" en tu OneDrive. Abre la app en el PC, espera a que OneDrive la suba y vuelve a conectar.');
  }
  return guardarUbicacion(it);
}
async function guardarUbicacion(item) {
  await set('od_raiz', item.parentReference.id);
  await set('od_datos', item.id);
  await set('od_ruta', 'OneDrive' + decodeURIComponent((item.parentReference.path || '').replace(/^\/drive\/root:/, '')));
}

// ---------- datos.json remoto ----------
async function bajar() {
  const r = await graph(`/me/drive/items/${await get('od_datos')}`);
  if (!r.ok) throw new Error('No se pudo leer datos.json de OneDrive (' + r.status + ')');
  const meta = await r.json();
  const c = await CapacitorHttp.get({ url: meta['@microsoft.graph.downloadUrl'], responseType: 'text' });
  return { datos: typeof c.data === 'string' ? JSON.parse(c.data) : c.data, etag: meta.eTag };
}
async function subir(datos, etag) {
  return graph(`/me/drive/items/${await get('od_datos')}/content`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json', 'If-Match': etag }, body: JSON.stringify(datos, null, 2) });
}
async function empujar(d) {
  for (let i = 0; i < 3; i++) {
    const { datos: remoto, etag } = await bajar();
    const f = window.Calc.fusionar(remoto, d);
    const r = await subir(f, etag);
    if (r.ok) return f;
    if (r.status !== 412) throw new Error('No se pudo guardar en OneDrive (' + r.status + ')');
    // 412: otro dispositivo guardó justo ahora → se vuelve a fusionar
  }
  throw new Error('OneDrive ocupado, se reintentará');
}
const conectado = async () => !!(await get('od_token')) && !!(await get('od_datos'));

async function cargar() {
  const local = await getJ('datos');
  if (!(await conectado())) return local || window.Calc.datosIniciales();
  try {
    let d = (await bajar()).datos;
    if (local && (await get('pendiente'))) { d = await empujar(local); await set('pendiente', null); }
    await setJ('datos', d);
    programarAvisos(d).catch(() => {});
    return d;
  } catch { return local || window.Calc.datosIniciales(); } // sin conexión: copia local
}

async function guardar(d) {
  await setJ('datos', d);
  if (!(await conectado())) return d;
  try {
    const f = await empujar(d);
    await setJ('datos', f); await set('pendiente', null);
    programarAvisos(f).catch(() => {});
    return f;
  } catch {
    await set('pendiente', '1'); // se sube al volver a abrir la app con conexión
    return d;
  }
}

// ---------- archivos ----------
function elegirArchivos() {
  return new Promise((res) => {
    const inp = document.createElement('input');
    inp.type = 'file'; inp.multiple = true;
    inp.onchange = () => res([...inp.files]);
    inp.oncancel = () => res([]);
    inp.click();
  });
}
async function subirArchivo(rel, cuerpo, renombrar) {
  const r = await graph(`/me/drive/items/${await get('od_raiz')}:/${rutaGraph(rel)}:/content${renombrar ? '?@microsoft.graph.conflictBehavior=rename' : ''}`,
    { method: 'PUT', body: cuerpo });
  if (!r.ok) throw new Error('Error subiendo ' + rel + ' (' + r.status + ')');
  return r.json();
}
async function adjuntar(carpeta, sub) {
  const files = await elegirArchivos();
  const out = [];
  for (const f of files) { const j = await subirArchivo(`${carpeta}/${sub}/${f.name}`, f, true); out.push(`${carpeta}/${sub}/${j.name}`); }
  return out;
}
const b64aBytes = (b64) => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
async function descargar(url, rel) {
  const r = await CapacitorHttp.get({ url, responseType: 'blob' });
  if (r.status >= 400) throw new Error('HTTP ' + r.status);
  await subirArchivo(rel, b64aBytes(r.data), false);
  return true;
}
async function abrir(rel) {
  const r = await graph(`/me/drive/items/${await get('od_raiz')}:/${rutaGraph(rel)}`);
  if (!r.ok) throw new Error('No encuentro el archivo en OneDrive');
  const meta = await r.json();
  const c = await CapacitorHttp.get({ url: meta['@microsoft.graph.downloadUrl'], responseType: 'blob' });
  const nombre = 'abrir/' + meta.name;
  await Filesystem.writeFile({ path: nombre, data: c.data, directory: Directory.Cache, recursive: true });
  const { uri } = await Filesystem.getUri({ path: nombre, directory: Directory.Cache });
  await FileOpener.openFile({ path: uri, mimeType: meta.file?.mimeType });
}
async function carpeta(rel) {
  const r = await graph(`/me/drive/items/${await get('od_raiz')}${rel && rel !== '.' ? ':/' + rutaGraph(rel) : ''}`);
  if (r.ok) await Browser.open({ url: (await r.json()).webUrl });
}

// ---------- avisos (1 semana antes, a las 9:00) ----------
const idNum = (s) => { let x = 0; for (const c of s) x = (x * 31 + c.charCodeAt(0)) | 0; return Math.abs(x) % 2000000000; };
let programando = Promise.resolve();
function programarAvisos(d) { programando = programando.then(() => programar(d)); return programando; }
async function programar(d) {
  let p = await LocalNotifications.checkPermissions();
  if (p.display !== 'granted') p = await LocalNotifications.requestPermissions();
  if (p.display !== 'granted') return;
  const ahora = Date.now();
  const avisados = (await getJ('avisados_movil')) || {}; // id -> fecha avisada
  const programados = (await getJ('programados')) || {}; // id -> {t, fecha}
  for (const [id, x] of Object.entries(programados)) if (x.t <= ahora) avisados[id] = x.fecha; // ya sonaron
  const pend = await LocalNotifications.getPending();
  if (pend.notifications.length) await LocalNotifications.cancel({ notifications: pend.notifications.map((n) => ({ id: n.id })) });

  const nuevos = {}, lista = [];
  for (const it of d.items) {
    if (it.hecho || !it.fecha || avisados[it.id] === it.fecha) continue;
    const fin = new Date(it.fecha + 'T23:59:59').getTime();
    if (fin < ahora) continue;
    const marca = new Date(it.fecha + 'T09:00:00'); marca.setDate(marca.getDate() - 7);
    const t = Math.max(marca.getTime(), ahora + 3000);
    const m = d.modulos.find((x) => x.id === it.modulo);
    const tipo = { examen: 'Examen', entrega: 'Entrega', tarea: 'Tarea' }[it.tipo] || 'Tarea';
    lista.push({ id: idNum(it.id), title: `${tipo}: ${it.titulo}`,
      body: `${m ? m.corto : ''} · ${new Date(it.fecha + 'T12:00').toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })}`,
      schedule: { at: new Date(t), allowWhileIdle: true } });
    nuevos[it.id] = { t, fecha: it.fecha };
  }
  if (lista.length) await LocalNotifications.schedule({ notifications: lista });
  await setJ('programados', nuevos);
  await setJ('avisados_movil', avisados);
}

window.api = {
  plataforma: async () => 'android',
  cargar, guardar, adjuntar, abrir, carpeta, http, descargar,
  raiz: async () => (await get('od_ruta')) || 'OneDrive (sin conectar)',
  secreto: (k) => get('sec_' + k),
  setSecreto: (k, v) => set('sec_' + k, v || null),
  abrirWeb: (url) => Browser.open({ url }),
  autoarranque: async () => false,
  setAutoarranque: async () => false,
  alCambiar: (fn) => { App.addListener('resume', fn); },
  onedrive: {
    conectado,
    cuenta: () => get('od_cuenta'),
    clientId: () => get('od_client'),
    iniciar,
    desconectar: async () => { for (const k of ['od_token', 'od_datos', 'od_raiz', 'od_ruta', 'od_cuenta']) await set(k, null); },
  },
};
