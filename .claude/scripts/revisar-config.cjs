#!/usr/bin/env node
// Revisión de seguridad de la configuración de agentes: hooks, permisos, servidores MCP y secretos expuestos.
// Solo lee; no cambia nada. Sale con código 1 si hay hallazgos ALTA.
// Uso: node .claude/scripts/revisar-config.cjs [--raiz <proyecto>] [--json]
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SECRETOS = [
  [/sk-ant-[A-Za-z0-9_-]{20,}/, 'clave de Anthropic'],
  [/\bsk-[A-Za-z0-9]{32,}/, 'clave tipo sk-'],
  [/\bghp_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{30,}/, 'token de GitHub'],
  [/\bAKIA[0-9A-Z]{16}\b/, 'llave de AWS'],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, 'llave privada'],
  [/\beyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{60,}\.[A-Za-z0-9_-]{20,}/, 'JWT (¿service_role de Supabase?)'],
];
const RED = /\b(curl|wget|nc|ncat|scp|Invoke-WebRequest)\b|https?:\/\//i;

function revisar(raiz) {
  const h = [];
  const add = (sev, donde, que) => h.push({ severidad: sev, donde, hallazgo: que });
  const leerJSON = f => { try { return JSON.parse(fs.readFileSync(path.join(raiz, f), 'utf8')); } catch (e) { if (fs.existsSync(path.join(raiz, f))) add('ALTA', f, 'JSON inválido: Claude Code ignorará esta configuración'); return null; } };

  const ajustes = ['.claude/settings.json', '.claude/settings.local.json'].map(f => [f, leerJSON(f)]).filter(([, d]) => d);

  // Guardián registrado
  const registrados = ajustes.flatMap(([, d]) => Object.values(d.hooks || {}).flat().flatMap(g => (g.hooks || []).map(x => x.command || '')));
  if (!registrados.some(c => c.includes('guardian.cjs')))
    add('ALTA', '.claude/settings.json', 'El guardián no está registrado en PreToolUse: nada frena borrados ni cambios a producción');

  for (const [f, d] of ajustes) {
    // Hooks: archivo existente y sin red
    for (const [evento, grupos] of Object.entries(d.hooks || {})) {
      for (const g of grupos) for (const x of g.hooks || []) {
        const cmd = x.command || '';
        const m = cmd.match(/\$\{?CLAUDE_PROJECT_DIR\}?\/([^"'\s]+)/);
        if (m && !fs.existsSync(path.join(raiz, m[1]))) add('ALTA', f, `Hook ${evento} apunta a un archivo que no existe: ${m[1]}`);
        if (RED.test(cmd)) add('ALTA', f, `Hook ${evento} usa red (${cmd.slice(0, 80)}): posible fuga de datos`);
      }
    }
    // Permisos
    const p = d.permissions || {};
    if (p.defaultMode === 'bypassPermissions') add('ALTA', f, 'defaultMode bypassPermissions: se ejecuta todo sin preguntar');
    for (const regla of p.allow || []) {
      if (/^Bash(\(\*(:\*)?\))?$/.test(regla)) add('ALTA', f, `Permiso "${regla}": cualquier comando sin preguntar`);
      else if (/\b(rm|curl|wget|sudo|chmod)\b|--force|\bdb (reset|push)\b|\bdeploy\b/.test(regla)) add('MEDIA', f, `Permiso sin preguntar para algo riesgoso: "${regla}"`);
    }
    if (d.enableAllProjectMcpServers === true) add('MEDIA', f, 'enableAllProjectMcpServers: cualquier servidor MCP del repo se activa sin revisión');
  }

  // settings.local.json no debe subirse
  if (fs.existsSync(path.join(raiz, '.claude/settings.local.json'))) {
    try { execFileSync('git', ['check-ignore', '-q', '.claude/settings.local.json'], { cwd: raiz, stdio: 'ignore' }); }
    catch { add('MEDIA', '.gitignore', '.claude/settings.local.json no está ignorado: sus permisos personales se subirían al repo'); }
  }

  // MCP
  const mcp = leerJSON('.mcp.json');
  for (const [nombre, s] of Object.entries((mcp && mcp.mcpServers) || {})) {
    const args = s.args || [];
    if (s.command === 'npx') {
      const pkg = args.find(a => !a.startsWith('-'));
      if (pkg && !/@[\d^~]/.test(pkg.replace(/^@[^/]+\//, ''))) add('MEDIA', '.mcp.json', `${nombre}: paquete "${pkg}" sin versión fija; un cambio del autor entra sin revisión`);
    }
    for (const [k, v] of Object.entries(s.env || {}))
      if (/key|token|secret|password/i.test(k) && v && !/^\$\{?[A-Z_]+\}?$/.test(String(v))) add('ALTA', '.mcp.json', `${nombre}: ${k} escrito en texto plano; usa una variable de entorno`);
    if (s.url && /^http:\/\//.test(s.url) && !/localhost|127\.0\.0\.1/.test(s.url)) add('MEDIA', '.mcp.json', `${nombre}: conexión sin HTTPS (${s.url})`);
  }

  // Secretos en archivos de configuración
  const revisarSecretos = f => {
    const a = path.join(raiz, f);
    if (!fs.existsSync(a) || fs.statSync(a).size > 2e6) return;
    const t = fs.readFileSync(a, 'utf8');
    for (const [re, nombre] of SECRETOS) if (re.test(t)) add('ALTA', f, `Posible ${nombre} escrito en el archivo`);
  };
  for (const f of ['CLAUDE.md', '.mcp.json', '.claude/settings.json', '.claude/settings.local.json', '.claude/CLAUDE.md']) revisarSecretos(f);
  for (const dir of ['.claude/hooks', '.claude/scripts']) {
    const a = path.join(raiz, dir);
    if (fs.existsSync(a)) for (const f of fs.readdirSync(a)) revisarSecretos(`${dir}/${f}`);
  }
  const orden = { ALTA: 0, MEDIA: 1, BAJA: 2 };
  return h.sort((a, b) => orden[a.severidad] - orden[b.severidad]);
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const i = args.indexOf('--raiz');
  const raiz = path.resolve(i >= 0 ? args[i + 1] : (process.env.CLAUDE_PROJECT_DIR || process.cwd()));
  const h = revisar(raiz);
  if (args.includes('--json')) console.log(JSON.stringify(h, null, 2));
  else if (!h.length) console.log('✅ Sin hallazgos en hooks, permisos, MCP y secretos de configuración. (Revisión estática: no prueba que no haya otros riesgos.)');
  else { console.log('| Severidad | Dónde | Hallazgo |\n|---|---|---|'); for (const x of h) console.log(`| ${x.severidad} | ${x.donde} | ${x.hallazgo} |`); }
  process.exit(h.some(x => x.severidad === 'ALTA') ? 1 : 0);
}
module.exports = { revisar };
