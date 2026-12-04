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
  responsables: { id: string; name: string; email?: string | null }[];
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

export type GrupoTarea = 'nuevas' | 'sin_usar' | 'por_cobrar' | 'pagaron' | 'rechazado' | 'riesgo' | 'otras';

export const GRUPOS: { key: GrupoTarea; label: string; ayuda: string; tono: 'red' | 'amber' | 'green' | 'slate' }[] = [
  { key: 'nuevas', label: 'Demos nuevas', ayuda: 'Alta en los últimos 7 días', tono: 'red' },
  { key: 'sin_usar', label: 'Demos sin usar', ayuda: '0 productos o no entra', tono: 'amber' },
  { key: 'por_cobrar', label: 'Por cobrar', ayuda: 'Demo por vencer o vencida sin ventas', tono: 'amber' },
  { key: 'pagaron', label: 'Pagaron', ayuda: 'Bienvenida y capacitación', tono: 'green' },
  { key: 'rechazado', label: 'Pago rechazado', ayuda: 'Cliente con cobro fallido', tono: 'red' },
  { key: 'riesgo', label: 'En riesgo', ayuda: 'Sin ventas 7 d o pidió cancelar', tono: 'red' },
  { key: 'otras', label: 'Otras', ayuda: 'Tareas manuales', tono: 'slate' },
];

/** Grupo de la pantalla según la regla que creó la tarea. */
export function grupoTarea(t: Pick<TareaCrm, 'regla_clave' | 'empresa_alta'>, ahora: Date = new Date()): GrupoTarea {
  switch (t.regla_clave) {
    case 'demo_nueva': return 'nuevas';
    case 'demo_sin_productos':
    case 'demo_rescate':
      return (diasDesde(t.empresa_alta ?? null, ahora) ?? 99) <= 7 && t.regla_clave === 'demo_sin_productos' ? 'nuevas' : 'sin_usar';
    case 'demo_por_vencer':
    case 'demo_por_cobrar': return 'por_cobrar';
    case 'pago_bienvenida':
    case 'pago_dia7':
    case 'pago_dia30': return 'pagaron';
    case 'tarjeta_rechazada': return 'rechazado';
    case 'cliente_riesgo':
    case 'cancelacion': return 'riesgo';
    default: return 'otras';
  }
}

export type FiltroRapido = 'todas' | 'nunca_vendio' | 'sin_productos' | 'nunca_entro' | 'sin_asignar' | 'mias';

export const FILTROS_RAPIDOS: { key: FiltroRapido; label: string }[] = [
  { key: 'todas', label: 'Todas' },
  { key: 'nunca_vendio', label: 'Nunca vendió' },
  { key: 'sin_productos', label: '0 productos' },
  { key: 'nunca_entro', label: 'Nunca entró' },
  { key: 'sin_asignar', label: 'Sin asignar' },
  { key: 'mias', label: 'Mías' },
];

export function cumpleFiltroRapido(t: TareaCrm, f: FiltroRapido, miResponsableId: string | null = null): boolean {
  switch (f) {
    case 'nunca_vendio': return !t.ultima_venta;
    case 'sin_productos': return t.productos === 0;
    case 'nunca_entro': return !t.ultimo_acceso;
    case 'sin_asignar': return !t.responsable_id;
    case 'mias': return !!miResponsableId && t.responsable_id === miResponsableId;
    default: return true;
  }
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

/** Etiqueta corta de licencia: «Demo · 5 d», «Demo · vence 1 d», «Demo vencida», «Activa»… */
export function etiquetaLicencia(t: TareaCrm, ahora: Date = new Date()): { texto: string; tono: 'demo' | 'alerta' | 'ok' | 'neutro' } {
  if (t.pagos === 0) {
    if (!t.demo_fin) return { texto: 'Demo', tono: 'demo' };
    const faltan = -(diasDesde(t.demo_fin, ahora) ?? 0);
    if (faltan < 0) return { texto: `Demo vencida hace ${-faltan} d`, tono: 'alerta' };
    if (faltan <= 2) return { texto: `Demo · vence ${faltan} d`, tono: 'alerta' };
    return { texto: `Demo · ${faltan} d`, tono: 'demo' };
  }
  if (['past_due', 'pendiente_pago', 'suspended'].includes(t.suscripcion_estado)) {
    return { texto: SUSCRIPCION_LABEL[t.suscripcion_estado] ?? t.suscripcion_estado, tono: 'alerta' };
  }
  return { texto: SUSCRIPCION_LABEL[t.suscripcion_estado] ?? t.suscripcion_estado, tono: t.suscripcion_estado === 'active' ? 'ok' : 'neutro' };
}

/** «Por qué» de la tarea, en palabras, con los datos de la empresa. */
export function motivoTarea(t: TareaCrm, ahora: Date = new Date()): string {
  const alta = diasDesde(t.empresa_alta ?? null, ahora) ?? 0;
  const altaTxt = alta === 0 ? 'Se dio de alta hoy' : `Se dio de alta hace ${alta} d`;
  const acceso = diasDesde(t.ultimo_acceso ?? null, ahora);
  const accesoTxt = acceso == null ? 'nunca ha entrado' : `entró hace ${acceso} d`;
  const demoFin = t.demo_fin ? -(diasDesde(t.demo_fin, ahora) ?? 0) : null;
  switch (t.regla_clave) {
    case 'demo_nueva':
      return `${altaTxt} y nadie lo ha contactado. Llamar ya y ofrecer cargar sus productos.`;
    case 'demo_sin_productos':
      return `${altaTxt} y tiene 0 productos. Pedirle su lista y cargarla nosotros.`;
    case 'demo_rescate':
      return `${altaTxt}, ${accesoTxt} y no ha vendido. Rescatar con llamada.`;
    case 'demo_por_vencer':
      return `Su demo vence en ${demoFin ?? 0} d y no ha pagado. Ofrecer plan o cupón.`;
    case 'demo_por_cobrar':
      return `Su demo venció hace ${-(demoFin ?? 0)} d y nunca vendió. Preguntar si quiere contratar; ofrecer cargar sus productos.`;
    case 'pago_bienvenida':
      return 'Acaba de pagar. Dar bienvenida y agendar capacitación.';
    case 'pago_dia7':
      return 'Lleva 7 días como cliente. Acompañar y resolver dudas.';
    case 'pago_dia30':
      return 'Lleva 30 días como cliente. Revisar uso y pedir referidos.';
    case 'tarjeta_rechazada':
      return 'Es cliente y su cobro no pasó. Actualizar tarjeta o pagar por transferencia.';
    case 'cliente_riesgo':
      return `Es cliente y lleva 7 días sin ventas (${accesoTxt}). Llamar para retenerlo.`;
    case 'cancelacion':
      return `Pidió cancelar${t.detalle ? `: ${t.detalle}` : ''}. Llamar para retenerlo.`;
    default:
      return t.detalle || t.titulo;
  }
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

export interface FilaEmpresa {
  /** Tarea que manda en la fila (mayor prioridad). */
  principal: TareaCrm;
  /** Todas las tareas de la empresa en el grupo (incluye la principal). */
  todas: TareaCrm[];
}

/** Una fila por empresa: junta las tareas de la misma empresa (p. ej. «0 productos» y «sin ventas»). */
export function agruparPorEmpresa(tareas: TareaCrm[]): FilaEmpresa[] {
  const filas = new Map<string, FilaEmpresa>();
  for (const t of tareas) {
    const f = filas.get(t.empresa_id);
    if (!f) { filas.set(t.empresa_id, { principal: t, todas: [t] }); continue; }
    f.todas.push(t);
    if (t.prioridad > f.principal.prioridad) f.principal = t;
  }
  return [...filas.values()];
}
