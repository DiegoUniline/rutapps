# Reglas móviles de implementación — código concreto

Complementa `patrones-moviles.md` (qué patrón elegir) con **cómo implementarlo** en React/Tailwind, HTML/CSS y Apps Script `HtmlService`. Cada regla trae: problema → código → cómo verificar. Antes de tocar código corre `node .claude/skills/mobile-ux-architect/scripts/revisar-movil.cjs` para detectar antipatrones; el script **solo detecta indicios**, no aprueba nada.

Reglas en orden de impacto. Reutiliza los componentes base del proyecto; no dupliques el sistema de diseño.

---

## R1. Viewport correcto (sin bloquear zoom)
**Problema:** `maximum-scale=1` / `user-scalable=no` se usan para "arreglar" el zoom de iOS, pero rompen WCAG 1.4.4 (zoom). Sin `viewport-fit=cover` no existen las safe areas.

```html
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="theme-color" content="#ffffff" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0b0b0f" media="(prefers-color-scheme: dark)">
```

Apps Script (`HtmlService` ignora el `<meta>` del HTML):
```js
function doGet(e) {
  return HtmlService.createTemplateFromFile('index').evaluate()
    .setTitle('App')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}
```
**Verificar:** el script no reporta `user-scalable=no` ni `maximum-scale`; pellizcar para zoom funciona en iPhone.

## R2. Inputs no hacen zoom en iOS
**Problema:** Safari iOS hace zoom automático (y "agranda" la página) al enfocar un campo con `font-size` < 16 px.

```css
/* Base global: todos los controles editables a 16px en móvil */
@media (max-width: 767px) {
  input, select, textarea, [contenteditable="true"] { font-size: 16px !important; }
}
/* Evita que iOS infle el texto al rotar */
html { -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
```
Tailwind/shadcn: en el componente `Input`, `Select`, `Textarea` usar `text-base md:text-sm` (nunca `text-sm` o `text-xs` solos).

**Verificar:** enfocar cada tipo de campo en iPhone real o emulación WebKit (Playwright `webkit` + `devices['iPhone 14']`) y confirmar que `visualViewport.scale === 1`.

## R3. Safe areas (notch, isla, indicador de inicio)
**Problema:** barras fijas abajo quedan tapadas por el indicador de inicio; headers bajo el notch; el último registro queda oculto tras la barra.

```css
:root {
  --sa-top: env(safe-area-inset-top, 0px);
  --sa-bottom: env(safe-area-inset-bottom, 0px);
  --sa-left: env(safe-area-inset-left, 0px);
  --sa-right: env(safe-area-inset-right, 0px);
  --bottom-bar-h: 56px;
}
.app-header   { padding-top: var(--sa-top); }
.bottom-bar   { position: fixed; inset-inline: 0; bottom: 0;
                padding-bottom: var(--sa-bottom);
                padding-inline: max(12px, var(--sa-left)) max(12px, var(--sa-right)); }
.con-bottom-bar { padding-bottom: calc(var(--bottom-bar-h) + var(--sa-bottom) + 16px); }
```
Tailwind (arbitrarios, sin plugins):
```tsx
<nav className="fixed inset-x-0 bottom-0 pb-[env(safe-area-inset-bottom)] border-t bg-background md:hidden">…</nav>
<main className="pb-[calc(56px+env(safe-area-inset-bottom)+16px)] md:pb-0">…</main>
```
Requiere R1 (`viewport-fit=cover`). **Verificar:** último elemento de la lista visible por completo con la barra; en iPhone con indicador de inicio el botón no se cruza con él.

## R4. Altura de pantalla real (`100vh` rompe en móvil)
**Problema:** `100vh` / `h-screen` incluye la barra del navegador; el contenido inferior queda fuera y aparece doble scroll.

```css
.pantalla { min-height: 100vh; min-height: 100dvh; } /* fallback + dinámico */
```
Tailwind: `min-h-dvh` (v3.4+) en vez de `h-screen` / `min-h-screen`. Para contenedores con scroll interno: `h-dvh flex flex-col` y el área de lista `flex-1 min-h-0 overflow-y-auto`.

**Verificar:** el script no reporta `100vh`/`h-screen` sin fallback `dvh`.

## R5. Nada amplía la página horizontalmente
**Problema:** un texto largo, una tabla o un `min-width` fijo hace que toda la página se pueda arrastrar a los lados.

```css
html, body { overflow-x: clip; }          /* red de seguridad, NO la solución */
.fila > * { min-width: 0; }               /* hijos flex/grid pueden encoger */
.texto-largo { overflow-wrap: anywhere; } /* folios, correos, URLs, claves SAT */
img, video, canvas, svg { max-width: 100%; height: auto; }
```
Tailwind: `min-w-0` en hijos de `flex`/`grid`, `break-words` / `[overflow-wrap:anywhere]` en folios y correos.
El scroll horizontal **deliberado** (tabla priorizada) va dentro de su propio contenedor `overflow-x-auto` con señal visual, nunca en `body`.

**Verificar (Playwright):**
```ts
const desborda = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
expect(desborda).toBe(false);
```

## R6. Tablas → lista/tarjeta o columnas clave
Elegir según `patrones-moviles.md` A. Implementación con un solo origen de datos y dos presentaciones (no dos consultas):

```tsx
type Col<T> = { key: keyof T; label: string; movil?: 'titulo' | 'sub' | 'dato' | 'estado' | 'oculta'; render?: (r: T) => React.ReactNode; align?: 'right' };

export function TablaAdaptable<T extends { id: string }>({ rows, cols, onOpen }: { rows: T[]; cols: Col<T>[]; onOpen?: (r: T) => void }) {
  const v = (r: T, c: Col<T>) => (c.render ? c.render(r) : String(r[c.key] ?? '—'));
  const por = (m: Col<T>['movil']) => cols.filter(c => c.movil === m);
  return (
    <>
      {/* Escritorio */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr>{cols.map(c => <th key={String(c.key)} className={c.align === 'right' ? 'text-right' : 'text-left'}>{c.label}</th>)}</tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.id} onClick={() => onOpen?.(r)} className="cursor-pointer hover:bg-muted/50">
              {cols.map(c => <td key={String(c.key)} className={c.align === 'right' ? 'text-right tabular-nums' : ''}>{v(r, c)}</td>)}
            </tr>))}
          </tbody>
        </table>
      </div>
      {/* Móvil: lista de 2–3 líneas, nada esencial truncado */}
      <ul className="md:hidden divide-y">
        {rows.map(r => (
          <li key={r.id}>
            <button type="button" onClick={() => onOpen?.(r)} className="w-full min-h-11 py-3 px-4 text-left flex gap-3 active:bg-muted">
              <div className="min-w-0 flex-1">
                {por('titulo').map(c => <p key={String(c.key)} className="font-medium break-words">{v(r, c)}</p>)}
                {por('sub').map(c => <p key={String(c.key)} className="text-sm text-muted-foreground break-words">{v(r, c)}</p>)}
              </div>
              <div className="shrink-0 text-right">
                {por('dato').map(c => <p key={String(c.key)} className="font-medium tabular-nums">{v(r, c)}</p>)}
                {por('estado').map(c => <div key={String(c.key)} className="mt-1">{v(r, c)}</div>)}
              </div>
            </button>
          </li>))}
      </ul>
    </>
  );
}
```
Reglas: toda columna se clasifica (`titulo/sub/dato/estado/oculta`); `oculta` solo para datos secundarios que siguen disponibles en el detalle. Importes con `tabular-nums` alineados a la derecha. Sin acciones por fila escondidas: van en el detalle o en menú de la fila con `aria-label`.

## R7. Objetivos táctiles
```css
.tactil { min-width: 44px; min-height: 44px; display: inline-flex; align-items: center; justify-content: center; }
.icono-btn { position: relative; }
.icono-btn::after { content: ''; position: absolute; inset: -10px; } /* agranda el área, no el icono */
```
Tailwind: `size-11` (44 px) o `min-h-11 min-w-11` en botones de icono; botones primarios móviles `h-12 w-full`. Separación ≥ 8 px entre acciones destructivas y frecuentes.
Apple ≈ 44 pt, Material 48 dp, WCAG 2.2 AA 24 CSS px (mínimo legal, no meta). **Verificar** con Playwright:
```ts
const chicos = await page.$$eval('button, a, [role=button], input[type=checkbox], input[type=radio]', els =>
  els.filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.width < 44 || r.height < 44); })
     .map(e => (e.getAttribute('aria-label') || e.textContent || e.tagName).trim().slice(0, 40)));
```

## R8. Teclado virtual
- Tipo correcto: `type="email" | "tel" | "url" | "search"`, `inputMode="decimal"` para importes, `inputMode="numeric"` para cantidades/códigos, `autoComplete` real (`name`, `email`, `tel`, `one-time-code`, `postal-code`), `enterKeyHint="next" | "search" | "done" | "send"`.
- Nunca `type="number"` para importes (rueda, notación `e`, pierde ceros); usar `type="text" inputMode="decimal"` + validación.
- El campo enfocado no queda tapado:
```ts
document.addEventListener('focusin', e => {
  const el = e.target as HTMLElement;
  if (el.matches('input, textarea, select')) setTimeout(() => el.scrollIntoView({ block: 'center', behavior: 'smooth' }), 250);
});
```
- Barra de acciones fija + teclado: con `interactive-widget=resizes-content` (R1) se reacomoda; si no, ocultarla mientras haya foco en un campo (`:has(input:focus)`).

## R9. Barra inferior móvil
- Solo 3–5 destinos principales, con icono **y** texto; el actual con `aria-current="page"`.
- Altura 56 px + `env(safe-area-inset-bottom)`; contenido con padding equivalente (R3).
- Acción primaria (FAB o botón "Cobrar/Guardar") a la altura del pulgar, sin tapar el último registro.
- Escritorio conserva su sidebar; la barra es `md:hidden`.

## R10. Hojas inferiores, modales y scroll
```css
.sheet { max-height: calc(100dvh - var(--sa-top) - 24px); overflow-y: auto;
         padding-bottom: calc(16px + var(--sa-bottom)); overscroll-behavior: contain; }
body:has(dialog[open]), body.modal-abierto { overflow: hidden; }
```
Formularios largos → pantalla dedicada, no sheet. Foco al abrir, `Escape`/gesto para cerrar, foco regresa al disparador. Sin modales anidados.

## R11. Gestos y feedback táctil
```css
button, a, [role=button] { touch-action: manipulation; -webkit-tap-highlight-color: transparent; }
@media (hover: hover) { .fila:hover { background: var(--muted); } } /* hover solo donde existe */
.fila:active { background: var(--muted); }                          /* feedback al tocar */
@media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; } }
```
Nada esencial depende de `hover` (tooltips con dato clave → mostrarlo en línea o en el detalle).

## R12. Imágenes, carga y listas grandes
`loading="lazy" decoding="async"` y `width/height` en imágenes (evita CLS). Listas > ~200 filas: paginación o virtualización (`@tanstack/react-virtual`) solo si se mide lentitud; no instalar por defecto.

---

## Checklist de entrega por pantalla
| # | Comprobación | Cómo |
|---|---|---|
| 1 | Sin scroll horizontal de página en 320/375/390/430 | R5 Playwright |
| 2 | Campos no hacen zoom en iOS | R2 WebKit |
| 3 | Barra inferior y último registro libres del indicador de inicio | R3 captura iPhone |
| 4 | Sin `100vh`/`h-screen` sin `dvh` | script |
| 5 | Objetivos ≥ 44 px (o justificación ≥ 24 px WCAG) | R7 Playwright |
| 6 | Teclado correcto por campo | revisión de atributos R8 |
| 7 | Tablas con presentación móvil y datos esenciales completos | R6 captura |
| 8 | Zoom no bloqueado | script R1 |
| 9 | Claro/oscuro y foco visibles | captura ambos temas |

Registrar resultados en la hoja de `evaluacion-ux-movil`. Lo no ejecutado queda **NO EVALUADO**.
