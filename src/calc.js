// Lógica pura compartida por main y renderer (y testeada en calc.test.js)
(function (root) {
  const DIA = 86400000;

  // Media ponderada de los elementos que tienen valor; null si no hay ninguno
  function ponderada(lista, valor) {
    let suma = 0, pesos = 0;
    for (const x of lista) {
      const v = valor(x), p = Number(x.peso) || 0;
      if (v === null || v === undefined || v === '' || isNaN(v) || p <= 0) continue;
      suma += Number(v) * p; pesos += p;
    }
    return pesos ? suma / pesos : null;
  }

  const notaRA = (ra) => ponderada(ra.notas || [], (n) => n.nota);
  const notaModulo = (m) => ponderada(m.ras || [], notaRA);

  // Elementos pendientes con fecha dentro de los próximos `dias` que aún no se avisaron
  function pendientesDeAviso(items, avisados, ahora, dias) {
    return items.filter((it) => {
      if (it.hecho || !it.fecha || avisados.includes(it.id)) return false;
      const t = new Date(it.fecha + 'T23:59:59').getTime() - ahora;
      return t >= 0 && t <= dias * DIA;
    });
  }

  // ---------- sincronización entre dispositivos ----------
  // Cada registro lleva `mod` (ms); los borrados dejan una lápida en `borrados[id]`.
  // shortcut: usa el reloj de cada dispositivo; si un reloj va muy desfasado puede ganar la versión antigua.
  const COLS = ['modulos', 'items', 'apuntes'];
  const sinMod = (r) => JSON.stringify({ ...r, mod: 0 });

  // Compara con la última versión guardada y sella lo cambiado/borrado
  function marcarCambios(anterior, actual, ahora) {
    actual.borrados = { ...(actual.borrados || {}) };
    for (const c of COLS) {
      const prev = new Map((anterior?.[c] || []).map((r) => [r.id, r]));
      const ids = new Set();
      for (const r of actual[c] || []) {
        ids.add(r.id);
        const p = prev.get(r.id);
        if (!p || sinMod(p) !== sinMod(r)) r.mod = ahora;
      }
      for (const id of prev.keys()) if (!ids.has(id)) actual.borrados[id] = ahora;
    }
    if (JSON.stringify({ ...anterior?.moodle, mod: 0 }) !== JSON.stringify({ ...actual.moodle, mod: 0 })) {
      actual.moodle = { ...actual.moodle, mod: ahora };
    }
    return actual;
  }

  // Une dos versiones: por cada registro gana el más reciente; respeta los borrados
  function fusionar(a, b) {
    if (!a) return b;
    const borrados = { ...(a.borrados || {}) };
    for (const [id, t] of Object.entries(b.borrados || {})) borrados[id] = Math.max(borrados[id] || 0, t);
    const out = { ...a, ...b, borrados };
    for (const c of COLS) {
      const porId = new Map();
      for (const r of [...(b[c] || []), ...(a[c] || [])]) { // orden de b primero
        const x = porId.get(r.id);
        if (!x || (r.mod || 0) > (x.mod || 0)) porId.set(r.id, r);
      }
      out[c] = [...porId.values()].filter((r) => !(borrados[r.id] >= (r.mod || 0)));
    }
    out.avisados = [...new Set([...(a.avisados || []), ...(b.avisados || [])])];
    out.moodle = ((a.moodle?.mod || 0) > (b.moodle?.mod || 0) ? a.moodle : b.moodle) || {};
    return out;
  }

  const MODULOS = [
    ['0517', 'Procesos en instalaciones de infraestructuras comunes de telecomunicaciones', 'ICT'],
    ['0521', 'Técnicas y procesos en instalaciones domóticas y automáticas', 'Domótica y automática'],
    ['0522', 'Desarrollo de redes eléctricas y centros de transformación', 'Redes y CT'],
    ['0602', 'Gestión del montaje y del mantenimiento de instalaciones eléctricas', 'Gestión montaje'],
    ['0526', 'Proyecto intermodular de sistemas electrotécnicos y automatizados', 'Proyecto intermodular'],
    ['1710', 'Itinerario personal para la empleabilidad II', 'IPE II'],
    ['1708', 'Sostenibilidad aplicada al sistema productivo', 'Sostenibilidad'],
    ['OPT', 'Módulo optativo', 'Optativa'],
    ['EMP', 'Fase de empresa (FP Dual)', 'Fase de empresa'],
  ];
  const COLORES = ['#2f7de1', '#e0742f', '#2fa86b', '#a24fd6', '#d6435b', '#1aa3a3', '#7a9a1e', '#c28a12', '#5b6b8c'];
  const datosIniciales = () => ({
    version: 1,
    modulos: MODULOS.map(([codigo, nombre, corto], i) => ({
      id: codigo, codigo, nombre, corto, color: COLORES[i], carpeta: `${codigo} ${corto}`, ras: [],
    })),
    items: [], apuntes: [], avisados: [], borrados: {}, moodle: {},
  });

  const api = { ponderada, notaRA, notaModulo, pendientesDeAviso, marcarCambios, fusionar, datosIniciales };
  if (typeof module !== 'undefined') module.exports = api; else root.Calc = api;
})(this);
