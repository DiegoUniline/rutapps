import { roundMoney } from '@/lib/utils';

type PagoAplicado = {
  monto_aplicado?: number | null;
  cobros?: { status?: string | null } | null;
};

/** Saldo posterior a una edición, basado solo en cobros realmente aplicados. */
export function saldoVentaTrasEditar(totalNuevo: number, pagos: PagoAplicado[]): number {
  const pagadoActivo = pagos.reduce((sum, pago) => {
    if ((pago.cobros?.status ?? 'activo') === 'cancelado') return sum;
    return sum + (Number(pago.monto_aplicado) || 0);
  }, 0);
  return roundMoney(Math.max(0, totalNuevo - pagadoActivo));
}

/**
 * Saldo que se puede cobrar en el detalle de la venta. Sin señal, la copia local de la venta
 * conserva saldo = total aunque su cobro ya esté guardado en el teléfono (el saldo real lo
 * calcula el servidor). Se toma el menor entre el saldo guardado y total − cobros activos
 * aplicados: nunca sube el saldo, solo evita volver a cobrar lo ya cobrado.
 */
export function saldoCobrableVenta(
  venta: { total?: number | null; saldo_pendiente?: number | null } | null | undefined,
  pagos: PagoAplicado[] | null | undefined,
): number {
  const guardado = roundMoney(Math.max(0, Number(venta?.saldo_pendiente) || 0));
  if (!venta || !pagos) return guardado;
  return Math.min(guardado, saldoVentaTrasEditar(Number(venta.total) || 0, pagos));
}
