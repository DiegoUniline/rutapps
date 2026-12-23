// D-076: reproduce el incidente de Distribuidora Dylan (2026-12-21) con IndexedDB simulada.
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

type Fila = Record<string, unknown> & { id: string };
const tablas = new Map<string, Map<string, Fila>>();
const orden: string[] = [];
let redCaida = false;
const t = (n: string) => { if (!tablas.has(n)) tablas.set(n, new Map()); return tablas.get(n)!; };
const FK: Record<string, string[]> = { venta_lineas: ['venta_id'], visitas: ['venta_id'], cobro_aplicaciones: ['venta_id', 'cobro_id'] };
const PADRE: Record<string, string> = { venta_id: 'ventas', cobro_id: 'cobros' };

const clienteFalso = {
  from(nombre: string) {
    return {
      upsert(filas: Fila | Fila[]) {
        return {
          async select() {
            if (redCaida) return { data: null, error: { message: 'Failed to fetch' } };
            const lista = Array.isArray(filas) ? filas : [filas];
            for (const f of lista) for (const col of FK[nombre] ?? []) {
              if (!t(PADRE[col]).has(String(f[col]))) {
                orden.push(`${nombre}:FK`);
                return { data: null, error: { code: '23503', message: `violates foreign key constraint ${nombre}_${col}_fkey` } };
              }
            }
            lista.forEach(f => t(nombre).set(f.id, f));
            orden.push(nombre);
            return { data: lista, error: null };
          },
        };
      },
    };
  },
  auth: {
    async getSession() { return { data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } }, error: null }; },
    async refreshSession() { return { data: { session: { expires_at: Math.floor(Date.now() / 1000) + 3600 } }, error: null }; },
  },
};
vi.mock('@/lib/supabase', () => ({ supabase: clienteFalso }));

const { offlineDb } = await import('@/lib/offlineDb');
const cola = await import('@/lib/syncQueue');

async function encolarVentaContado() {
  await cola.queueOperations([
    { table: 'ventas', operation: 'insert', data: { id: 'v1', empresa_id: 'e1', total: 502.01, saldo_pendiente: 502.01 } },
    { table: 'venta_lineas', operation: 'insert', data: { id: 'l1', venta_id: 'v1', cantidad: 1 } },
    { table: 'cobros', operation: 'insert', data: { id: 'c1', empresa_id: 'e1', monto: 502.01 } },
    { table: 'cobro_aplicaciones', operation: 'insert', data: { id: 'a1', cobro_id: 'c1', venta_id: 'v1', monto_aplicado: 502.01 } },
    { table: 'visitas', operation: 'insert', data: { id: 'vi1', venta_id: 'v1' } },
  ]);
}

beforeEach(async () => {
  localStorage.clear();
  localStorage.setItem('uniline_auto_sync', 'false');
  await offlineDb.syncQueue.clear();
  tablas.clear();
  orden.length = 0;
  redCaida = false;
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});

describe('D-076 cola: mala señal no manda hijos antes que la venta ni a fallidas', () => {
  it('fallos de red no gastan intentos (retries sigue en 0)', async () => {
    await encolarVentaContado();
    redCaida = true;
    for (let i = 0; i < 8; i++) {
      await offlineDb.syncQueue.toCollection().modify(it => { it.createdAt = Date.now() - 120_000; });
      await cola.processSyncQueue();
    }
    const items = await offlineDb.syncQueue.toArray();
    expect(items).toHaveLength(5);
    expect(items.every(i => i.retries === 0)).toBe(true);
    // Venta y cobro se intentaron (fallo de red); los hijos ni se intentan mientras no suban.
    const red = Object.fromEntries(items.map(i => [i.table, i.fallosRed ?? 0]));
    expect(red.ventas).toBeGreaterThan(0);
    expect(red.cobros).toBeGreaterThan(0);
    expect(red.cobro_aplicaciones).toBe(0);
    expect(orden).toEqual([]);
  });

  it('venta aún en espera entre reintentos: sus hijos esperan, nada va a fallidas', async () => {
    await encolarVentaContado();
    // La venta falló por red hace un instante (en espera); los hijos ya podrían intentarse.
    await offlineDb.syncQueue.toCollection().modify(it => {
      if (it.table === 'ventas') { it.fallosRed = 5; it.createdAt = Date.now(); }
      else { it.fallosRed = 5; it.createdAt = Date.now() - 120_000; }
    });
    await cola.processSyncQueue();
    expect(orden).toEqual(['cobros']); // el cobro no depende de la venta; renglones/aplicación/visita esperan
    expect(orden.some(o => o.endsWith(':FK'))).toBe(false);
    const quedan = await offlineDb.syncQueue.toArray();
    expect(quedan.map(i => i.table).sort()).toEqual(['cobro_aplicaciones', 'venta_lineas', 'ventas', 'visitas']);
    expect(quedan.every(i => i.retries === 0)).toBe(true);

    // Pasa la espera: sube la venta y, en la misma pasada, todos sus hijos.
    await offlineDb.syncQueue.toCollection().modify(it => { it.createdAt = Date.now() - 120_000; });
    await cola.processSyncQueue();
    expect(await offlineDb.syncQueue.count()).toBe(0);
    expect(orden.slice(1)).toEqual(['ventas', 'venta_lineas', 'cobro_aplicaciones', 'visitas']);
  });

  it('no se puede cobrar dos veces una venta con su cobro en cola', async () => {
    await encolarVentaContado();
    expect([...await cola.ventasConCobroPendiente(['v1', 'otra'])]).toEqual(['v1']);
    await cola.processSyncQueue();
    expect((await cola.ventasConCobroPendiente(['v1'])).size).toBe(0);
  });
});
