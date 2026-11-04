const { contextBridge, ipcRenderer } = require('electron');
const inv = (canal) => (...a) => ipcRenderer.invoke(canal, ...a);

contextBridge.exposeInMainWorld('api', {
  cargar: inv('cargar'),
  guardar: inv('guardar'),
  adjuntar: inv('adjuntar'),
  abrir: inv('abrir'),
  carpeta: inv('carpeta'),
  raiz: inv('raiz'),
  abrirClaude: inv('abrir-claude'),
  instalarExtension: inv('instalar-extension'),
  aulaLeer: inv('aula-leer'),
  aulaDescargar: inv('aula-descargar'),
  aulaSalir: inv('aula-salir'),
  autoarranque: inv('autoarranque'),
  setAutoarranque: inv('set-autoarranque'),
  alCambiar: (fn) => ipcRenderer.on('datos-cambiados', fn),
});
