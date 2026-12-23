/**
 * Reglas de frecuencia de visita.
 *
 * El campo `frecuencia` del cliente (diaria | semanal | quincenal | mensual)
 * antes solo era informativo: la ruta se armaba únicamente con `dia_visita`,
 * así que un cliente quincenal aparecía cada 8 días.
 *
 * Regla acordada (semanas alternadas):
 *  - diaria / semanal  → siempre que sea su día.
 *  - quincenal         → su día, una semana sí y una no (última visita ≥ 8 días).
 *  - mensual           → su día, una vez al mes (última visita ≥ 24 días).
 *  - Sin visitas previas → siempre aparece (cliente pendiente).
 */

export type FrecuenciaVisitaValor =
  | 'diaria' | 'semanal' | 'quincenal' | 'mensual' | 'cada_2_semanas' | 'cada_3_semanas';

/** Opciones del selector de frecuencia (orden de la pantalla). */
export const FRECUENCIA_OPCIONES: { value: FrecuenciaVisitaValor; label: string }[] = [
  { value: 'diaria', label: 'Diaria' },
  { value: 'semanal', label: 'Semanal' },
  { value: 'quincenal', label: 'Quincenal' },
  { value: 'cada_2_semanas', label: 'Cada 2 semanas' },
  { value: 'cada_3_semanas', label: 'Cada 3 semanas' },
  { value: 'mensual', label: 'Mensual' },
];

/**
 * D-074: frecuencias de calendario fijo. Se cuentan desde `fecha_referencia_visita`
 * (última visita realizada) cada N días exactos; no dependen de la última visita registrada.
 */
export const INTERVALO_CALENDARIO: Record<string, number> = {
  cada_2_semanas: 14,
  cada_3_semanas: 21,
};

/** D-074: frecuencias que exigen un solo día de visita al crear o editar. */
const FRECUENCIAS_UN_DIA = new Set(['semanal', 'mensual', 'cada_2_semanas', 'cada_3_semanas']);

/** Días mínimos que deben pasar desde la última visita para volver a aparecer. */
export const DIAS_MINIMOS_FRECUENCIA: Record<string, number> = {
  diaria: 0,
  semanal: 0,
  quincenal: 8,
  mensual: 24,
};

export function diasMinimosFrecuencia(frecuencia?: string | null): number {
  const key = (frecuencia ?? '').toString().trim().toLowerCase();
  return DIAS_MINIMOS_FRECUENCIA[key] ?? 0;
}

function toDayStart(value: string | Date): number | null {
  const d = typeof value === 'string'
    ? new Date(value.length === 10 ? `${value}T12:00:00` : value)
    : new Date(value);
  if (isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/** Días completos entre dos fechas (ignora la hora). */
export function diasEntre(desde: string | Date, hasta: string | Date): number | null {
  const a = toDayStart(desde);
  const b = toDayStart(hasta);
  if (a == null || b == null) return null;
  return Math.round((b - a) / 86_400_000);
}

/**
 * ¿Le toca visita hoy según su frecuencia?
 * `ultimaVisita` es la fecha de la última visita o venta registrada (ISO o YYYY-MM-DD).
 * Devuelve true cuando no hay historial o cuando ya pasó el intervalo de la frecuencia.
 */
export function tocaVisitaPorFrecuencia(
  frecuencia?: string | null,
  ultimaVisita?: string | Date | null,
  hoy: string | Date = new Date(),
): boolean {
  const minimo = diasMinimosFrecuencia(frecuencia);
  if (minimo <= 0) return true;
  if (!ultimaVisita) return true;
  const dias = diasEntre(ultimaVisita, hoy);
  if (dias == null) return true;
  return dias >= minimo;
}

/** Etiqueta corta para mostrar en la ficha del cliente. */
export function etiquetaFrecuencia(frecuencia?: string | null): string | null {
  const key = (frecuencia ?? '').toString().trim().toLowerCase();
  if (key === 'quincenal') return 'Quincenal';
  if (key === 'mensual') return 'Mensual';
  if (key === 'cada_2_semanas') return 'Cada 2 sem.';
  if (key === 'cada_3_semanas') return 'Cada 3 sem.';
  return null;
}

/** Nombre completo de cualquier frecuencia (listas y reportes). */
export function nombreFrecuencia(frecuencia?: string | null): string {
  const key = (frecuencia ?? '').toString().trim().toLowerCase();
  return FRECUENCIA_OPCIONES.find(o => o.value === key)?.label ?? (frecuencia ?? '');
}

function claveFrecuencia(frecuencia?: string | null): string {
  return (frecuencia ?? '').toString().trim().toLowerCase();
}

export function esFrecuenciaCalendario(frecuencia?: string | null): boolean {
  return claveFrecuencia(frecuencia) in INTERVALO_CALENDARIO;
}

export function exigeUnDiaDeVisita(frecuencia?: string | null): boolean {
  return FRECUENCIAS_UN_DIA.has(claveFrecuencia(frecuencia));
}

/**
 * D-074: ¿la fecha cae en el calendario fijo? Toca en referencia + N, + 2N, …
 * La fecha de referencia (ya visitada) y las anteriores no tocan.
 */
export function tocaVisitaCalendario(
  frecuencia: string | null | undefined,
  fechaReferencia: string | Date | null | undefined,
  fecha: string | Date,
): boolean {
  const n = INTERVALO_CALENDARIO[claveFrecuencia(frecuencia)];
  if (!n || !fechaReferencia) return false;
  const dias = diasEntre(fechaReferencia, fecha);
  return dias != null && dias > 0 && dias % n === 0;
}

/** Próxima fecha (YYYY-MM-DD) del calendario fijo a partir de `desde` (inclusive). */
export function proximaVisitaCalendario(
  frecuencia: string | null | undefined,
  fechaReferencia: string | Date | null | undefined,
  desde: string | Date = new Date(),
): string | null {
  const n = INTERVALO_CALENDARIO[claveFrecuencia(frecuencia)];
  const ref = fechaReferencia ? toDayStart(fechaReferencia) : null;
  const dias = fechaReferencia ? diasEntre(fechaReferencia, desde) : null;
  if (!n || ref == null || dias == null) return null;
  const pasos = dias < n ? 1 : Math.ceil(dias / n);
  const d = new Date(ref);
  d.setDate(d.getDate() + pasos * n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * ¿Le toca visita al cliente en `fecha` según su frecuencia? (no revisa el día de la semana).
 * Calendario fijo (D-074) para cada 2/3 semanas; las demás, regla de días desde la última visita.
 */
export function tocaVisitaCliente(
  cliente: { frecuencia?: string | null; fecha_referencia_visita?: string | null },
  ultimaVisita: string | Date | null | undefined,
  fecha: string | Date = new Date(),
): boolean {
  if (esFrecuenciaCalendario(cliente.frecuencia)) {
    // Sin fecha (no debería pasar: la BD la exige) se muestra, para no esconder al cliente.
    if (!cliente.fecha_referencia_visita) return true;
    return tocaVisitaCalendario(cliente.frecuencia, cliente.fecha_referencia_visita, fecha);
  }
  return tocaVisitaPorFrecuencia(cliente.frecuencia, ultimaVisita, fecha);
}

const DIAS_SEMANA = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];

/** Fecha (YYYY-MM-DD) del próximo `dia` de la semana a partir de `hoy` (inclusive). */
export function fechaProximaDelDia(dia: string | null | undefined, hoy: string): string {
  const objetivo = DIAS_SEMANA.indexOf(normalizarDia(dia));
  const d = new Date(`${hoy}T12:00:00`);
  if (objetivo < 0 || isNaN(d.getTime())) return hoy;
  d.setDate(d.getDate() + ((objetivo - d.getDay() + 7) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function normalizarDia(v?: string | null): string {
  return (v ?? '').toString().trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

/**
 * D-074: valida frecuencia, días y fecha de referencia al crear o editar un cliente.
 * Devuelve el mensaje de error o null.
 */
export function validarProgramacionVisita(input: {
  frecuencia?: string | null;
  dias?: string[] | null;
  fechaReferencia?: string | null;
  hoy: string;
}): string | null {
  const dias = [...new Set((input.dias ?? []).map(normalizarDia).filter(Boolean))];
  if (dias.length === 0) return 'Selecciona al menos un día de visita';
  if (exigeUnDiaDeVisita(input.frecuencia) && dias.length !== 1) {
    return `Con frecuencia ${nombreFrecuencia(input.frecuencia).toLowerCase()} se visita un solo día: deja marcado solo uno`;
  }
  if (esFrecuenciaCalendario(input.frecuencia)) {
    const ref = input.fechaReferencia;
    if (!ref) return 'Captura la fecha de referencia para comenzar a contar (última visita realizada)';
    if (ref > input.hoy) return 'La fecha de referencia no puede ser futura: es la última visita realizada';
    const diaRef = DIAS_SEMANA[new Date(`${ref}T12:00:00`).getDay()];
    if (diaRef !== dias[0]) return 'La fecha de referencia debe caer en el día de visita seleccionado';
  }
  return null;
}
