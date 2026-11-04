/* global D, guardar, Calc */
// Asistente IA con la API de Anthropic. La clave se guarda cifrada en el dispositivo, nunca en OneDrive.
const IA = (() => {
  const MODELO = 'claude-opus-5-5';
  const CLAVE = 'anthropic_key';
  const historial = []; // mensajes de la API de esta sesión
  const MAX_APUNTES = 80000;

  const BASE = `Eres el asistente de estudio de Younes, alumno de 2º del ciclo de Grado Superior "Técnico Superior en Sistemas Electrotécnicos y Automatizados" (SEA) en el CIFP Politécnico de Cartagena (Región de Murcia), en modalidad FP Dual.
Respondes siempre en español de España, claro y directo, como un buen profesor de FP.
- Para dudas técnicas, céntrate en lo que se ve en el ciclo: REBT (RD 842/2002) y sus ITC-BT, ICT (RD 346/2011), redes de distribución y centros de transformación, automatismos cableados y programados, domótica (KNX, etc.), alumbrado, fotovoltaica, mantenimiento y gestión del montaje. Cita la ITC o norma cuando corresponda; si no estás seguro de un número o valor de una tabla, dilo y recomienda comprobarlo en el reglamento.
- Usa los apuntes, tareas y notas del alumno que tienes abajo cuando sean relevantes, y di de qué apunte sacas la información.
- Para preguntas de repaso: haz preguntas variadas (tipo test con 4 opciones, verdadero/falso, cálculo corto) basadas en sus apuntes del módulo; pon las soluciones al final, separadas, para que pueda intentarlo antes.
- Si te pide apuntar una tarea, entrega o examen, usa la herramienta crear_elemento. Si falta la fecha o el módulo y no se deduce, pregúntalo antes. Las fechas relativas ("el jueves") calcúlalas desde la fecha de hoy.
- Formato: Markdown sencillo (negritas, listas, títulos cortos). Para fórmulas usa texto plano (ej. ΔU = 2·L·I·cosφ / (γ·S)).`;

  function contexto() {
    const hoy = new Date();
    const mods = D.modulos.map((m) => {
      const ras = (m.ras || []).map((r) => `${r.nombre} (${r.peso || '?'}%): ${(r.notas || []).map((n) => `${n.nombre} ${n.nota === '' ? 'sin nota' : n.nota}`).join(', ') || 'sin actividades'}`).join('; ');
      const aula = (D.moodle?.notas?.[m.id] || []).flatMap((c) => c.filas.filter((f) => f.nota !== '—').map((f) => `${f.nombre}: ${f.nota}`)).join('; ');
      const nm = Calc.notaModulo(m);
      return `- id "${m.id}": ${m.codigo} ${m.nombre} (${m.corto}). Nota media actual: ${nm === null ? 'sin notas' : nm.toFixed(2)}.${ras ? ' RA: ' + ras + '.' : ''}${aula ? ' Notas del Aula Virtual: ' + aula + '.' : ''}`;
    }).join('\n');
    const items = [...D.items].sort((a, b) => (a.fecha || '9').localeCompare(b.fecha || '9')).map((i) =>
      `- [${i.tipo}${i.hecho ? ', HECHO' : ''}] ${i.fecha || 'sin fecha'}${i.hora ? ' ' + i.hora : ''} · módulo ${i.modulo} · ${i.titulo}${i.descripcion ? ' — ' + i.descripcion.slice(0, 300) : ''}`).join('\n');
    let resto = MAX_APUNTES;
    const apuntes = D.apuntes.map((a) => {
      const t = (a.texto || '').slice(0, Math.max(0, resto)); resto -= t.length;
      return `### [${a.modulo}] ${a.titulo}\n${t || '(sin texto; solo adjuntos)'}`;
    }).join('\n\n');
    return `Hoy es ${hoy.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} (${hoy.toISOString().slice(0, 10)}).

## Módulos de 2º
${mods}

## Tareas, entregas y exámenes
${items || '(ninguno)'}

## Apuntes del alumno
${apuntes || '(todavía no hay apuntes)'}`;
  }

  const herramientas = () => [{
    name: 'crear_elemento',
    description: 'Apunta una tarea, entrega o examen en la app del alumno.',
    input_schema: {
      type: 'object',
      properties: {
        tipo: { type: 'string', enum: ['tarea', 'entrega', 'examen'] },
        modulo: { type: 'string', enum: D.modulos.map((m) => m.id), description: 'id del módulo' },
        titulo: { type: 'string' },
        fecha: { type: 'string', description: 'AAAA-MM-DD' },
        hora: { type: 'string', description: 'HH:MM, opcional' },
        descripcion: { type: 'string' },
      },
      required: ['tipo', 'modulo', 'titulo'],
    },
  }];

  async function llamar(clave) {
    const r = await window.api.http({
      url: 'https://api.anthropic.com/v1/messages', method: 'POST',
      headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01' },
      json: {
        model: MODELO, max_tokens: 4096, tools: herramientas(), messages: historial,
        system: [{ type: 'text', text: BASE }, { type: 'text', text: contexto(), cache_control: { type: 'ephemeral' } }],
      },
    });
    let j;
    try { j = JSON.parse(r.texto); } catch { throw new Error(`Respuesta no válida (HTTP ${r.status})`); }
    if (j.type === 'error' || r.status >= 400) {
      const msg = j.error?.message || `HTTP ${r.status}`;
      if (/credit balance/i.test(msg)) throw new Error('Tu cuenta de la API de Anthropic no tiene saldo. Recárgalo en console.anthropic.com → Billing (la suscripción de Claude Pro/Max no incluye saldo de API).');
      if (r.status === 401) throw new Error('La clave de API no es válida.');
      if (r.status === 429) throw new Error('Has llegado al límite de uso de tu cuenta de API: espera un poco o revisa los límites en console.anthropic.com.');
      if (r.status === 529 || r.status === 503) throw new Error('Los servidores de Claude están saturados: prueba en un minuto.');
      throw new Error(`Error de la API (${r.status}): ${msg}`);
    }
    return j;
  }

  async function crear(input) {
    if (!D.modulos.some((m) => m.id === input.modulo)) return 'Error: módulo desconocido';
    if (input.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(input.fecha)) return 'Error: fecha con formato incorrecto, usa AAAA-MM-DD';
    const it = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), hecho: false, adjuntos: [], origen: 'ia',
      tipo: input.tipo, modulo: input.modulo, titulo: input.titulo, fecha: input.fecha || '', hora: input.hora || '', descripcion: input.descripcion || '' };
    D.items.push(it);
    await guardar();
    return `Creado (${it.tipo}) "${it.titulo}" el ${it.fecha || 'sin fecha'}.`;
  }

  // Envía un mensaje y resuelve las herramientas hasta que Claude termine
  async function enviar(texto) {
    const clave = await window.api.secreto(CLAVE);
    if (!clave) throw new Error('Pon tu clave de API de Anthropic en Ajustes.');
    const inicio = historial.length;
    historial.push({ role: 'user', content: texto });
    try {
      for (let vuelta = 0; vuelta < 6; vuelta++) {
        const r = await llamar(clave);
        historial.push({ role: 'assistant', content: r.content });
        if (r.stop_reason !== 'tool_use') return;
        const resultados = [];
        for (const b of r.content) if (b.type === 'tool_use') {
          resultados.push({ type: 'tool_result', tool_use_id: b.id, content: b.name === 'crear_elemento' ? await crear(b.input) : 'Herramienta desconocida' });
        }
        historial.push({ role: 'user', content: resultados });
      }
    } catch (e) {
      historial.length = inicio; // deshace el intercambio fallido para poder reintentar
      throw e;
    }
  }

  const limpiar = () => { historial.length = 0; };
  const tieneClave = async () => !!(await window.api.secreto(CLAVE));
  const guardarClave = (v) => window.api.setSecreto(CLAVE, v.trim() || null);
  return { enviar, limpiar, historial, tieneClave, guardarClave };
})();
