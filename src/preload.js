const { contextBridge, ipcRenderer } = require('electron');
const inv = (canal) => (...a) => ipcRenderer.invoke(canal, ...a);

contextBridge.exposeInMainWorld('api', {
  plataforma: inv('plataforma'),
  cargar: inv('cargar'),
  guardar: inv('guardar'),
  adjuntar: inv('adjuntar'),
  abrir: inv('abrir'),
  carpeta: inv('carpeta'),
  raiz: inv('raiz'),
  http: inv('http'),
  abrirWeb: inv('abrir-web'),
  descargar: inv('descargar'),
  secreto: inv('secreto'),
  setSecreto: inv('set-secreto'),
  autoarranque: inv('autoarranque'),
  setAutoarranque: inv('set-autoarranque'),
  alCambiar: (fn) => ipcRenderer.on('datos-cambiados', fn),
});
