import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 2026-12-01: con «apartar stock en pedidos», el pedido móvil bloqueaba productos con «Vender sin stock».
describe('Pedido móvil con apartado respeta «Vender sin stock»', () => {
  const hook = readFileSync('src/pages/ruta/RutaNuevaVenta/useRutaVenta.ts', 'utf8');
  const step = readFileSync('src/pages/ruta/RutaNuevaVenta/StepProductos.tsx', 'utf8');
  it('getMaxQty: vender sin stock antes que el disponible del apartado', () => {
    const i = hook.indexOf('const getMaxQty = (productoId: string) => {');
    const cuerpo = hook.slice(i, i + 500);
    expect(cuerpo.indexOf('vender_sin_stock')).toBeGreaterThan(-1);
    expect(cuerpo.indexOf('vender_sin_stock')).toBeLessThan(cuerpo.indexOf('apartadoActivoPedido'));
  });
  it('granel y lista del pedido tampoco lo bloquean', () => {
    expect(hook).toMatch(/const noLimit = !!p\.vender_sin_stock;/);
    expect(step).toMatch(/const conStock = disp > 0 \|\| !!p\.vender_sin_stock;/);
    expect(step).toMatch(/\? \(realStock > 0 \|\| !!p\.vender_sin_stock\)/);
  });
});
