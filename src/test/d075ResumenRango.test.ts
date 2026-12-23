import { describe, it, expect } from 'vitest';
import {
  coberturaLocalDesde, rangoFueraDeCobertura, combinarServidorLocal, avisoCobertura, rangoAmpliado,
} from '@/lib/resumenRango';

describe('D-075 Resumen por rango', () => {
  const hoy = '2026-12-23';

  it('cobertura local de 15 días', () => {
    expect(coberturaLocalDesde(hoy)).toBe('2026-12-08');
    expect(coberturaLocalDesde('2027-01-05')).toBe('2026-12-21');
  });

  it('solo pide servidor si el rango empieza antes de lo guardado', () => {
    expect(rangoFueraDeCobertura('2026-12-23', hoy)).toBe(false); // Hoy
    expect(rangoFueraDeCobertura('2026-12-17', hoy)).toBe(false); // 7 días
    expect(rangoFueraDeCobertura('2026-12-08', hoy)).toBe(false);
    expect(rangoFueraDeCobertura('2026-12-07', hoy)).toBe(true);
    expect(rangoFueraDeCobertura('2026-11-24', hoy)).toBe(true); // 30 días
    expect(rangoFueraDeCobertura('2026-12-01', hoy)).toBe(true); // Este mes
    expect(rangoFueraDeCobertura('', hoy)).toBe(false);
  });

  it('combina sin duplicados; gana el servidor salvo lo pendiente de subir', () => {
    const servidor = [
      { id: 'a', total: 10 },
      { id: 'b', total: 20, saldo: 0 },
    ];
    const local = [
      { id: 'b', total: 20, saldo: 20 },          // copia vieja: gana servidor
      { id: 'c', total: 5, _offline: true },      // aún no sube: se agrega
      { id: 'a', total: 99, _offline: true },     // editada sin conexión: gana local
      { id: 'd', total: 7 },                      // local que el servidor no trajo: se agrega
    ];
    const r = combinarServidorLocal<any>(servidor, local);
    const porId = Object.fromEntries(r.map(x => [x.id, x]));
    expect(r).toHaveLength(4);
    expect(porId.a.total).toBe(99);
    expect(porId.b.saldo).toBe(0);
    expect(porId.c.total).toBe(5);
    expect(porId.d.total).toBe(7);
  });

  it('aviso de cobertura solo sin conexión o con error, y solo fuera de cobertura', () => {
    expect(avisoCobertura('2026-11-24', hoy, 'sin_conexion')).toBe('Sin conexión: solo se muestran registros desde 08/12/2026');
    expect(avisoCobertura('2026-11-24', hoy, 'error')).toMatch(/No se pudo consultar el servidor: solo se muestran registros desde 08\/12\/2026/);
    expect(avisoCobertura('2026-11-24', hoy, 'servidor')).toBeNull();
    expect(avisoCobertura('2026-12-17', hoy, 'sin_conexion')).toBeNull();
  });

  it('rango ampliado para fechas con hora', () => {
    expect(rangoAmpliado('2026-12-01', '2026-12-31')).toEqual({ desde: '2026-11-30', hasta: '2027-01-02' });
  });
});
