#!/usr/bin/env node
// Mapa de impacto: el "cerebro chico" del proyecto. Lee el código SIN IA (tablas, funciones SQL, RPC,
// Edge Functions, triggers, imports) y las secciones de docs/modulos/, y responde qué se afecta y qué
// sección exacta leer. docs/contexto/mapa.md (pequeño) se versiona; el detalle va a .claude/cache/.
// Uso:
//   node .claude/scripts/mapa.cjs generar
//   node .claude/scripts/mapa.cjs impacto <archivo|tabla|función|edge-function|módulo> [--risk high] [--json]
//   node .claude/scripts/mapa.cjs secciones <módulo>
'use strict';
const fs = require('fs');
const path = require('path');

const tok = n => Math.round(n / 3.5);
const CODIGO = ['src', 'app/src', 'supabase/functions'];
const EXT = /\.(ts|tsx|js|jsx|mjs|cjs|gs)$/;
const SALTAR = /(^|\/)(node_modules|dist|build|\.next|\.output|coverage)(\/|$)|routeTree\.gen\.ts$|\.d\.ts$/;
const raizDe = r => path.resolve(r || process.env.CLAUDE_PROJECT_DIR || process.cwd());
const rel = (raiz, f) => path.relative(raiz, f).split(path.sep).join('/');
const cacheDe = raiz => path.join(raiz, '.claude', 'cache', 'mapa.json');

function recorrer(dir, filtro, out = []) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (SALTAR.test(p)) continue;
    if (e.isDirectory()) recorrer(p, filtro, out);
    else if (e.isFile() && filtro(p)) out.push(p);
  }
  return out;
}
function fuentes(raiz) {
  const codigo = CODIGO.flatMap(d => recorrer(path.join(raiz, d), p => EXT.test(p)));
  const sql = recorrer(path.join(raiz, 'supabase', 'migrations'), p => p.endsWith('.sql')).sort();
  const docs = recorrer(path.join(raiz, 'docs', 'modulos'), p => p.endsWith('.md') && !/README\.md$/i.test(p)).sort();
  if (fs.existsSync(path.join(raiz, 'docs', 'decisiones.md'))) docs.push(path.join(raiz, 'docs', 'decisiones.md'));
  return { codigo, sql, docs };
}
const mtimeMax = fs_ => Math.max(0, ...fs_.map(f => { try { return fs.statSync(f).mtimeMs; } catch { return 0; } }));

// Divide SQL en sentencias respetando $tag$…$tag$ y comillas simples.
function sentencias(sql) {
  const out = []; let ini = 0, i = 0, tag = null, comilla = false;
  while (i < sql.length) {
    if (tag) { if (sql.startsWith(tag, i)) { i += tag.length; tag = null; continue; } i++; continue; }
    const c = sql[i];
    if (comilla) { if (c === "'") comilla = false; i++; continue; }
    if (c === "'") { comilla = true; i++; continue; }
    if (c === '-' && sql[i + 1] === '-') { const f = sql.indexOf('\n', i); i = f < 0 ? sql.length : f; continue; }
    if (c === '$') { const m = sql.slice(i).match(/^\$[A-Za-z_]*\$/); if (m) { tag = m[0]; i += tag.length; continue; } }
    if (c === ';') { out.push(sql.slice(ini, i)); ini = i + 1; }
    i++;
  }
  out.push(sql.slice(ini));
  return out;
}

function area(r) {
  let m;
  if ((m = r.match(/^(?:app\/)?src\/routes\/([^/]+)/))) return 'ruta:' + m[1].split(/[.$]/)[0].replace(/^_+/, '') || 'ruta:index';
  if ((m = r.match(/^(?:app\/)?src\/(components|lib|hooks|integrations)\/([^/]+)\//))) return m[2];
  if ((m = r.match(/^(?:app\/)?src\/(?:lib|hooks)\/([^/]+)$/))) return m[1].replace(/(\.test|\.spec)?\.\w+$/, '');
  if ((m = r.match(/^supabase\/functions\/_shared\/([^/]+)/))) return 'shared:' + m[1].replace(/\.\w+$/, '');
  if ((m = r.match(/^supabase\/functions\/([^/]+)/))) return 'fn:' + m[1];
  return r.split('/').slice(0, -1).join('/') || r;
}

function generar(r) {
  const raiz = raizDe(r);
  const { codigo, sql, docs } = fuentes(raiz);
  const edge = new Set(fs.existsSync(path.join(raiz, 'supabase/functions'))
    ? fs.readdirSync(path.join(raiz, 'supabase/functions'), { withFileTypes: true }).filter(d => d.isDirectory() && !d.name.startsWith('_')).map(d => d.name) : []);
  // --- SQL: tablas, funciones (última definición gana), triggers
  const tablas = new Set(), funciones = {}, triggers = {};
  for (const f of sql) for (const s of sentencias(fs.readFileSync(f, 'utf8'))) {
    let m;
    if ((m = s.match(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?\w+"?\.)?"?(\w+)"?/i))) tablas.add(m[1]);
    else if ((m = s.match(/create\s+(?:or\s+replace\s+)?function\s+(?:"?\w+"?\.)?"?(\w+)"?\s*\(/i))) funciones[m[1]] = { cuerpo: s, archivo: rel(raiz, f) };
    else if ((m = s.match(/create\s+(?:or\s+replace\s+)?(?:constraint\s+)?trigger\s+"?(\w+)"?[\s\S]*?\bon\s+(?:"?\w+"?\.)?"?(\w+)"?[\s\S]*?execute\s+(?:function|procedure)\s+(?:"?\w+"?\.)?"?(\w+)"?/i)))
      triggers[m[1]] = { tabla: m[2], funcion: m[3] };
  }
  const palabra = (t, n) => new RegExp(`\\b${n}\\b`).test(t);
  const fnTablas = {};
  for (const [n, d] of Object.entries(funciones)) fnTablas[n] = [...tablas].filter(t => palabra(d.cuerpo, t)).sort();
  // --- Código: recursos e imports
  const archivos = {};
  const resolver = (desde, spec) => {
    let base;
    if (spec.startsWith('@/')) base = ['src', 'app/src'].map(d => path.join(raiz, d, spec.slice(2))).find(p => fs.existsSync(path.dirname(p)));
    else if (spec.startsWith('.')) base = path.resolve(path.dirname(desde), spec);
    if (!base) return null;
    for (const s of ['', '.ts', '.tsx', '.js', '.jsx', '/index.ts', '/index.tsx', '/index.js']) if (fs.existsSync(base + s) && fs.statSync(base + s).isFile()) return rel(raiz, base + s);
    return null;
  };
  for (const f of codigo) {
    let t; try { if (fs.statSync(f).size > 1e6) continue; t = fs.readFileSync(f, 'utf8'); } catch { continue; }
    const r_ = rel(raiz, f), u = { tablas: new Set(), rpc: new Set(), edge: new Set(), importa: new Set() };
    for (const m of t.matchAll(/\bfrom\(\s*['"`](\w+)['"`]\s*\)/g)) u.tablas.add(m[1]);
    for (const m of t.matchAll(/\brpc\(\s*['"`](\w+)['"`]/g)) u.rpc.add(m[1]);
    for (const m of t.matchAll(/(?:invoke\w*\(\s*['"`]|functions\/v1\/)([a-z0-9][\w-]*)/g)) if (edge.has(m[1])) u.edge.add(m[1]);
    for (const m of t.matchAll(/(?:from\s*|import\(\s*)['"`]([@.][^'"`]+)['"`]/g)) { const d = resolver(f, m[1]); if (d) u.importa.add(d); }
    archivos[r_] = { area: area(r_), tablas: [...u.tablas].sort(), rpc: [...u.rpc].sort(), edge: [...u.edge].sort(), importa: [...u.importa].sort() };
  }
  // --- Docs: secciones y recursos citados entre `backticks`
  const GENERICOS = new Set(['index', 'types', 'utils', 'helpers', 'constants', 'config', 'client', 'main', 'app', 'test']);
  const base = f => path.basename(f).replace(/(\.test|\.spec)?\.\w+$/, '');
  const conocidos = new Set([...tablas, ...Object.keys(funciones), ...edge, ...Object.values(archivos).flatMap(a => [...a.tablas, ...a.rpc]),
    ...Object.keys(archivos).map(base).filter(b => b.length >= 5 && !GENERICOS.has(b))]);
  const modulos = {};
  for (const f of docs) {
    const lineas = fs.readFileSync(f, 'utf8').split('\n'), id = path.basename(f, '.md'), secciones = [];
    let actual = null;
    lineas.forEach((l, i) => {
      const h = l.match(/^(#{1,3})\s+(.*)/);
      if (h) { if (actual) secciones.push(actual); actual = { titulo: h[2].trim(), desde: i + 1, hasta: i + 1, chars: 0, recursos: {} }; }
      if (!actual) actual = { titulo: '(inicio)', desde: 1, hasta: 1, chars: 0, recursos: {} };
      actual.hasta = i + 1; actual.chars += l.length + 1;
      for (const m of l.matchAll(/`([^`]+)`/g)) for (const n of m[1].match(/[A-Za-z_][\w-]*/g) || []) if (conocidos.has(n)) actual.recursos[n] = (actual.recursos[n] || 0) + 1;
    });
    if (actual) secciones.push(actual);
    const total = {}; for (const s of secciones) for (const [n, c] of Object.entries(s.recursos)) total[n] = (total[n] || 0) + c;
    modulos[id] = { doc: rel(raiz, f), chars: lineas.join('\n').length, secciones, recursos: total };
  }
  const mapa = { version: 1, generado: Math.round(mtimeMax([...codigo, ...sql, ...docs])), tablas: [...tablas].sort(), funciones: Object.fromEntries(Object.keys(funciones).sort().map(n => [n, { archivo: funciones[n].archivo, tablas: fnTablas[n] }])), triggers, edge: [...edge].sort(), archivos, modulos };
  fs.mkdirSync(path.dirname(cacheDe(raiz)), { recursive: true });
  fs.writeFileSync(path.join(path.dirname(cacheDe(raiz)), '.gitignore'), '*\n');
  fs.writeFileSync(cacheDe(raiz), JSON.stringify(mapa));
  const md = resumen(mapa);
  fs.mkdirSync(path.join(raiz, 'docs', 'contexto'), { recursive: true });
  const dest = path.join(raiz, 'docs', 'contexto', 'mapa.md');
  if (!fs.existsSync(dest) || fs.readFileSync(dest, 'utf8') !== md) fs.writeFileSync(dest, md);
  return { mapa, md };
}

function usos(mapa) {
  const u = {};
  const add = (n, f) => { (u[n] = u[n] || new Set()).add(f); };
  for (const [f, a] of Object.entries(mapa.archivos)) [...a.tablas, ...a.rpc, ...a.edge].forEach(n => add(n, f));
  return u;
}
function resumen(mapa) {
  const u = usos(mapa), top = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, n).map(x => x[0]);
  const L = ['# Mapa de impacto (generado por `.claude/scripts/mapa.cjs`; no editar)', '',
    'Antes de cambiar algo: `node .claude/scripts/mapa.cjs impacto <archivo|tabla|función|módulo>` → qué se afecta y qué SECCIÓN leer (no el documento completo).', '',
    `Código: ${Object.keys(mapa.archivos).length} archivos · ${mapa.tablas.length} tablas · ${Object.keys(mapa.funciones).length} funciones SQL · ${Object.keys(mapa.triggers).length} triggers · ${mapa.edge.length} Edge Functions`, ''];
  if (Object.keys(mapa.modulos).length) {
    L.push('## Módulos documentados');
    for (const [id, m] of Object.entries(mapa.modulos)) L.push(`- **${id}** (≈${tok(m.chars)} tokens, ${m.secciones.length} secciones): ${top(m.recursos, 6).join(', ') || '—'}`);
    L.push('');
  }
  const compartidos = Object.entries(u).map(([n, s]) => [n, s.size, new Set([...s].map(f => mapa.archivos[f].area)).size]).sort((a, b) => b[2] - a[2] || b[1] - a[1]).slice(0, 12);
  L.push('## Lo más compartido (cambiarlo = alto impacto)');
  for (const [n, archivos, areas] of compartidos) L.push(`- ${n}: ${archivos} archivos en ${areas} áreas`);
  const documentados = new Set(Object.values(mapa.modulos).flatMap(m => Object.keys(m.recursos)));
  const sinDoc = compartidos.filter(([n]) => !documentados.has(n)).map(([n]) => n);
  if (sinDoc.length) L.push('', `⚠️ Muy usados y sin sección en docs/modulos: ${sinDoc.join(', ')}`);
  return L.join('\n') + '\n';
}

function cargar(r) {
  const raiz = raizDe(r), c = cacheDe(raiz);
  const { codigo, sql, docs } = fuentes(raiz);
  try { const m = JSON.parse(fs.readFileSync(c, 'utf8')); if (m.version === 1 && m.generado >= Math.round(mtimeMax([...codigo, ...sql, ...docs]))) return m; } catch {}
  return generar(raiz).mapa; // faltaba o estaba viejo: se rehace solo
}

function impacto(r, q, riesgo = 'normal') {
  const mapa = cargar(r), u = usos(mapa), out = { consulta: q, tipo: null, afecta: {}, leer: [] };
  const maxSec = riesgo === 'high' ? 12 : 6;
  let recursos = [];
  const qn = q.replace(/^\.\//, '');
  if (mapa.archivos[qn]) {
    const a = mapa.archivos[qn]; out.tipo = 'archivo';
    const propios = [...a.tablas, ...a.rpc, ...a.edge];
    const loImportan = Object.keys(mapa.archivos).filter(f => mapa.archivos[f].importa.includes(qn)).sort();
    const frec = {};
    loImportan.forEach(f => { const x = mapa.archivos[f]; [...x.tablas, ...x.rpc, ...x.edge].forEach(n => { frec[n] = (frec[n] || 0) + 1; }); });
    const vecinos = Object.keys(frec).filter(n => !propios.includes(n)).sort((x, y) => frec[y] - frec[x]).slice(0, 5);
    recursos = [path.basename(qn).replace(/(\.test|\.spec)?\.\w+$/, ''), ...propios, ...vecinos];
    out.afecta = { area: a.area, usa: propios, viaQuienLoImporta: vecinos, importa: a.importa.length, loImportan };
  } else if (mapa.modulos[q] && !mapa.tablas.includes(q) && !mapa.funciones[q] && !mapa.edge.includes(q) && !Object.values(mapa.archivos).some(a => a.tablas.includes(q))) {
    out.tipo = 'módulo'; const m = mapa.modulos[q];
    out.afecta = { doc: m.doc, recursos: Object.keys(m.recursos).sort((a, b) => m.recursos[b] - m.recursos[a]).slice(0, 15) };
    out.secciones = m.secciones.map(s => `${m.doc}:${s.desde}-${s.hasta} §${s.titulo} (≈${tok(s.chars)})`);
    return out;
  } else {
    out.tipo = mapa.tablas.includes(q) || Object.values(mapa.archivos).some(a => a.tablas.includes(q)) ? 'tabla' : mapa.funciones[q] ? 'función SQL' : mapa.edge.includes(q) ? 'edge function' : null;
    if (!out.tipo) {
      const cand = [...new Set([...mapa.tablas, ...Object.keys(mapa.funciones), ...mapa.edge, ...Object.keys(mapa.modulos)])].filter(n => n.includes(q)).slice(0, 15);
      return { consulta: q, tipo: null, sugerencias: cand, aviso: 'No está en el mapa: busca en código antes de concluir que no existe.' };
    }
    recursos = [q];
    const archivos = [...(u[q] || [])].sort();
    const porArea = {}; archivos.forEach(f => { const a = mapa.archivos[f].area; porArea[a] = (porArea[a] || 0) + 1; });
    out.afecta = { archivos: archivos.length, areas: porArea, ejemplos: archivos.slice(0, 8) };
    if (out.tipo === 'tabla') {
      out.afecta.funcionesSQL = Object.entries(mapa.funciones).filter(([, f]) => f.tablas.includes(q)).map(([n]) => n);
      out.afecta.triggers = Object.entries(mapa.triggers).filter(([, t]) => t.tabla === q).map(([n, t]) => `${n} → ${t.funcion}`);
      if (riesgo === 'high') recursos.push(...out.afecta.funcionesSQL);
    }
    if (out.tipo === 'función SQL') { out.afecta.tablas = mapa.funciones[q].tablas; out.afecta.definida = mapa.funciones[q].archivo; out.afecta.triggers = Object.entries(mapa.triggers).filter(([, t]) => t.funcion === q).map(([n, t]) => `${n} en ${t.tabla}`); }
  }
  // Secciones a leer: las que citan esos recursos, ordenadas por menciones
  const secs = [];
  for (const m of Object.values(mapa.modulos)) for (const s of m.secciones) {
    const enTitulo = recursos.some(n => new RegExp(`\\b${n}\\b`).test(s.titulo)) ? 20 : 0;
    const puntos = enTitulo + recursos.reduce((p, n) => p + (s.recursos[n] || 0) * (n === recursos[0] ? 3 : 1), 0);
    if (puntos) secs.push({ ref: `${m.doc}:${s.desde}-${s.hasta}`, titulo: s.titulo, tokens: tok(s.chars), puntos, modulo: m.doc });
  }
  secs.sort((a, b) => b.puntos - a.puntos || a.tokens - b.tokens);
  out.leer = secs.slice(0, maxSec);
  out.modulos = [...new Set(secs.map(s => s.modulo))];
  out.tokensSugeridos = out.leer.reduce((s, x) => s + x.tokens, 0);
  out.tokensModulosCompletos = out.modulos.reduce((s, d) => s + tok(Object.values(mapa.modulos).find(m => m.doc === d).chars), 0);
  if (!out.leer.length) out.aviso = 'Ninguna sección de docs/modulos lo cita: revisa el código listado y documenta lo que confirmes.';
  return out;
}

function imprimir(o) {
  if (!o.tipo) { console.log(`No encontré «${o.consulta}». ${o.aviso}${o.sugerencias && o.sugerencias.length ? '\n¿Quisiste decir?: ' + o.sugerencias.join(', ') : ''}`); return; }
  console.log(`${o.tipo.toUpperCase()} ${o.consulta}`);
  const a = o.afecta;
  if (o.tipo === 'módulo') { console.log(`Recursos: ${a.recursos.join(', ')}\nSecciones (lee solo la que necesites):`); o.secciones.forEach(s => console.log('- ' + s)); return; }
  if (a.area) console.log(`Área: ${a.area} · usa: ${a.usa.join(', ') || '—'}${a.viaQuienLoImporta.length ? ' · sus importadores usan: ' + a.viaQuienLoImporta.join(', ') : ''}\nLo importan ${a.loImportan.length}: ${a.loImportan.slice(0, 8).join(', ')}${a.loImportan.length > 8 ? '…' : ''}`);
  if (a.archivos !== undefined) console.log(`Código: ${a.archivos} archivos · áreas: ${Object.entries(a.areas).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k}(${v})`).join(', ')}`);
  const corta = (l, n) => l.slice(0, n).join(', ') + (l.length > n ? ` y ${l.length - n} más (--json para todas)` : '');
  if (a.funcionesSQL && a.funcionesSQL.length) console.log(`Funciones SQL que la tocan (${a.funcionesSQL.length}): ${corta(a.funcionesSQL, 12)}`);
  if (a.tablas) console.log(`Tablas que toca: ${a.tablas.join(', ') || '—'} · definida en ${a.definida}`);
  if (a.triggers && a.triggers.length) console.log(`Triggers (${a.triggers.length}): ${corta(a.triggers, 8)}`);
  if (o.leer.length) { console.log('LEER (solo estas secciones, con Read offset/limit):'); o.leer.forEach(s => console.log(`- ${s.ref} §${s.titulo} (≈${s.tokens} tokens)`)); console.log(`Total ≈${o.tokensSugeridos} tokens · módulos completos serían ≈${o.tokensModulosCompletos}`); }
  if (o.aviso) console.log('⚠️ ' + o.aviso);
}

if (require.main === module) {
  const [cmd, q, ...resto] = process.argv.slice(2);
  const i = resto.indexOf('--raiz'), raiz = i >= 0 ? resto[i + 1] : undefined;
  const riesgo = resto.includes('--risk') ? resto[resto.indexOf('--risk') + 1] : 'normal';
  try {
    if (cmd === 'generar') { const t0 = Date.now(); const { mapa, md } = generar(q && !q.startsWith('--') ? q : raiz); console.log(`mapa.md ≈${tok(md.length)} tokens · ${Object.keys(mapa.archivos).length} archivos · ${Object.keys(mapa.modulos).length} módulos documentados · ${Date.now() - t0} ms`); }
    else if (cmd === 'impacto' && q) { const o = impacto(raiz, q, riesgo); resto.includes('--json') ? console.log(JSON.stringify(o, null, 2)) : imprimir(o); }
    else if (cmd === 'secciones' && q) imprimir(impacto(raiz, q));
    else { console.log('Uso: mapa.cjs generar | impacto <archivo|tabla|función|módulo> [--risk high] [--json] | secciones <módulo>'); process.exitCode = 2; }
  } catch (e) { console.error('✖ ' + e.message); process.exitCode = 1; }
}
module.exports = { generar, impacto, cargar, sentencias };
