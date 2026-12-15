import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { MemoryRouter, useSearchParams } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

// Kardex: al elegir un periodo (p. ej. todo 2026) se perdía «desde» y volvía al
// valor por omisión (90 días atrás → 16/sep). Dos setSearchParams seguidos parten
// de los parámetros del render, así que el segundo borraba el primero.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cont: HTMLDivElement;
let root: Root;
let params: URLSearchParams;
let dosPasos: (f: string, t: string) => void;
let unPaso: (f: string, t: string) => void;

function Arnes() {
  const [sp, setSp] = useSearchParams();
  params = sp;
  const upd = (k: string, v: string) => setSp(prev => { const n = new URLSearchParams(prev); if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  dosPasos = (f, t) => { upd('fd', f); upd('fh', t); };
  unPaso = (f, t) => setSp(prev => {
    const n = new URLSearchParams(prev);
    if (f) n.set('fd', f); else n.delete('fd');
    if (t) n.set('fh', t); else n.delete('fh');
    return n;
  }, { replace: true });
  return null;
}

beforeEach(() => {
  cont = document.createElement('div');
  document.body.appendChild(cont);
  root = createRoot(cont);
  act(() => root.render(<MemoryRouter initialEntries={['/kardex?prod=p1']}><Arnes /></MemoryRouter>));
});
afterEach(() => { act(() => root.unmount()); cont.remove(); });

describe('Kardex · periodo elegido', () => {
  it('reproduce la falla: en dos pasos se pierde la fecha inicial', () => {
    act(() => dosPasos('2026-01-01', '2026-12-31'));
    expect(params.get('fd')).toBeNull();
    expect(params.get('fh')).toBe('2026-12-31');
  });

  it('en un solo paso se respetan las dos fechas y los demás filtros', () => {
    act(() => unPaso('2026-01-01', '2026-12-31'));
    expect(params.get('fd')).toBe('2026-01-01');
    expect(params.get('fh')).toBe('2026-12-31');
    expect(params.get('prod')).toBe('p1');
  });

  it('la pantalla del Kardex usa la actualización en un solo paso', () => {
    const src = readFileSync('src/pages/KardexPage.tsx', 'utf8');
    expect(src).not.toContain('setFechaDesde(f); setFechaHasta(t);');
    expect(src).toContain('onDateRangeChange={setRangoFechas}');
    expect(src).toContain('onChange={setRangoFechas}');
  });
});
