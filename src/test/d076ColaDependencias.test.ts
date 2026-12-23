import { describe, it, expect } from 'vitest';
import { padresPendientes, esperaASuPadre, ventasConCobroEnCola } from '@/lib/colaDependencias';
import { COLA_REGISTRAR_VENTA_RUTA } from '@/lib/pendientesLocales';

const it_ = (table: string, operation: any, data: any, keyValue = '') => ({ table, operation, data, keyValue });

describe('D-076 dependencias de la cola', () => {
  const cola = [
    it_('ventas', 'insert', { id: 'v1', total: 502.01 }, 'v1'),
    it_('cobros', 'insert', { id: 'c1', monto: 502.01 }, 'c1'),
    it_('venta_lineas', 'insert-many', [{ id: 'l1', venta_id: 'v1' }, { id: 'l2', venta_id: 'v1' }]),
    it_('cobro_aplicaciones', 'insert', { id: 'a1', cobro_id: 'c1', venta_id: 'v1', monto_aplicado: 502.01 }, 'a1'),
    it_('visitas', 'insert', { id: 'vi1', venta_id: 'v1' }, 'vi1'),
    it_('ventas', 'update', { id: 'v9', status: 'confirmado' }, 'v9'),
  ];

  it('identifica las altas pendientes de venta y cobro (no los updates)', () => {
    const p = padresPendientes(cola);
    expect([...p.ventas]).toEqual(['v1']);
    expect([...p.cobros]).toEqual(['c1']);
  });

  it('los hijos esperan mientras su venta o su cobro no suben', () => {
    const p = padresPendientes(cola);
    expect(esperaASuPadre(cola[0], p)).toBe(false); // la venta misma
    expect(esperaASuPadre(cola[1], p)).toBe(false); // el cobro no depende de la venta
    expect(esperaASuPadre(cola[2], p)).toBe(true);  // renglones
    expect(esperaASuPadre(cola[3], p)).toBe(true);  // aplicación
    expect(esperaASuPadre(cola[4], p)).toBe(true);  // visita
  });

  it('cuando la venta ya subió, la aplicación espera solo a su cobro', () => {
    const resto = cola.filter(i => i.table !== 'ventas');
    const p = padresPendientes(resto);
    expect(esperaASuPadre(cola[3], p)).toBe(true);
    const sinCobro = resto.filter(i => i.table !== 'cobros');
    expect(esperaASuPadre(cola[3], padresPendientes(sinCobro))).toBe(false);
    expect(esperaASuPadre(cola[2], padresPendientes(sinCobro))).toBe(false);
  });

  it('venta por RPC: sus hijos sueltos (visita) esperan a la RPC', () => {
    const rpc = it_(COLA_REGISTRAR_VENTA_RUTA, 'rpc', { p_venta: { venta: { id: 'v2' }, cobros: [{ id: 'c2', aplicaciones: [{ venta_id: 'v2' }, { venta_id: 'v3' }] }] } });
    const visita = it_('visitas', 'insert', { id: 'vi2', venta_id: 'v2' });
    const p = padresPendientes([rpc, visita]);
    expect(esperaASuPadre(visita, p)).toBe(true);
    expect(esperaASuPadre(rpc, p)).toBe(false);
    expect([...ventasConCobroEnCola([rpc], ['v2', 'v3', 'v4'])].sort()).toEqual(['v2', 'v3']);
  });

  it('cobro en cola por venta (bloquea cobrar dos veces)', () => {
    expect([...ventasConCobroEnCola(cola, ['v1', 'v9'])]).toEqual(['v1']);
    expect(ventasConCobroEnCola(cola, ['v9']).size).toBe(0);
    expect(ventasConCobroEnCola(cola, []).size).toBe(0);
  });
});
