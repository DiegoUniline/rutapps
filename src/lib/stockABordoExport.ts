/**
 * Exportar el stock a bordo de la app móvil (Stock → Disponible para vender):
 * ticket térmico, Excel y PDF. Muestra quién imprime (usuario con la sesión abierta
 * en el dispositivo), el almacén de ruta y la fecha/hora.
 *
 * El ticket usa el mismo motor que el ticket de venta (`ticketLayout`): encabezado
 * de empresa del diseñador, columnas fijas, ESC/POS o PDF por código (D-051).
 */
import type { TicketEmpresa } from './ticketHtml';
import { construirEncabezadoTicket, resolverOpcionesTicket, MARCA_RUTAPP, type RenglonTicket } from './ticketModelo';
import type { DocumentoTicket } from './ticketLayout';
import type { ExportColumn } from './exportUtils';

export interface StockABordoLinea {
  codigo: string;
  nombre: string;
  unidad: string;
  cantidad: number;
}

export interface StockABordoDatos {
  empresa: TicketEmpresa;
  almacenNombre: string;
  /** Usuario con la sesión abierta en el dispositivo que imprime. */
  impresoPor: string;
  /** Fecha y hora de impresión ya formateada (dd/mm/aaaa hh:mm). */
  fechaHora: string;
  lineas: StockABordoLinea[];
}

/** Solo lo que está a bordo: cantidad distinta de 0, ordenado por nombre. */
export function lineasStockABordo(
  productos: { codigo?: string | null; nombre?: string | null; stockRuta?: number | null; unidades?: { abreviatura?: string | null } | null }[],
): StockABordoLinea[] {
  return productos
    .filter(p => Number(p.stockRuta ?? 0) !== 0)
    .map(p => ({
      codigo: p.codigo ?? '',
      nombre: p.nombre ?? '',
      unidad: p.unidades?.abreviatura || 'pz',
      cantidad: Number(p.stockRuta ?? 0),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export function totalPiezas(lineas: StockABordoLinea[]): number {
  return lineas.reduce((s, l) => s + l.cantidad, 0);
}

/** dd/mm/aaaa hh:mm en hora local del dispositivo. */
export function fechaHoraImpresion(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function construirDocumentoStockABordo(data: StockABordoDatos): DocumentoTicket {
  const opciones = resolverOpcionesTicket(data.empresa.ticket_campos);
  const c: RenglonTicket[] = [];
  const sep = () => c.push({ tipo: 'separador' });

  sep();
  c.push({ tipo: 'titulo', texto: 'STOCK A BORDO' });
  c.push({ tipo: 'texto', texto: `Almacen: ${data.almacenNombre}`, modo: 'envolver' });
  c.push({ tipo: 'texto', texto: `Impreso por: ${data.impresoPor}`, modo: 'envolver' });
  c.push({ tipo: 'texto', texto: `Fecha: ${data.fechaHora}`, modo: 'recortar' });
  sep();
  c.push({ tipo: 'par', izq: 'PRODUCTO', der: 'CANT', negrita: true });
  sep();
  for (const l of data.lineas) {
    c.push({ tipo: 'producto', texto: l.nombre, importe: `${l.cantidad} ${l.unidad}`, gratis: false });
    if (l.codigo) c.push({ tipo: 'detalle', partes: [{ texto: l.codigo }] });
  }
  if (data.lineas.length === 0) c.push({ tipo: 'texto', texto: 'Sin productos a bordo', modo: 'recortar' });
  sep();
  c.push({ tipo: 'par', izq: 'Productos', der: String(data.lineas.length) });
  c.push({ tipo: 'par', izq: 'Total piezas', der: String(totalPiezas(data.lineas)), negrita: true });
  sep();
  c.push({ tipo: 'blanco' });
  c.push({ tipo: 'blanco' });
  c.push({ tipo: 'firmas', izq: 'Vendedor', der: 'Supervisor' });
  c.push({ tipo: 'blanco' });

  return {
    encabezado: construirEncabezadoTicket(data.empresa, opciones),
    cuerpo: c,
    pie: [],
    marca: MARCA_RUTAPP,
  };
}

/** Columnas y filas para Excel/PDF (`exportUtils`). */
export const COLUMNAS_STOCK_A_BORDO: ExportColumn[] = [
  { key: 'codigo', header: 'Código', width: 14 },
  { key: 'nombre', header: 'Producto', width: 40 },
  { key: 'unidad', header: 'Unidad', width: 10, align: 'center' },
  { key: 'cantidad', header: 'Cantidad', width: 12, format: 'number', align: 'right' },
];

export function nombreArchivoStockABordo(almacenNombre: string, d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  const limpio = almacenNombre.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  return `Stock_a_bordo_${limpio || 'ruta'}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}
