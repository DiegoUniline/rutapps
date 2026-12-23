import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

const llamadas: Record<string, unknown[]>[] = [];
function constructor(filas: any[]) {
  const registro: Record<string, unknown[]> = {};
  llamadas.push(registro);
  const q: any = {};
  for (const m of ['select', 'eq', 'gte', 'lte', 'order', 'in']) {
    q[m] = (...args: unknown[]) => { (registro[m] ??= []).push(args); return q; };
  }
  q.range = () => Promise.resolve({ data: filas, error: null });
  return q;
}
let filasServidor: any[] = [];
vi.mock('@/lib/supabase', () => ({ supabase: { from: () => constructor(filasServidor) } }));
vi.mock('@/lib/utils', async (orig) => ({ ...(await orig<any>()), todayLocal: () => '2026-12-23' }));

import { useRangoServidor } from '@/hooks/useRangoServidor';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{children}</QueryClientProvider>
);
function renderHook<R>(fn: () => R, { wrapper: W }: { wrapper: (p: { children: ReactNode }) => JSX.Element }) {
  const result = { current: undefined as unknown as R };
  const Probe = () => { result.current = fn(); return null; };
  const root = createRoot(document.createElement('div'));
  act(() => { root.render(<W><Probe /></W>); });
  return { result };
}
async function waitFor(check: () => void) {
  for (let i = 0; i < 50; i++) {
    try { check(); return; } catch { await act(() => new Promise(r => setTimeout(r, 20))); }
  }
  check();
}

describe('D-075 useRangoServidor', () => {
  const local = [{ id: 'l1', fecha: '2026-12-20' }, { id: 'p1', fecha: '2026-12-22', _offline: true }];
  beforeEach(() => { llamadas.length = 0; filasServidor = []; });
  afterEach(() => { vi.restoreAllMocks(); });

  it('dentro de la cobertura local no consulta al servidor', () => {
    const { result } = renderHook(() => useRangoServidor({
      tabla: 'ventas', empresaId: 'e1', filtros: { vendedor_id: 'v1' }, desde: '2026-12-17', hasta: '2026-12-23', local,
    }), { wrapper });
    expect(result.current.estado).toBe('local');
    expect(result.current.data).toBe(local);
    expect(llamadas).toHaveLength(0);
  });

  it('fuera de cobertura con conexión: consulta por empresa, filtro y rango, y combina con lo local', async () => {
    filasServidor = [{ id: 's1', fecha: '2026-11-10' }, { id: 'l1', fecha: '2026-12-20' }];
    const { result } = renderHook(() => useRangoServidor({
      tabla: 'ventas', empresaId: 'e1', filtros: { vendedor_id: 'v1' }, desde: '2026-11-01', hasta: '2026-12-23', local,
    }), { wrapper });
    await waitFor(() => expect(result.current.estado).toBe('servidor'));
    expect((result.current.data ?? []).map(r => r.id).sort()).toEqual(['l1', 'p1', 's1']);
    expect(llamadas[0].eq).toEqual(expect.arrayContaining([['empresa_id', 'e1'], ['vendedor_id', 'v1']]));
    expect(llamadas[0].gte).toEqual([['fecha', '2026-11-01']]);
    expect(llamadas[0].lte).toEqual([['fecha', '2026-12-23']]);
    expect(result.current.aviso).toBeNull();
  });

  it('sin conexión: muestra lo local con aviso', () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const { result } = renderHook(() => useRangoServidor({
      tabla: 'cobros', empresaId: 'e1', filtros: { user_id: 'u1' }, desde: '2026-11-01', hasta: '2026-12-23', local,
    }), { wrapper });
    expect(result.current.estado).toBe('sin_conexion');
    expect(result.current.data).toBe(local);
    expect(result.current.aviso).toBe('Sin conexión: solo se muestran registros desde 08/12/2026');
    expect(llamadas).toHaveLength(0);
  });

  it('sin vendedor/usuario no consulta', () => {
    const { result } = renderHook(() => useRangoServidor({
      tabla: 'ventas', empresaId: 'e1', filtros: { vendedor_id: undefined }, desde: '2026-11-01', hasta: '2026-12-23', local,
    }), { wrapper });
    expect(result.current.estado).toBe('cargando');
    expect(llamadas).toHaveLength(0);
  });
});
