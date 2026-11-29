#!/usr/bin/env node
// Presupuesto de contexto: cuánto texto entra SIEMPRE (CLAUDE.md, hooks, catálogo de skills y agentes)
// y cuánto pesa cada skill al cargarse. Tokens ≈ caracteres / 3.5 (estimado, no medición del modelo).
// Uso: node .claude/scripts/presupuesto.cjs [--raiz <proyecto>] [--json]
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const tok = n => Math.round(n / 3.5);
const leer = f => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const frontmatter = t => (t.match(/^---\n([\s\S]*?)\n---/) || [, ''])[1];
const campo = (fm, k) => { const m = fm.match(new RegExp(`^${k}:\\s*(.*)$`, 'm')); return m ? m[1].trim() : ''; };

function correrHook(raiz, archivo) {
  const f = path.join(raiz, '.claude', 'hooks', archivo);
  if (!fs.existsSync(f)) return '';
  try {
    return execFileSync(process.execPath, [f], { cwd: raiz, input: '{}', encoding: 'utf8', timeout: 10000, env: { ...process.env, CLAUDE_PROJECT_DIR: raiz } });
  } catch { return ''; }
}

function medir(raiz) {
  const siempre = [];
  for (const f of ['CLAUDE.md', '.claude/CLAUDE.md']) {
    const t = leer(path.join(raiz, f));
    if (t) siempre.push({ fuente: f, cuando: 'cada sesión', chars: t.length });
  }
  const ses = correrHook(raiz, 'sesion.cjs');
  if (ses) siempre.push({ fuente: 'hook sesion.cjs', cuando: 'cada sesión', chars: ses.length });
  const rec = correrHook(raiz, 'recordatorio.cjs');
  if (rec) siempre.push({ fuente: 'hook recordatorio.cjs', cuando: 'CADA mensaje', chars: rec.length });

  const skills = [];
  const dirS = path.join(raiz, '.claude', 'skills');
  for (const d of fs.existsSync(dirS) ? fs.readdirSync(dirS).sort() : []) {
    const t = leer(path.join(dirS, d, 'SKILL.md'));
    if (!t) continue;
    const fm = frontmatter(t);
    skills.push({ skill: d, catalogo: (campo(fm, 'name') + campo(fm, 'description')).length, cuerpo: t.length, lineas: t.split('\n').length });
  }
  const dirA = path.join(raiz, '.claude', 'agents');
  let agentes = 0;
  for (const f of fs.existsSync(dirA) ? fs.readdirSync(dirA) : []) agentes += campo(frontmatter(leer(path.join(dirA, f))), 'description').length;

  const catalogo = skills.reduce((s, x) => s + x.catalogo, 0);
  siempre.push({ fuente: `catálogo de ${skills.length} skills (nombre + descripción)`, cuando: 'cada sesión', chars: catalogo });
  if (agentes) siempre.push({ fuente: 'catálogo de agentes', cuando: 'cada sesión', chars: agentes });

  const total = siempre.filter(x => x.cuando === 'cada sesión').reduce((s, x) => s + x.chars, 0);
  const avisos = [];
  if (rec && rec.length > 2500) avisos.push(`recordatorio.cjs agrega ≈${tok(rec.length)} tokens en CADA mensaje: recórtalo.`);
  for (const s of skills) {
    if (s.catalogo > 1024) avisos.push(`${s.skill}: descripción de ${s.catalogo} caracteres (se paga en cada sesión).`);
    if (s.lineas > 500) avisos.push(`${s.skill}: SKILL.md de ${s.lineas} líneas; mueve detalle a references/.`);
  }
  return { raiz, siempre, total, totalTokens: tok(total), porMensaje: rec.length, porMensajeTokens: tok(rec.length),
    masPesadas: [...skills].sort((a, b) => b.cuerpo - a.cuerpo).slice(0, 10), avisos };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--raiz');
  const raiz = path.resolve(i >= 0 ? args[i + 1] : (process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  const r = medir(raiz);
  if (args.includes('--json')) { console.log(JSON.stringify(r, null, 2)); process.exit(0); }
  console.log(`Presupuesto de contexto · ${raiz}\n(tokens ≈ caracteres/3.5: estimado, no medición del modelo)\n`);
  console.log('| Fuente | Cuándo | ≈ tokens |\n|---|---|---|');
  for (const x of r.siempre) console.log(`| ${x.fuente} | ${x.cuando} | ${tok(x.chars)} |`);
  console.log(`\nAl iniciar sesión: ≈${r.totalTokens} tokens · en cada mensaje: ≈${r.porMensajeTokens} tokens`);
  console.log('\nSkills más pesadas al cargarse:');
  for (const s of r.masPesadas) console.log(`- ${s.skill}: ≈${tok(s.cuerpo)} tokens (${s.lineas} líneas)`);
  console.log(r.avisos.length ? '\n⚠️ Revisar:\n- ' + r.avisos.join('\n- ') : '\nSin avisos.');
}
module.exports = { medir };
