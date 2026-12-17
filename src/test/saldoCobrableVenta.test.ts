import { describe, it, expect } from 'vitest';
import { saldoCobrableVenta } from '@/lib/ventaEditBalance';

// Caso real (Holkan VTA-0073): sin señal, la venta local dice saldo = total ($836)
// aunque su cobro de $836 ya está guardado en el teléfono → se volvía a cobrar.
describe('saldoCobrableVenta', () => {
  const venta = { total: 836, saldo_pendiente: 836 };

  it('sin señal: descuenta el cobro local ya aplicado (no se puede volver a cobrar)', () => {
    expect(saldoCobrableVenta(venta, [{ monto_aplicado: 836, cobros: { status: 'activo' } }])).toBe(0);
  });

  it('aplicación local sin su cobro en caché también cuenta como pagada', () => {
    expect(saldoCobrableVenta(venta, [{ monto_aplicado: 836, cobros: null }])).toBe(0);
  });

  it('cobro cancelado no cuenta: se puede cobrar de nuevo', () => {
    expect(saldoCobrableVenta(venta, [{ monto_aplicado: 836, cobros: { status: 'cancelado' } }])).toBe(836);
  });

  it('abono parcial: queda lo que falta', () => {
    expect(saldoCobrableVenta(venta, [{ monto_aplicado: 300, cobros: { status: 'activo' } }])).toBe(536);
  });

  it('nunca sube el saldo del servidor (devoluciones/notas ya lo bajaron)', () => {
    expect(saldoCobrableVenta({ total: 836, saldo_pendiente: 100 }, [])).toBe(100);
  });

  it('mientras cargan los pagos usa el saldo guardado', () => {
    expect(saldoCobrableVenta(venta, undefined)).toBe(836);
    expect(saldoCobrableVenta(null, [])).toBe(0);
  });
});
