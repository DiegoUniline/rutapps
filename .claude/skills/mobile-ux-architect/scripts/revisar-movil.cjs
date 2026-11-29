#!/usr/bin/env node
// Detector de antipatrones móviles (indicios, no aprobación).
// Uso: node .claude/skills/mobile-ux-architect/scripts/revisar-movil.cjs [carpeta] [--json]
'use strict';
const fs = require('fs');
const path = require('path');

const raiz = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || process.cwd());
const comoJson = process.argv.includes('--json');
const EXT = new Set(['.html', '.htm', '.css', '.scss', '.tsx', '.jsx', '.ts', '.js', '.gs', '.vue', '.svelte']);
const OMITIR = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'coverage', '.claude', '.uniline', '.uniline-upstream', 'calidad', 'docs']);

const REGLAS = [
  { id: 'R1-zoom-bloqueado', sev: 'alta', re: /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*1(\.0)?\b/i,
    msg: 'Viewport bloquea zoom (WCAG 1.4.4). Quitar maximum-scale/user-scalable y aplicar R2.' },
  { id: 'R4-100vh', sev: 'media', re: /(?<![\w-])100vh(?!.*dvh)|\bh-screen\b|\bmin-h-screen\b/,
    msg: '100vh/h-screen sin dvh: usar 100dvh / min-h-dvh (R4).' },
  { id: 'R2-input-texto-chico', sev: 'alta',
    re: /<(Input|input|Textarea|textarea|SelectTrigger|select)\b[^>]*className="([^"]*)"/,
    chequeoMatch: m => /(^|\s)text-(xs|sm|\[1[0-5]px\])(\s|$)/.test(m[2]) && !/(^|\s)text-(base|lg|\[1[6-9]px\])(\s|$)/.test(m[2]),
    msg: 'Campo editable con texto < 16px en móvil: iOS hace zoom. Usar text-base md:text-sm (R2).' },
  { id: 'R2-css-input-chico', sev: 'media', re: /(input|select|textarea)[^{]*\{[^}]*font-size\s*:\s*(1[0-5]px|0?\.[0-9]+rem|0?\.[0-9]+em)/i,
    msg: 'CSS de campo con font-size < 16px (R2).' },
  { id: 'R8-number-importe', sev: 'media', re: /type=["']number["'][^>]*(precio|importe|monto|total|amount|price|costo)|(precio|importe|monto|total|amount|price|costo)[^>]*type=["']number["']/i,
    msg: 'type="number" en importe: usar type="text" inputMode="decimal" (R8).' },
  { id: 'R3-fixed-bottom-sin-safe-area', sev: 'media', re: /(fixed[^"'\n]*bottom-0|position:\s*fixed[^}]*bottom:\s*0)/,
    chequeoLinea: l => !/safe-area-inset-bottom|--sa-bottom/.test(l),
    msg: 'Barra fija abajo sin safe-area-inset-bottom en la misma línea/regla (R3). Verificar.' },
  { id: 'R5-ancho-fijo', sev: 'baja', re: /\bmin-w-\[(\d{3,})px\]|min-width\s*:\s*(\d{3,})px/,
    chequeoMatch: m => Number(m[1] || m[2]) > 320,
    msg: 'min-width fijo > 320px puede ampliar la página (R5). Confirmar que está dentro de overflow-x-auto.' },
];

const GLOBAL = [
  { id: 'R1-sin-viewport-fit', sev: 'media', test: t => /name=["']viewport["']|addMetaTag\(\s*['"]viewport/.test(t) && !/viewport-fit\s*=\s*cover/.test(t),
    msg: 'Meta viewport sin viewport-fit=cover: env(safe-area-inset-*) vale 0 (R1/R3).' },
  { id: 'R1-apps-script-sin-viewport', sev: 'alta', test: (t, f) => /\.gs$/.test(f) && /HtmlService\.create/.test(t) && !/addMetaTag\(\s*['"]viewport/.test(t),
    msg: 'HtmlService sin addMetaTag("viewport"): la web app se ve en escala de escritorio en el celular (R1).' },
];

function recorrer(dir, out) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (OMITIR.has(e.name) || (e.isDirectory() && e.name.startsWith('.'))) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) recorrer(p, out);
    else if (EXT.has(path.extname(e.name))) out.push(p);
  }
  return out;
}

const hallazgos = [];
for (const f of recorrer(raiz, [])) {
  let t; try { t = fs.readFileSync(f, 'utf8'); } catch { continue; }
  if (t.length > 2_000_000) continue;
  const rel = path.relative(raiz, f);
  t.split(/\r?\n/).forEach((linea, i) => {
    for (const r of REGLAS) {
      const m = linea.match(r.re);
      if (!m) continue;
      if (r.chequeoLinea && !r.chequeoLinea(linea)) continue;
      if (r.chequeoMatch && !r.chequeoMatch(m)) continue;
      hallazgos.push({ archivo: rel, linea: i + 1, regla: r.id, severidad: r.sev, mensaje: r.msg, codigo: linea.trim().slice(0, 160) });
    }
  });
  for (const g of GLOBAL) if (g.test(t, f)) hallazgos.push({ archivo: rel, linea: 0, regla: g.id, severidad: g.sev, mensaje: g.msg, codigo: '' });
}

const orden = { alta: 0, media: 1, baja: 2 };
hallazgos.sort((a, b) => orden[a.severidad] - orden[b.severidad] || a.archivo.localeCompare(b.archivo) || a.linea - b.linea);

if (comoJson) { console.log(JSON.stringify({ raiz, total: hallazgos.length, hallazgos }, null, 2)); }
else if (!hallazgos.length) {
  console.log('Sin indicios detectados por el script. Esto NO aprueba la UX móvil: falta verificación visual (checklist de reglas-implementacion.md).');
} else {
  for (const h of hallazgos) console.log(`[${h.severidad.toUpperCase()}] ${h.regla}  ${h.archivo}${h.linea ? ':' + h.linea : ''}\n   ${h.mensaje}${h.codigo ? '\n   > ' + h.codigo : ''}`);
  const c = s => hallazgos.filter(h => h.severidad === s).length;
  console.log(`\nTotal: ${hallazgos.length} (alta ${c('alta')}, media ${c('media')}, baja ${c('baja')}). Son indicios: confirmar cada uno antes de corregir.`);
}
process.exitCode = hallazgos.some(h => h.severidad === 'alta') ? 1 : 0;
