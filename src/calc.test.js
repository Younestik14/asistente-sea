const assert = require('assert');
const C = require('./calc');

const m = { ras: [
  { peso: 60, notas: [{ peso: 70, nota: 8 }, { peso: 30, nota: 5 }] }, // 7.1
  { peso: 40, notas: [{ peso: 100, nota: 6 }] },                       // 6
  { peso: 20, notas: [{ peso: 100, nota: '' }] },                      // sin nota: no cuenta
] };
assert.strictEqual(Math.round(C.notaRA(m.ras[0]) * 100) / 100, 7.1);
assert.strictEqual(Math.round(C.notaModulo(m) * 100) / 100, 6.66);
assert.strictEqual(C.notaModulo({ ras: [] }), null);

const ahora = new Date('2026-11-04T12:00:00').getTime();
const items = [
  { id: 'a', fecha: '2026-11-10' },             // dentro de 7 días
  { id: 'b', fecha: '2026-11-20' },             // fuera
  { id: 'c', fecha: '2026-11-05', hecho: true },// hecho
  { id: 'd', fecha: '2026-11-06' },             // ya avisado
  { id: 'e', fecha: '2026-11-01' },             // pasado
];
assert.deepStrictEqual(C.pendientesDeAviso(items, ['d'], ahora, 7).map((i) => i.id), ['a']);
// --- sincronización ---
const base = { modulos: [{ id: 'M' }], items: [{ id: 'x', titulo: 'A' }, { id: 'y', titulo: 'B' }], apuntes: [], avisados: [] };
const clon = (o) => JSON.parse(JSON.stringify(o));
// PC edita x y borra y
const pc = clon(base); pc.items[0].titulo = 'A-pc'; pc.items = pc.items.filter((i) => i.id !== 'y');
C.marcarCambios(base, pc, 100);
assert.strictEqual(pc.items[0].mod, 100);
assert.strictEqual(pc.borrados.y, 100);
// Móvil, a la vez, añade z y edita x más tarde
const movil = clon(base); movil.items[0].titulo = 'A-movil'; movil.items.push({ id: 'z', titulo: 'Z' }); movil.avisados = ['q'];
C.marcarCambios(base, movil, 200);
const f = C.fusionar(pc, movil);
assert.deepStrictEqual(f.items.map((i) => i.id + '=' + i.titulo).sort(), ['x=A-movil', 'z=Z']); // y sigue borrado
assert.deepStrictEqual(f.avisados, ['q']);
// La fusión es la misma en el otro sentido
assert.deepStrictEqual(C.fusionar(movil, pc).items.map((i) => i.titulo).sort(), ['A-movil', 'Z']);
// Editar después de un borrado lo resucita
const tarde = clon(base); tarde.items[1].titulo = 'B2'; C.marcarCambios(base, tarde, 300);
assert.ok(C.fusionar(pc, tarde).items.some((i) => i.titulo === 'B2'));
// Sin cambios no se sella nada
const igual = clon(base); C.marcarCambios(base, igual, 400);
assert.strictEqual(igual.items[0].mod, undefined);
// --- horario ---
const hor = C.horarioInicial();
assert.strictEqual(hor.length, 30);
assert.deepStrictEqual(C.clasesDelDia(hor, 2), [{ modulo: '0522', desde: 1, hasta: 2 }, { modulo: '0602', desde: 3, hasta: 6 }]);
assert.deepStrictEqual(C.clasesDelDia(hor, 1).map((c) => c.modulo), ['0602', '0526', '1710', '0521']);
assert.deepStrictEqual(C.clasesDelDia(hor, 6), []);
console.log('OK calc');
