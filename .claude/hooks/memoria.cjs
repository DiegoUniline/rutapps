#!/usr/bin/env node
// Stop: si hubo cambios de código más nuevos que la memoria del proyecto
// (docs/00-estado.md y docs/bitacora.md), pide actualizarla antes de cerrar.
// Bloquea UNA sola vez por turno (stop_hook_active evita el bucle). Recordatorio, no garantía.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

// Rutas que no cuentan como "código": memoria, configuración de agentes y artefactos.
const IGNORAR = /^(docs\/|\.claude\/|\.uniline\/|artifacts\/|node_modules\/|dist\/|build\/|\.github\/|CLAUDE\.md$|AGENTS\.md$|README\.md$)/;

function evaluar(input) {
  if (input.stop_hook_active) return null;
  const proyecto = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const docs = path.join(proyecto, 'docs');
  const memoria = ['00-estado.md', 'bitacora.md'].map(f => path.join(docs, f));
  if (!fs.existsSync(memoria[0])) return null; // proyecto sin método Uniline
  let salida;
  try {
    salida = execFileSync('git', ['status', '--porcelain', '-uall'], { cwd: proyecto, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; }
  const cambiados = salida.split('\n').filter(Boolean)
    .map(l => l.slice(3).replace(/^"|"$/g, '').split(' -> ').pop())
    .filter(f => !IGNORAR.test(f));
  if (!cambiados.length) return null;
  // El mapa de impacto se rehace solo (sin IA) si el código cambió después de la última vez.
  try { require(path.join(__dirname, '..', 'scripts', 'mapa.cjs')).cargar(proyecto); } catch {}
  const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } };
  const ultimoCodigo = Math.max(...cambiados.map(f => mtime(path.join(proyecto, f))));
  const ultimaMemoria = Math.max(...memoria.map(mtime));
  if (ultimaMemoria >= ultimoCodigo) return null;
  const lista = cambiados.slice(0, 5).join(', ') + (cambiados.length > 5 ? ` y ${cambiados.length - 5} más` : '');
  return {
    decision: 'block',
    reason: `🧠 Memoria Uniline: hay cambios sin reflejar en docs/00-estado.md ni docs/bitacora.md (${lista}). ` +
      'Si el cambio quedó verificado, actualiza ambos ahora con evidencia (sin inventar). ' +
      'Si fue trivial o aún no está verificado, dilo en una línea y termina.',
  };
}

if (require.main === module) {
  let raw = '';
  process.stdin.on('data', d => (raw += d));
  process.stdin.on('end', () => {
    let input = {};
    try { input = JSON.parse(raw || '{}'); } catch { return; }
    const r = evaluar(input);
    if (r) process.stdout.write(JSON.stringify(r));
  });
}

module.exports = { evaluar };
