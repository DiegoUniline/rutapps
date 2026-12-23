import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { fetchAllPages } from '@/lib/supabasePaginate';
import { COLUMN_SELECTS_V2 } from '@/lib/offlineSync';
import { todayLocal } from '@/lib/utils';
import {
  rangoFueraDeCobertura, combinarServidorLocal, avisoCobertura, type EstadoRango,
} from '@/lib/resumenRango';

/**
 * D-075: las listas de la app filtran lo guardado en el teléfono (~15 días). Si el rango
 * empieza antes y hay conexión, trae del servidor (todas las páginas) las filas del rango
 * con los mismos filtros y las combina con lo local. No escribe en IndexedDB.
 */
export function useRangoServidor<T extends { id?: string | null; _offline?: boolean }>(params: {
  tabla: 'ventas' | 'cobros' | 'devoluciones' | 'gastos';
  empresaId?: string | null;
  /** Filtros de igualdad (vendedor_id, user_id…). Si alguno viene vacío, no se consulta. */
  filtros: Record<string, string | null | undefined>;
  desde: string;
  hasta: string;
  local: T[] | undefined;
  enabled?: boolean;
}) {
  const { tabla, empresaId, filtros, desde, hasta, local } = params;
  const hoy = todayLocal();
  const fuera = rangoFueraDeCobertura(desde, hoy);
  const online = typeof navigator === 'undefined' || navigator.onLine !== false;
  const filtrosListos = Object.values(filtros).every(v => !!v);
  const q = useQuery({
    queryKey: ['rango-servidor', tabla, empresaId, filtros, desde, hasta],
    enabled: params.enabled !== false && fuera && online && !!empresaId && filtrosListos,
    staleTime: 5 * 60 * 1000,
    retry: 1,
    queryFn: () => fetchAllPages<T>((a, b) => {
      let qb = (supabase as any).from(tabla).select(COLUMN_SELECTS_V2[tabla])
        .eq('empresa_id', empresaId).gte('fecha', desde).lte('fecha', hasta);
      for (const [k, v] of Object.entries(filtros)) qb = qb.eq(k, v);
      return qb.order('fecha', { ascending: false }).range(a, b);
    }),
  });
  const srv = fuera && online ? q.data : undefined;
  const estado: EstadoRango = !fuera ? 'local'
    : !online ? 'sin_conexion'
    : q.isError ? 'error'
    : srv ? 'servidor' : 'cargando';
  const data = useMemo(
    () => (srv ? combinarServidorLocal<T>(srv, local ?? []) : local),
    [srv, local],
  );
  return { data, estado, aviso: avisoCobertura(desde, hoy, estado) };
}

/** Líneas de venta del servidor para ventas que el teléfono no tiene (Productos vendidos). */
export function useLineasVentasServidor(ventaIds: string[], enabled: boolean) {
  const ids = useMemo(() => [...ventaIds].sort(), [ventaIds]);
  return useQuery({
    queryKey: ['rango-servidor', 'venta_lineas', ids],
    enabled: enabled && ids.length > 0,
    staleTime: 5 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      const out: any[] = [];
      for (let i = 0; i < ids.length; i += 150) {
        const lote = ids.slice(i, i + 150);
        out.push(...await fetchAllPages<any>((a, b) => (supabase as any).from('venta_lineas')
          .select('id,venta_id,producto_id,cantidad,precio_unitario,total')
          .in('venta_id', lote).range(a, b)));
      }
      return out;
    },
  });
}
