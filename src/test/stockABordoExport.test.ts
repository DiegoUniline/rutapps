import { describe, it, expect } from 'vitest';
import {
  lineasStockABordo, construirDocumentoStockABordo, totalPiezas, fechaHoraImpresion, nombreArchivoStockABordo,
} from '@/lib/stockABordoExport';
import { ticketATexto } from '@/lib/ticketLayout';
import { buildEscPosBytes, buildEscPosBytesDocumento } from '@/lib/escpos';
import { construirModeloTicket } from '@/lib/ticketModelo';

const productos = [
  { codigo: 'B1', nombre: 'Refresco', stockRuta: 12, unidades: { abreviatura: 'pz' } },
  { codigo: 'A1', nombre: 'Agua', stockRuta: 5, unidades: null },
  { codigo: 'C1', nombre: 'Catsup', stockRuta: 0 },
  { codigo: 'D1', nombre: 'Detergente', stockRuta: -2, unidades: { abreviatura: 'kg' } },
];

describe('Stock a bordo — exportar', () => {
  it('solo exporta lo que está a bordo (≠ 0), ordenado por nombre', () => {
    const l = lineasStockABordo(productos);
    expect(l.map(x => x.nombre)).toEqual(['Agua', 'Detergente', 'Refresco']);
    expect(l[0].unidad).toBe('pz');
    expect(totalPiezas(l)).toBe(15);
  });

  it('el ticket muestra almacén, quién imprime, fecha, productos y totales', () => {
    const lineas = lineasStockABordo(productos);
    const doc = construirDocumentoStockABordo({
      empresa: { nombre: 'Multi' }, almacenNombre: 'Almacén Omar', impresoPor: 'Omar Pérez',
      fechaHora: '08/12/2026 10:30', lineas,
    });
    const t = ticketATexto(doc, 32);
    expect(t).toContain('STOCK A BORDO');
    expect(t).toContain('Impreso por: Omar Pérez');
    expect(t).toContain('Almacen: Almacén Omar');
    expect(t).toContain('08/12/2026 10:30');
    expect(t).toMatch(/Refresco\s+12 pz/);
    expect(t).toMatch(/Total piezas\s+15/);
  });

  it('el ESC/POS del ticket de venta no cambia con el refactor', async () => {
    const td: any = {
      empresa: { nombre: 'Multi' }, folio: 'VTA-1', fecha: '2026-12-08', clienteNombre: 'X',
      lineas: [{ nombre: 'Agua', cantidad: 1, precio: 10, total: 10 }], subtotal: 10, iva: 0, total: 10,
    };
    const a = await buildEscPosBytes(td, { ticketAncho: '58' });
    const b = await buildEscPosBytesDocumento(construirModeloTicket(td), { ticketAncho: '58' });
    expect(Array.from(a)).toEqual(Array.from(b));
  });

  it('formatos de fecha y archivo', () => {
    const d = new Date(2026, 11, 8, 9, 5);
    expect(fechaHoraImpresion(d)).toBe('08/12/2026 09:05');
    expect(nombreArchivoStockABordo('Almacén Omar #1', d)).toBe('Stock_a_bordo_Almacen_Omar_1_20261208_0905');
  });
});
