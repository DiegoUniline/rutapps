/**
 * D-075: el Resumen de la app filtraba solo lo guardado en el teléfono, que cubre ~15 días
 * (WINDOW_DAYS_V2 en offlineSync). Con conexión y un rango que empieza antes, se consulta
 * al servidor y se combina con lo local; sin conexión se avisa desde qué fecha hay datos.
 */

/** Días que el teléfono conserva completos (misma ventana que la sincronización v2). */
export const DIAS_COBERTURA_LOCAL = 15;

function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00`);
  d.setDate(d.getDate() + dias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Primer día (YYYY-MM-DD) que el teléfono tiene completo. */
export function coberturaLocalDesde(hoy: string, dias = DIAS_COBERTURA_LOCAL): string {
  return sumarDias(hoy, -dias);
}

/** ¿El rango pide días que el teléfono no tiene completos? */
export function rangoFueraDeCobertura(from: string, hoy: string): boolean {
  return !!from && from < coberturaLocalDesde(hoy);
}

/**
 * Une lo del servidor con lo local, sin duplicados por id:
 * - lo del servidor gana (estado más reciente), salvo filas locales aún no subidas (`_offline`);
 * - las filas locales que el servidor no trae (pendientes de subir) se agregan.
 */
export function combinarServidorLocal<T extends { id?: string | null; _offline?: boolean }>(
  servidor: T[],
  local: T[],
): T[] {
  const porId = new Map<string, T>();
  const sinId: T[] = [];
  for (const r of servidor) {
    if (r?.id) porId.set(r.id, r); else sinId.push(r);
  }
  for (const r of local) {
    if (!r?.id) continue;
    if (!porId.has(r.id) || r._offline) porId.set(r.id, r);
  }
  return [...porId.values(), ...sinId];
}

export type EstadoRango = 'local' | 'servidor' | 'cargando' | 'sin_conexion' | 'error';

/** Aviso cuando se muestran solo datos locales de un rango que no cubren completo. */
export function avisoCobertura(from: string, hoy: string, estado: EstadoRango): string | null {
  if (!rangoFueraDeCobertura(from, hoy)) return null;
  if (estado !== 'sin_conexion' && estado !== 'error') return null;
  const [y, m, d] = coberturaLocalDesde(hoy).split('-');
  const desde = `${d}/${m}/${y}`;
  return estado === 'sin_conexion'
    ? `Sin conexión: solo se muestran registros desde ${desde}`
    : `No se pudo consultar el servidor: solo se muestran registros desde ${desde}`;
}

/** Rango ampliado para columnas timestamptz (se filtra exacto después en la pantalla). */
export function rangoAmpliado(from: string, to: string): { desde: string; hasta: string } {
  return { desde: sumarDias(from, -1), hasta: sumarDias(to, 2) };
}
