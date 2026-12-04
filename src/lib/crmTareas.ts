/** D-073 · Ayudas puras de «Mi día» (tareas comerciales del Super Admin). */

export type EstadoTarea = 'pendiente' | 'hecha' | 'cancelada' | 'resuelta_auto';
export type CanalContacto = 'llamada' | 'whatsapp' | 'correo';

export interface ReglaCrm {
  clave: string;
  nombre: string;
  descripcion: string | null;
  activa: boolean;
  prioridad: number;
  plazo_minutos: number;
  guion: string | null;
  mensaje_whatsapp: string | null;
  orden: number;
}

export interface TareaCrm {
  id: string;
  empresa_id: string;
  regla_clave: string | null;
  titulo: string;
  detalle: string | null;
  prioridad: number;
  estado: EstadoTarea;
  vence_at: string;
  origen: 'regla' | 'manual' | 'ai';
  intentos: number;
  resultado: string | null;
  nota_cierre: string | null;
  cerrada_at: string | null;
  created_at: string;
  responsable_id: string | null;
  responsable_nombre: string | null;
  empresa_nombre: string;
  telefono: string | null;
  lada: string | null;
  email: string | null;
  licencia: string | null;
  empresa_alta: string;
  suscripcion_estado: string;
  demo_fin: string | null;
  periodo_fin: string | null;
  acceso_bloqueado: boolean;
  ultimo_acceso: string | null;
  usuarios: number;
  productos: number;
  clientes: number;
  ventas_30d: number;
  ultima_venta: string | null;
  pagos: number;
  ultima_actividad: { tipo: string; resultado: string | null; nota: string | null; created_at: string } | null;
}

export interface PanelTareas {
  generated_at: string;
  metricas: { pendientes: number; vencidas: number; para_hoy: number; hechas_hoy: number; sin_asignar: number };
  responsables: { id: string; name: string }[];
  reglas: ReglaCrm[];
  tareas: TareaCrm[];
}

export const RESULTADOS_CIERRE = [
  'Interesado: manda sus datos',
  'Cargamos sus productos',
  'Capacitación agendada',
  'Pagó / renovó',
  'Actualizó tarjeta',
  'Resuelto en la llamada',
  'No interesado',
  'Número equivocado',
] as const;

export const RESULTADOS_CONTACTO = ['No contestó', 'Buzón', 'Pidió que llame después', 'Dejé mensaje'] as const;

/** Texto corto de cuándo vence: «vencida hace 2 h», «en 15 min», «mañana 09:00». */
export function etiquetaVencimiento(venceAt: string, ahora: Date = new Date()): { texto: string; vencida: boolean } {
  const diffMin = Math.round((new Date(venceAt).getTime() - ahora.getTime()) / 60000);
  const abs = Math.abs(diffMin);
  const cantidad = abs < 60 ? `${abs} min` : abs < 1440 ? `${Math.round(abs / 60)} h` : `${Math.round(abs / 1440)} d`;
  if (diffMin < 0) return { texto: `Vencida hace ${cantidad}`, vencida: true };
  if (diffMin === 0) return { texto: 'Ahora', vencida: false };
  return { texto: `En ${cantidad}`, vencida: false };
}

export function nivelPrioridad(p: number): 'urgente' | 'alta' | 'normal' {
  if (p >= 90) return 'urgente';
  if (p >= 75) return 'alta';
  return 'normal';
}

/** Solo dígitos; antepone la lada si el número es de 10 dígitos. */
export function telefonoInternacional(telefono: string | null, lada: string | null): string | null {
  const digitos = (telefono ?? '').replace(/\D/g, '');
  if (digitos.length < 7) return null;
  const l = (lada ?? '52').replace(/\D/g, '') || '52';
  return digitos.length === 10 ? `${l}${digitos}` : digitos;
}

/** Sustituye {empresa} y {asesor} en guiones y mensajes. */
export function rellenarPlantilla(texto: string | null, datos: { empresa: string; asesor?: string | null }): string {
  return (texto ?? '')
    .split('{empresa}').join(datos.empresa)
    .split('{asesor}').join(datos.asesor || 'tu asesor');
}

export function enlaceWhatsApp(telefono: string | null, lada: string | null, mensaje: string): string | null {
  const tel = telefonoInternacional(telefono, lada);
  if (!tel) return null;
  return `https://wa.me/${tel}${mensaje ? `?text=${encodeURIComponent(mensaje)}` : ''}`;
}

/** Atajos de reprogramación; «mañana 9:00» en hora local del navegador. */
export function fechaReprogramar(opcion: '1h' | '3h' | 'manana' | '3d', ahora: Date = new Date()): Date {
  const d = new Date(ahora);
  if (opcion === '1h') d.setHours(d.getHours() + 1);
  else if (opcion === '3h') d.setHours(d.getHours() + 3);
  else if (opcion === 'manana') { d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); }
  else { d.setDate(d.getDate() + 3); d.setHours(9, 0, 0, 0); }
  return d;
}

export function filtrarTareas(
  tareas: TareaCrm[],
  f: { responsable: string; regla: string; texto: string },
): TareaCrm[] {
  const q = f.texto.trim().toLowerCase();
  return tareas.filter(t =>
    (f.responsable === 'todos' || (f.responsable === 'sin' ? !t.responsable_id : t.responsable_id === f.responsable))
    && (f.regla === 'todas' || (f.regla === 'manual' ? !t.regla_clave : t.regla_clave === f.regla))
    && (!q || t.titulo.toLowerCase().includes(q) || t.empresa_nombre.toLowerCase().includes(q) || (t.telefono ?? '').includes(q)),
  );
}

export const SUSCRIPCION_LABEL: Record<string, string> = {
  trial: 'Demo', active: 'Activa', past_due: 'Pago vencido', pendiente_pago: 'Pago pendiente',
  suspended: 'Suspendida', cancelled: 'Cancelada', pending_payment_method: 'Sin tarjeta', sin_suscripcion: 'Sin suscripción',
};

/** Días completos entre una fecha y ahora (positivo = pasado). null si no hay fecha. */
export function diasDesde(fecha: string | null, ahora: Date = new Date()): number | null {
  if (!fecha) return null;
  return Math.floor((ahora.getTime() - new Date(fecha).getTime()) / 86400000);
}

/** Valor para ordenar cada columna de la tabla de «Mi día». */
export function valorOrdenTarea(t: TareaCrm, key: string): string | number | null {
  switch (key) {
    case 'empresa': return t.empresa_nombre.toLowerCase();
    case 'tipo': return t.regla_clave ?? 'manual';
    case 'alta': return new Date(t.empresa_alta).getTime();
    case 'licencia': return t.suscripcion_estado;
    case 'demo_fin': return t.demo_fin ? new Date(t.demo_fin).getTime() : null;
    case 'ultimo_acceso': return t.ultimo_acceso ? new Date(t.ultimo_acceso).getTime() : null;
    case 'vence': return new Date(t.vence_at).getTime();
    case 'responsable': return (t.responsable_nombre ?? '').toLowerCase();
    case 'cerrada': return t.cerrada_at ? new Date(t.cerrada_at).getTime() : null;
    default: {
      const v = (t as unknown as Record<string, unknown>)[key];
      return typeof v === 'number' || typeof v === 'string' ? v : null;
    }
  }
}
