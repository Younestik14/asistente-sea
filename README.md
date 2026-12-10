# Asistente SEA

Programa de escritorio para Windows que lleva la agenda de 2º de **Sistemas Electrotécnicos y Automatizados**: clases, tareas, entregas, exámenes, notas por RA y apuntes. Se conecta con el Aula Virtual y con Claude.

**[⬇ Descargar el código (.zip)](https://github.com/Younestik14/asistente-sea/archive/refs/heads/main.zip)**

![Agenda de hoy](docs/capturas/asistente-hoy.webp)

## Qué es

Asistente SEA es mi agenda de estudiante en un solo programa. Muestra lo que toca hoy según el horario, las entregas y exámenes de la semana, y avisa de lo que vence pronto.

Calcula automáticamente la nota de cada módulo a partir de los resultados de aprendizaje (RA): cada actividad tiene su peso dentro del RA, y cada RA su peso en el módulo. También puede leer el Aula Virtual (Moodle) y traer cursos, tareas, notas y materiales, colocando cada cosa en su módulo.

Los datos se guardan en una carpeta de OneDrive, así que funciona en varios ordenadores. Si dos equipos editan a la vez, el programa fusiona los cambios. Incluye además una extensión para Claude Desktop: Claude puede consultar la agenda y las notas, o apuntar un examen con solo pedírselo.

## Capturas

| Semana | Notas por RA |
|---|---|
| ![Semana](docs/capturas/asistente-semana.webp) | ![Notas por RA](docs/capturas/asistente-notas.webp) |

*Las capturas usan datos de ejemplo.*

## Instalación

Necesitas [Node.js](https://nodejs.org) 18 o superior.

```bash
npm install
npm start          # abre el programa
npm run dist       # crea AsistenteSEA.exe portable para Windows
npm test           # pruebas de los cálculos y de la extensión
```

## Cómo se usa

1. **Arranca el programa.** El `.exe` es portable y no necesita instalación. La primera vez crea la carpeta «Asistente SEA» en el Escritorio (OneDrive).
2. **Revisa tu horario.** El horario semanal viene cargado; ajústalo si cambia. La agenda de hoy se monta sola a partir de él.
3. **Apunta tareas, entregas y exámenes.** En «Semana» escribe el título, elige tipo, módulo y fecha, y pulsa «Añadir». Para marcarlos como hechos, usa la casilla.
4. **Introduce tus notas.** En cada módulo, pestaña «Notas (RA)», añade los RA con su peso y, dentro de cada uno, las actividades con su peso y su nota. La media se calcula sola.
5. **Conecta el Aula Virtual.** Desde Ajustes se abre el Aula en una ventana propia. Entras como siempre y el programa lee cursos, tareas y notas.
6. **Usa Claude.** Instala la extensión desde «Abrir Claude» y pregunta en Claude Desktop, por ejemplo: «¿qué tengo esta semana?» o «apúntame el examen de CT el día 20».

## Qué hace

- Agenda diaria, vista semanal y calendario
- Horario semanal y apuntes mentales
- Tareas, entregas y exámenes con avisos
- Notas por RA con media ponderada por módulo
- Apuntes y adjuntos por módulo
- Lectura del Aula Virtual (Moodle)
- Sincronización por OneDrive con fusión de cambios
- Extensión para Claude Desktop (MCP) con 8 herramientas: ver agenda, pendientes, módulos, horario y apuntes; crear y editar elementos, y anotar

## Hecho con

Electron · Node.js · JavaScript · MCP · OneDrive
