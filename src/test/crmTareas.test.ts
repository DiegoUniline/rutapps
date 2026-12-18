import { describe, expect, it } from 'vitest';
import {
  enlaceWhatsApp,
  etiquetaVencimiento,
  fechaReprogramar,
  filtrarTareas,
  nivelPrioridad,
  rellenarPlantilla,
  diasDesde,
  grupoTarea,
  cumpleFiltroRapido,
  etiquetaLicencia,
  motivoTarea,
  agruparPorEmpresa,
  valorOrdenTarea,
  telefonoInternacional,
  type TareaCrm,
} from '@/lib/crmTareas';

const ahora = new Date('2026-12-04T15:00:00Z');

const base: TareaCrm = {
  id: '1', empresa_id: 'e1', regla_clave: 'demo_nueva', titulo: 'Demo nueva · Abarrotes Luna', detalle: null,
  prioridad: 95, estado: 'pendiente', vence_at: '2026-12-04T15:15:00Z', origen: 'regla', intentos: 0,
  resultado: null, nota_cierre: null, cerrada_at: null, created_at: '2026-12-04T15:00:00Z',
  responsable_id: null, responsable_nombre: null, empresa_nombre: 'Abarrotes Luna', telefono: '33 1234 5678',
  lada: '52', email: null, licencia: null, ultima_actividad: null,
  empresa_alta: '2026-12-01T15:00:00Z', suscripcion_estado: 'trial', demo_fin: '2026-12-08T15:00:00Z', periodo_fin: null,
  acceso_bloqueado: false, ultimo_acceso: null, usuarios: 1, productos: 0, clientes: 0, ventas_30d: 0, ultima_venta: null, pagos: 0,
};

describe('crmTareas', () => {
  it('etiqueta de vencimiento', () => {
    expect(etiquetaVencimiento('2026-12-04T15:15:00Z', ahora)).toEqual({ texto: 'En 15 min', vencida: false });
    expect(etiquetaVencimiento('2026-12-04T13:00:00Z', ahora)).toEqual({ texto: 'Vencida hace 2 h', vencida: true });
    expect(etiquetaVencimiento('2026-12-07T15:00:00Z', ahora).texto).toBe('En 3 d');
  });

  it('nivel de prioridad', () => {
    expect(nivelPrioridad(95)).toBe('urgente');
    expect(nivelPrioridad(80)).toBe('alta');
    expect(nivelPrioridad(50)).toBe('normal');
  });

  it('teléfono internacional y WhatsApp', () => {
    expect(telefonoInternacional('33 1234 5678', '52')).toBe('523312345678');
    expect(telefonoInternacional('504 9999 9999', '504')).toBe('50499999999');
    expect(telefonoInternacional('', '52')).toBeNull();
    expect(enlaceWhatsApp('3312345678', null, 'Hola Luna')).toBe('https://wa.me/523312345678?text=Hola%20Luna');
  });

  it('plantilla', () => {
    expect(rellenarPlantilla('Hola {empresa}, soy {asesor}', { empresa: 'Luna', asesor: 'Ana' })).toBe('Hola Luna, soy Ana');
    expect(rellenarPlantilla(null, { empresa: 'Luna' })).toBe('');
  });

  it('reprogramar mañana a las 9', () => {
    const d = fechaReprogramar('manana', new Date(2026, 11, 4, 18, 30));
    expect([d.getDate(), d.getHours(), d.getMinutes()]).toEqual([5, 9, 0]);
  });

  it('filtros', () => {
    const otra = { ...base, id: '2', regla_clave: null, responsable_id: 'p1', empresa_nombre: 'Dulces Sol', titulo: 'Referidos' };
    expect(filtrarTareas([base, otra], { responsable: 'sin', regla: 'todas', texto: '' })).toHaveLength(1);
    expect(filtrarTareas([base, otra], { responsable: 'todos', regla: 'manual', texto: '' })[0].id).toBe('2');
    expect(filtrarTareas([base, otra], { responsable: 'todos', regla: 'todas', texto: 'luna' })[0].id).toBe('1');
  });

  it('días desde y valores de orden', () => {
    expect(diasDesde('2026-12-01T15:00:00Z', ahora)).toBe(3);
    expect(diasDesde(null, ahora)).toBeNull();
    expect(valorOrdenTarea(base, 'empresa')).toBe('abarrotes luna');
    expect(valorOrdenTarea(base, 'productos')).toBe(0);
    expect(valorOrdenTarea(base, 'ultimo_acceso')).toBeNull();
    expect(valorOrdenTarea({ ...base, regla_clave: null }, 'tipo')).toBe('manual');
  });

  it('grupos', () => {
    expect(grupoTarea({ ...base, regla_clave: 'demo_nueva' }, ahora)).toBe('nuevas');
    expect(grupoTarea({ ...base, regla_clave: 'demo_sin_productos', empresa_alta: '2026-12-02T15:00:00Z' }, ahora)).toBe('nuevas');
    expect(grupoTarea({ ...base, regla_clave: 'demo_sin_productos', empresa_alta: '2026-11-01T15:00:00Z' }, ahora)).toBe('sin_usar');
    expect(grupoTarea({ ...base, regla_clave: 'demo_por_cobrar' }, ahora)).toBe('por_cobrar');
    expect(grupoTarea({ ...base, regla_clave: 'pago_dia7' }, ahora)).toBe('pagaron');
    expect(grupoTarea({ ...base, regla_clave: 'tarjeta_rechazada' }, ahora)).toBe('rechazado');
    expect(grupoTarea({ ...base, regla_clave: 'cancelacion' }, ahora)).toBe('riesgo');
    expect(grupoTarea({ ...base, regla_clave: null }, ahora)).toBe('otras');
  });

  it('filtros rápidos', () => {
    expect(cumpleFiltroRapido(base, 'nunca_vendio')).toBe(true);
    expect(cumpleFiltroRapido({ ...base, ultima_venta: '2026-12-01T00:00:00Z' }, 'nunca_vendio')).toBe(false);
    expect(cumpleFiltroRapido(base, 'sin_productos')).toBe(true);
    expect(cumpleFiltroRapido(base, 'nunca_entro')).toBe(true);
    expect(cumpleFiltroRapido({ ...base, responsable_id: 'p1' }, 'mias', 'p1')).toBe(true);
    expect(cumpleFiltroRapido(base, 'mias', null)).toBe(false);
  });

  it('licencia y motivo', () => {
    expect(etiquetaLicencia(base, ahora)).toEqual({ texto: 'Demo · 4 d', tono: 'demo' });
    expect(etiquetaLicencia({ ...base, demo_fin: '2026-11-24T15:00:00Z' }, ahora).texto).toBe('Demo vencida hace 10 d');
    expect(etiquetaLicencia({ ...base, pagos: 2, suscripcion_estado: 'past_due' }, ahora).tono).toBe('alerta');
    expect(motivoTarea({ ...base, regla_clave: 'demo_sin_productos' }, ahora)).toContain('0 productos');
    expect(motivoTarea({ ...base, regla_clave: 'demo_por_cobrar', demo_fin: '2026-11-24T15:00:00Z' }, ahora)).toContain('venció hace 10 d');
  });

  it('una fila por empresa', () => {
    const otra = { ...base, id: '2', regla_clave: 'demo_rescate', prioridad: 75 };
    const otraEmpresa = { ...base, id: '3', empresa_id: 'e2' };
    const filas = agruparPorEmpresa([otra, base, otraEmpresa]);
    expect(filas).toHaveLength(2);
    expect(filas[0].principal.id).toBe('1');
    expect(filas[0].todas.map(t => t.id)).toEqual(['2', '1']);
  });
});
