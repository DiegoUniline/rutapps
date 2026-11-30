#!/usr/bin/env node
// Color UX: mide y genera paletas con contraste GARANTIZADO (WCAG 2.x), sin IA.
//   revisar  [--raiz <proyecto>] [--json]   lee variables CSS (:root y modo oscuro) y mide cada par texto/fondo
//   generar  --marca <#hex> [--acento <#hex>] [--css] [--json]   paleta completa claro/oscuro desde la marca
// Formatos aceptados: #hex, rgb(), hsl(), oklch() y el triplete de shadcn «H S% L%».
'use strict';
const fs = require('fs');
const path = require('path');

// ---------- conversión de color ----------
const clamp01 = x => Math.min(1, Math.max(0, x));
const lin = c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const delin = c => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function hexARgb(h) {
  h = h.replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.slice(0, 3).split('').map(c => c + c).join('');
  return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
}
const rgbAHex = rgb => '#' + rgb.map(c => Math.round(clamp01(c) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();
function hslARgb(h, s, l) {
  s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l);
  return [0, 8, 4].map(n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)));
}
function rgbAOklch([r, g, b]) {
  [r, g, b] = [r, g, b].map(lin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return [L, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}
function oklchARgbCrudo(L, C, H) {
  const A = C * Math.cos((H * Math.PI) / 180), B = C * Math.sin((H * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.2914855480 * B) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
}
// Dentro de sRGB: si se sale, baja el croma (conserva tono y luz).
function oklchARgb(L, C, H) {
  const dentro = rgb => rgb.every(c => c >= -1e-4 && c <= 1 + 1e-4);
  let rgb = oklchARgbCrudo(L, C, H);
  if (!dentro(rgb)) {
    let lo = 0, hi = C;
    for (let i = 0; i < 25; i++) { const mid = (lo + hi) / 2; if (dentro(oklchARgbCrudo(L, mid, H))) lo = mid; else hi = mid; }
    rgb = oklchARgbCrudo(L, lo, H);
  }
  return rgb.map(c => clamp01(delin(clamp01(c))));
}
const oklchAHex = (L, C, H) => rgbAHex(oklchARgb(L, C, H));

function parsearColor(v) {
  v = String(v).trim().replace(/\s*!important$/, '');
  let m;
  if ((m = v.match(/^#([0-9a-f]{3,8})$/i))) return hexARgb(v);
  if ((m = v.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i))) return [m[1], m[2], m[3]].map(x => Number(x) / 255);
  if ((m = v.match(/^hsla?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%[\s,]+([\d.]+)%/i))) return hslARgb(+m[1], +m[2], +m[3]);
  if ((m = v.match(/^([\d.]+)\s+([\d.]+)%\s+([\d.]+)%$/))) return hslARgb(+m[1], +m[2], +m[3]); // shadcn
  if ((m = v.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)/i))) return oklchARgb(m[2] ? +m[1] / 100 : +m[1], +m[3], +m[4]);
  return null;
}

// ---------- contraste WCAG ----------
const luminancia = rgb => { const [r, g, b] = rgb.map(lin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
function contraste(a, b) {
  const [x, y] = [luminancia(typeof a === 'string' ? parsearColor(a) : a), luminancia(typeof b === 'string' ? parsearColor(b) : b)].sort((p, q) => q - p);
  return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100;
}
const OBJETIVO = 4.5;

// ---------- generar ----------
const SEMANTICOS = { success: { H: 150, nombre: 'éxito (pagado/activo)' }, info: { H: 250, nombre: 'información (en proceso)' },
  warning: { H: 80, nombre: 'advertencia (pendiente)' }, danger: { H: 27, nombre: 'peligro (cancelado/vencido)' } };
const OSCURO = '#111827', BLANCO = '#FFFFFF';
// Luz más cercana a «L0» (en la dirección dada) que logra el contraste contra «fondo».
function luzParaContraste(L0, C, H, fondoHex, objetivo, haciaOscuro) {
  const ok = L => contraste(oklchAHex(L, C, H), fondoHex) >= objetivo + 0.05;
  if (ok(L0)) return L0;
  let lo = haciaOscuro ? 0 : L0, hi = haciaOscuro ? L0 : 1;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    if (haciaOscuro) { if (ok(mid)) lo = mid; else hi = mid; } else { if (ok(mid)) hi = mid; else lo = mid; }
  }
  return haciaOscuro ? lo : hi;
}
// Relleno sólido + su texto: conserva el color si blanco u oscuro alcanzan; si no, lo oscurece lo mínimo para texto blanco.
function relleno(L, C, H) {
  const hex = oklchAHex(L, C, H);
  const cb = contraste(BLANCO, hex), co = contraste(OSCURO, hex);
  if (Math.max(cb, co) >= OBJETIVO) return { base: hex, texto: cb >= co ? BLANCO : OSCURO, ajustado: false };
  const L2 = luzParaContraste(L, C, H, BLANCO, OBJETIVO, true);
  return { base: oklchAHex(L2, C, H), texto: BLANCO, ajustado: true };
}
function tema(marca, acento, oscuro) {
  const [, Cm, Hm] = marca;
  const nC = Math.min(0.012, Cm * 0.15); // neutros teñidos con la marca: no se ven «de plantilla»
  const T = {}, notas = [];
  T.background = oklchAHex(oscuro ? 0.17 : 0.99, nC, Hm);
  T.foreground = oklchAHex(oscuro ? 0.96 : 0.21, nC, Hm);
  T.card = oklchAHex(oscuro ? 0.21 : 1, nC, Hm);
  T.muted = oklchAHex(oscuro ? 0.25 : 0.965, nC, Hm);
  T['muted-foreground'] = oklchAHex(luzParaContraste(oscuro ? 0.7 : 0.55, nC, Hm, T.muted, OBJETIVO, !oscuro), nC, Hm);
  T.border = oklchAHex(oscuro ? 0.3 : 0.92, nC, Hm);
  const p = relleno(oscuro ? Math.max(marca[0], 0.65) : marca[0], Cm, Hm);
  T.primary = p.base; T['primary-foreground'] = p.texto;
  if (p.ajustado) notas.push(`primario (${oscuro ? 'oscuro' : 'claro'}): se oscureció lo mínimo para que el texto blanco pase 4.5:1`);
  T['primary-strong'] = oklchAHex(luzParaContraste(marca[0], Cm, Hm, T.background, OBJETIVO, !oscuro), Cm, Hm);
  if (acento) {
    const a = relleno(oscuro ? Math.max(acento[0], 0.65) : acento[0], acento[1], acento[2]);
    T.accent = a.base; T['accent-foreground'] = a.texto;
  }
  for (const [k, s] of Object.entries(SEMANTICOS)) {
    const r = relleno(oscuro ? 0.7 : 0.62, 0.15, s.H);
    T[k] = r.base; T[`${k}-foreground`] = r.texto;
    T[`${k}-soft`] = oklchAHex(oscuro ? 0.28 : 0.96, oscuro ? 0.05 : 0.035, s.H);
    const L1 = luzParaContraste(oscuro ? 0.8 : 0.5, 0.13, s.H, T[`${k}-soft`], OBJETIVO, !oscuro);
    const L2 = luzParaContraste(L1, 0.13, s.H, T.background, OBJETIVO, !oscuro);
    T[`${k}-strong`] = oklchAHex(L2, 0.13, s.H);
  }
  return { T, notas };
}
function generar(marcaHex, acentoHex) {
  const marca = rgbAOklch(hexARgb(marcaHex)), acento = acentoHex ? rgbAOklch(hexARgb(acentoHex)) : null;
  const claro = tema(marca, acento, false), oscuro = tema(marca, acento, true);
  const avisos = [...claro.notas, ...oscuro.notas];
  for (const [k, s] of Object.entries(SEMANTICOS)) {
    const d = Math.min(Math.abs(marca[2] - s.H), 360 - Math.abs(marca[2] - s.H));
    if (marca[1] > 0.08 && d < 25) avisos.push(`la marca comparte tono con «${s.nombre}»: en estados usa siempre la versión soft/strong + ícono/texto, nunca el color de marca solo`);
  }
  if (claro.T['primary-foreground'] !== BLANCO) {
    const L = luzParaContraste(marca[0], marca[1], marca[2], BLANCO, OBJETIVO, true);
    avisos.push(`con la marca exacta, el texto del botón debe ser oscuro; si prefieres texto blanco, usa ${oklchAHex(L, marca[1], marca[2])} (la marca un poco más oscura) como fondo del botón`);
  }
  if (generica(marcaHex)) avisos.push('la marca es un color por defecto de Tailwind/shadcn: se verá «de plantilla»; considera un tono propio');
  return { claro: claro.T, oscuro: oscuro.T, pares: { claro: pares(claro.T), oscuro: pares(oscuro.T) }, avisos };
}

// ---------- revisar ----------
const GENERICOS = ['#3B82F6', '#2563EB', '#6366F1', '#4F46E5', '#8B5CF6', '#7C3AED', '#0EA5E9', '#18181B', '#0F172A'];
function generica(hex) {
  const a = rgbAOklch(hexARgb(hex));
  return GENERICOS.some(g => { const b = rgbAOklch(hexARgb(g)); return Math.abs(a[0] - b[0]) < 0.02 && Math.abs(a[1] - b[1]) < 0.02 && Math.min(Math.abs(a[2] - b[2]), 360 - Math.abs(a[2] - b[2])) < 4; });
}
function pares(T) {
  const out = [], has = k => T[k] != null;
  const add = (texto, fondo) => { if (has(texto) && has(fondo)) out.push({ texto, fondo, ratio: contraste(T[texto], T[fondo]) }); };
  for (const k of Object.keys(T)) {
    if (k.endsWith('-foreground')) add(k, k.replace(/-foreground$/, '') || 'background');
    if (k.endsWith('-strong')) { add(k, k.replace(/-strong$/, '-soft')); add(k, 'background'); }
  }
  add('foreground', 'background'); add('muted-foreground', 'background');
  return out.filter((p, i, a) => a.findIndex(q => q.texto === p.texto && q.fondo === p.fondo) === i);
}
function leerCss(raiz) {
  const archivos = [];
  const walk = d => { let es; try { es = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) { const p = path.join(d, e.name);
      if (/node_modules|dist|build|\.git|\.claude/.test(e.name)) continue;
      if (e.isDirectory()) walk(p); else if (/\.css$/.test(e.name)) archivos.push(p); } };
  for (const d of ['src', 'app/src', 'styles', 'app']) walk(path.join(raiz, d));
  const temas = { claro: {}, oscuro: {} };
  for (const f of [...new Set(archivos)]) {
    const css = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim(), cuerpo = m[2];
      const oscuroSel = /\.dark|data-theme=["']?dark|prefers-color-scheme:\s*dark/.test(sel) || /prefers-color-scheme:\s*dark/.test(css.slice(Math.max(0, m.index - 80), m.index));
      if (!oscuroSel && !/:root|^html|@theme/.test(sel)) continue;
      for (const v of cuerpo.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) (oscuroSel ? temas.oscuro : temas.claro)[v[1].replace(/^color-/, '')] = v[2].trim();
    }
  }
  const resolver = (T, base = {}) => {
    const todo = { ...base, ...T }, out = {};
    const val = (k, n = 0) => { const v = todo[k]; if (v == null || n > 8) return null; const r = v.match(/^var\(--([\w-]+)\)$/); return r ? val(r[1].replace(/^color-/, ''), n + 1) : v; };
    for (const k of Object.keys(todo)) { const rgb = parsearColor(val(k) || ''); if (rgb) out[k] = rgbAHex(rgb); }
    return out;
  };
  return { archivos, claro: resolver(temas.claro), oscuro: Object.keys(temas.oscuro).length ? resolver(temas.oscuro, temas.claro) : null };
}
function revisar(raiz) {
  const { archivos, claro, oscuro } = leerCss(raiz);
  const res = { archivos: archivos.map(f => path.relative(raiz, f)), fallas: [], avisos: [], pares: 0 };
  for (const [nombre, T] of [['claro', claro], ['oscuro', oscuro]]) {
    if (!T || !Object.keys(T).length) continue;
    for (const p of pares(T)) { res.pares++; if (p.ratio < OBJETIVO) res.fallas.push({ tema: nombre, ...p, colores: `${T[p.texto]} sobre ${T[p.fondo]}` }); }
    const marca = T.primary || T.brand || T['brand-primary'];
    if (marca && generica(marca)) res.avisos.push(`${nombre}: el primario ${marca} es un color por defecto de Tailwind/shadcn (se ve «de plantilla»)`);
    const brandKeys = Object.keys(T).filter(k => /^(primary|brand)/.test(k) && !/foreground|soft|strong/.test(k));
    for (const est of ['warning', 'danger', 'success']) if (T[est]) for (const bk of brandKeys) {
      const a = rgbAOklch(hexARgb(T[est])), b = rgbAOklch(hexARgb(T[bk]));
      const d = Math.min(Math.abs(a[2] - b[2]), 360 - Math.abs(a[2] - b[2]));
      if (a[1] > 0.08 && b[1] > 0.08 && d < 20) res.avisos.push(`${nombre}: «${est}» (${T[est]}) se confunde con «${bk}» (${T[bk]}): un estado no debe parecer la marca`);
    }
  }
  if (!res.pares) res.avisos.push('No encontré variables de color en :root/.dark (src/, app/src/, styles/). Revisa a mano o pasa --raiz.');
  return res;
}

// ---------- CLI ----------
function cssDe(g) {
  const bloque = (sel, T) => `${sel} {\n${Object.entries(T).map(([k, v]) => `  --${k}: ${v};`).join('\n')}\n}`;
  return `${bloque(':root', g.claro)}\n\n${bloque('.dark', g.oscuro)}\n`;
}
if (require.main === module) {
  const a = process.argv.slice(2), flag = k => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : null; };
  const cmd = a[0];
  try {
    if (cmd === 'generar') {
      const marca = flag('--marca');
      if (!marca || !parsearColor(marca)) throw new Error('Falta --marca <#hex>');
      const g = generar(rgbAHex(parsearColor(marca)), flag('--acento') ? rgbAHex(parsearColor(flag('--acento'))) : null);
      if (a.includes('--json')) console.log(JSON.stringify(g, null, 2));
      else {
        if (a.includes('--css')) console.log(cssDe(g));
        else for (const t of ['claro', 'oscuro']) { console.log(`\nTema ${t} (todos los pares ≥ ${OBJETIVO}:1)`); for (const p of g.pares[t]) console.log(`  ${p.ratio.toFixed(2)}:1  ${p.texto} sobre ${p.fondo}  ${g[t][p.texto]} / ${g[t][p.fondo]}`); }
        if (g.avisos.length) console.log('\nAvisos:\n- ' + g.avisos.join('\n- '));
      }
    } else if (cmd === 'revisar') {
      const r = revisar(path.resolve(flag('--raiz') || process.env.CLAUDE_PROJECT_DIR || process.cwd()));
      if (a.includes('--json')) console.log(JSON.stringify(r, null, 2));
      else {
        console.log(`Archivos: ${r.archivos.join(', ') || '(ninguno)'} · pares revisados: ${r.pares}`);
        if (!r.fallas.length) console.log(`✅ Todos los pares texto/fondo pasan ${OBJETIVO}:1`);
        for (const f of r.fallas) console.log(`❌ ${f.ratio.toFixed(2)}:1  [${f.tema}] ${f.texto} sobre ${f.fondo} (${f.colores})`);
        for (const w of r.avisos) console.log(`⚠️ ${w}`);
      }
      process.exitCode = r.fallas.length ? 1 : 0;
    } else { console.log('Uso: colores.cjs revisar [--raiz <dir>] [--json] | generar --marca <#hex> [--acento <#hex>] [--css|--json]'); process.exitCode = 2; }
  } catch (e) { console.error('✖ ' + e.message); process.exitCode = 1; }
}
module.exports = { contraste, parsearColor, generar, revisar, rgbAOklch, hexARgb, generica, OBJETIVO };
