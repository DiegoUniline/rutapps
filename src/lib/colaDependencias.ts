/**
 * D-076: orden padre → hijo en la cola offline y cobros en cola por venta.
 *
 * Incidente 2026-12-21 (Distribuidora Dylan): tras horas con mala señal, la venta quedó en
 * espera entre reintentos y su cobro, renglones, aplicación y visita se subieron ANTES
 * (FK/RLS «la venta no existe»). Con los intentos ya gastados por la red, la aplicación pasó
 * a fallida 30 min; la venta se veía con saldo y se volvió a cobrar (cobro duplicado).
 * Funciones PURAS: sin BD ni red.
 */
import type { SyncQueueItem } from './offlineDb';
import { COLA_REGISTRAR_VENTA_RUTA } from './pendientesLocales';

type Fila = Record<string, unknown>;
type ItemCola = Pick<SyncQueueItem, 'table' | 'operation' | 'data' | 'keyValue'>;

const esObjeto = (v: unknown): v is Fila => !!v && typeof v === 'object' && !Array.isArray(v);
const texto = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** Filas de un elemento de la cola (insert-many trae un arreglo). */
export function filasDe(item: ItemCola): Fila[] {
  if (Array.isArray(item.data)) return item.data.filter(esObjeto);
  return esObjeto(item.data) ? [item.data] : [];
}

const ALTA = new Set(['insert', 'insert-many']);

/** Ventas y cobros cuya ALTA sigue en la cola (aún no existen en el servidor). */
export function padresPendientes(items: ItemCola[]): { ventas: Set<string>; cobros: Set<string> } {
  const ventas = new Set<string>();
  const cobros = new Set<string>();
  for (const it of items) {
    if ((it.table === 'ventas' || it.table === 'cobros') && ALTA.has(it.operation)) {
      const destino = it.table === 'ventas' ? ventas : cobros;
      for (const f of filasDe(it)) { const id = texto(f.id); if (id) destino.add(id); }
      const k = texto(it.keyValue); if (k && it.operation === 'insert') destino.add(k);
    } else if (it.table === COLA_REGISTRAR_VENTA_RUTA && esObjeto(it.data) && esObjeto(it.data.p_venta)) {
      const p = it.data.p_venta;
      const id = esObjeto(p.venta) ? texto(p.venta.id) : null;
      if (id) ventas.add(id);
      for (const c of Array.isArray(p.cobros) ? p.cobros : []) {
        const cid = esObjeto(c) ? texto(c.id) : null;
        if (cid) cobros.add(cid);
      }
    }
  }
  return { ventas, cobros };
}

/**
 * ¿Este elemento depende de una venta o cobro cuya alta aún no sube? Entonces se espera
 * (sin gastar intentos): subirlo antes solo produce FK/RLS y lo manda a fallidas.
 */
export function esperaASuPadre(item: ItemCola, padres: { ventas: Set<string>; cobros: Set<string> }): boolean {
  if (item.operation === 'rpc' || item.operation === 'delete') return false;
  for (const f of filasDe(item)) {
    const venta = texto(f.venta_id);
    if (venta && item.table !== 'ventas' && padres.ventas.has(venta)) return true;
    const cobro = texto(f.cobro_id);
    if (cobro && item.table !== 'cobros' && padres.cobros.has(cobro)) return true;
  }
  return false;
}

/** De `ventaIds`, las que tienen un cobro aplicado esperando subir en la cola. */
export function ventasConCobroEnCola(items: ItemCola[], ventaIds: string[]): Set<string> {
  const buscadas = new Set(ventaIds.filter(Boolean));
  const out = new Set<string>();
  if (buscadas.size === 0) return out;
  const marcar = (v: unknown) => { const id = texto(v); if (id && buscadas.has(id)) out.add(id); };
  for (const it of items) {
    if (it.table === 'cobro_aplicaciones') {
      for (const f of filasDe(it)) marcar(f.venta_id);
    } else if (it.table === COLA_REGISTRAR_VENTA_RUTA && esObjeto(it.data) && esObjeto(it.data.p_venta)) {
      for (const c of Array.isArray(it.data.p_venta.cobros) ? it.data.p_venta.cobros : []) {
        for (const a of esObjeto(c) && Array.isArray(c.aplicaciones) ? c.aplicaciones : []) {
          if (esObjeto(a)) marcar(a.venta_id);
        }
      }
    }
  }
  return out;
}

export const MENSAJE_COBRO_EN_COLA =
  'Hay un cobro de esta venta pendiente de sincronizar. Espera a que suba (o revísalo en Pendientes) antes de cobrar de nuevo.';
