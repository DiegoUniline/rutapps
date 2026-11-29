#!/usr/bin/env node
// Instintos: patrones aprendidos con nivel de confianza (memoria ligera, complemento de los incidentes).
// Datos en docs/instintos.json. Cada cambio exige una fuente verificable; misma entrada = mismo resultado.
// Uso:
//   node .claude/scripts/instintos.cjs agregar --patron "..." --cuando "..." --fuente "archivo:línea | D-XXX | commit"
//   node .claude/scripts/instintos.cjs reforzar I-001 --fuente "..."
//   node .claude/scripts/instintos.cjs contradecir I-001 --fuente "..."
//   node .claude/scripts/instintos.cjs promover I-001 --destino "skill:criterio-uniline | regla | escenario"
//   node .claude/scripts/instintos.cjs listar [--min 0.5] [--json]
'use strict';
const fs = require('fs');
const path = require('path');

const INICIAL = 0.3, SUBE = 0.2, BAJA = 0.3, TOPE = 0.95, ARCHIVAR = 0.1;
const PROMOVER = { confianza: 0.7, evidencias: 3 };

const r2 = n => Math.round(n * 100) / 100;
const hoy = () => process.env.INSTINTOS_FECHA || new Date().toISOString().slice(0, 10);

function archivoPorDefecto() {
  return path.join(process.env.CLAUDE_PROJECT_DIR || process.cwd(), 'docs', 'instintos.json');
}
function cargar(f) {
  if (!fs.existsSync(f)) return { version: 1, instintos: [] };
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (d.version !== 1 || !Array.isArray(d.instintos)) throw new Error('docs/instintos.json inválido');
  return d;
}
function guardar(f, d) {
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(d, null, 2) + '\n');
}
function buscar(d, id) {
  const i = d.instintos.find(x => x.id === id);
  if (!i) throw new Error(`No existe ${id}`);
  return i;
}
function exigir(v, nombre) {
  if (!v || !String(v).trim()) throw new Error(`Falta --${nombre}`);
  return String(v).trim();
}
function nuevaEvidencia(i, tipo, fuente) {
  if (i.evidencias.some(e => e.fuente === fuente)) throw new Error(`La fuente ya se usó en ${i.id}: no se cuenta dos veces`);
  i.evidencias.push({ tipo, fuente, fecha: hoy() });
}

const acciones = {
  agregar(d, a) {
    const patron = exigir(a.patron, 'patron'), cuando = exigir(a.cuando, 'cuando'), fuente = exigir(a.fuente, 'fuente');
    if (d.instintos.some(x => x.patron.toLowerCase() === patron.toLowerCase() && x.estado !== 'archivado'))
      throw new Error('Ya existe un instinto con ese patrón: usa reforzar');
    const n = d.instintos.length + 1;
    const i = { id: `I-${String(n).padStart(3, '0')}`, patron, cuando, confianza: INICIAL, estado: 'activo', creado: hoy(), evidencias: [] };
    nuevaEvidencia(i, '+', fuente);
    d.instintos.push(i);
    return `${i.id} creado (confianza ${i.confianza})`;
  },
  reforzar(d, a) {
    const i = buscar(d, exigir(a._[0], 'id'));
    if (i.estado !== 'activo') throw new Error(`${i.id} está ${i.estado}`);
    nuevaEvidencia(i, '+', exigir(a.fuente, 'fuente'));
    i.confianza = r2(Math.min(TOPE, i.confianza + SUBE));
    const listo = i.confianza >= PROMOVER.confianza && i.evidencias.filter(e => e.tipo === '+').length >= PROMOVER.evidencias;
    return `${i.id} → ${i.confianza}${listo ? ' · listo para promover (skill, regla o escenario)' : ''}`;
  },
  contradecir(d, a) {
    const i = buscar(d, exigir(a._[0], 'id'));
    nuevaEvidencia(i, '-', exigir(a.fuente, 'fuente'));
    i.confianza = r2(Math.max(0, i.confianza - BAJA));
    if (i.confianza < ARCHIVAR) i.estado = 'archivado';
    return `${i.id} → ${i.confianza} (${i.estado})`;
  },
  promover(d, a) {
    const i = buscar(d, exigir(a._[0], 'id'));
    const destino = exigir(a.destino, 'destino');
    const positivas = i.evidencias.filter(e => e.tipo === '+').length;
    if (i.estado !== 'activo' || i.confianza < PROMOVER.confianza || positivas < PROMOVER.evidencias)
      throw new Error(`${i.id} necesita confianza ≥ ${PROMOVER.confianza} y ${PROMOVER.evidencias} evidencias a favor (tiene ${i.confianza} y ${positivas})`);
    i.estado = 'promovido'; i.destino = destino; i.promovido = hoy();
    return `${i.id} promovido a ${destino}. Edita ese destino y cita ${i.id} como fuente.`;
  },
  listar(d, a) {
    const min = a.min ? Number(a.min) : 0;
    const l = d.instintos.filter(i => i.estado === 'activo' && i.confianza >= min).sort((x, y) => y.confianza - x.confianza);
    if (a.json) return JSON.stringify(l, null, 2);
    return l.length ? l.map(i => `${i.id} · ${i.confianza} · ${i.patron} — cuando: ${i.cuando}`).join('\n') : '(sin instintos activos)';
  },
};

function parsear(argv) {
  const a = { _: [] };
  for (let k = 0; k < argv.length; k++) {
    const t = argv[k];
    if (t.startsWith('--')) { const n = t.slice(2); const v = argv[k + 1]; if (v === undefined || v.startsWith('--')) a[n] = true; else { a[n] = v; k++; } }
    else a._.push(t);
  }
  return a;
}

function ejecutar(argv) {
  const [cmd, ...resto] = argv;
  const a = parsear(resto);
  if (!acciones[cmd]) throw new Error('Comandos: agregar | reforzar | contradecir | promover | listar');
  const f = a.archivo || archivoPorDefecto();
  const d = cargar(f);
  const msg = acciones[cmd](d, a);
  if (cmd !== 'listar') guardar(f, d);
  return msg;
}

if (require.main === module) {
  try { console.log(ejecutar(process.argv.slice(2))); }
  catch (e) { console.error('✖ ' + e.message); process.exit(1); }
}
module.exports = { ejecutar, cargar };
