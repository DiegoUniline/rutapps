import { toast } from 'sonner';
import { buildTicketHTML, documentoTicketHTML, type TicketData } from '@/lib/ticketHtml';
import { buildEscPosBytes, buildEscPosBytesDocumento, type OpcionesEscPos } from '@/lib/escpos';
import type { DocumentoTicket } from '@/lib/ticketLayout';
import { columnasTicket } from '@/lib/ticketPdf';
import { isBluetoothAvailable, connectPrinter, sendBytes, getConnectedPrinterName } from '@/lib/bluetoothPrinter';
import { getAgentStatus, printAgentBytes, getAgentMargen } from '@/lib/desktopPrintAgent';


interface PrintOptions {
  ticketAncho?: string;
}

/**
 * Print a thermal ticket via BLE ESC/POS, falling back to PNG share/download.
 */
export async function printTicket(td: TicketData, opts: PrintOptions = {}) {
  const ticketAncho = opts.ticketAncho ?? '58';
  await imprimirTermico({
    ticketAncho,
    bytes: (o) => buildEscPosBytes(td, o),
    html: () => buildTicketHTML(td, { ticketAncho, forPrint: true }),
    titulo: `Ticket ${td.folio}`,
  });
}

/**
 * Imprime cualquier documento de ticket (p. ej. stock a bordo) por el mismo camino
 * que el ticket de venta: agente de escritorio, Bluetooth o diálogo del navegador.
 */
export async function printDocumentoTicket(documento: DocumentoTicket, opts: PrintOptions & { titulo: string }) {
  const ticketAncho = opts.ticketAncho ?? '58';
  await imprimirTermico({
    ticketAncho,
    bytes: (o) => buildEscPosBytesDocumento(documento, o),
    html: () => documentoTicketHTML(documento, { columnas: columnasTicket(ticketAncho) }),
    titulo: opts.titulo,
  });
}

async function imprimirTermico(p: {
  ticketAncho: string;
  bytes: (o: OpcionesEscPos) => Promise<Uint8Array>;
  html: () => string;
  titulo: string;
}) {
  const { ticketAncho } = p;

  // ── 0) Escritorio: agente local Rutapp Impresora (cable/USB) ──
  const agent = await getAgentStatus();
  if (agent?.printer) {
    try {
      toast.loading(`Imprimiendo en ${agent.printer}…`, { id: 'agent-print' });
      const escposBytes = await p.bytes({ ticketAncho: agent.ancho, logoMaxWidth: agent.ancho === '58' ? 160 : 192, margenIzqCols: getAgentMargen() });
      await printAgentBytes(escposBytes);
      toast.success(`Impreso en ${agent.printer}`, { id: 'agent-print' });
      return;
    } catch (err) {
      const msg = (err as Error)?.message ?? 'error';
      console.warn('[Print] Agent failed:', msg);
      toast.error(`Rutapp Impresora: ${msg}`, { id: 'agent-print' });
    }
  }

  // ── 1) Try Bluetooth ESC/POS ──
  if (isBluetoothAvailable()) {
    try {
      const printerName = getConnectedPrinterName();
      toast.loading(printerName ? `Imprimiendo en ${printerName}…` : 'Conectando impresora…', { id: 'bt-print' });
      const conn = await connectPrinter();
      const escposBytes = await p.bytes({ ticketAncho });
      await sendBytes(conn, escposBytes);
      toast.success(`Impreso en ${conn.device.name ?? 'impresora BLE'}`, { id: 'bt-print' });
      return;
    } catch (err: any) {
      const msg = err?.message ?? '';
      if (err?.name === 'NotFoundError' || msg.includes('cancelled') || msg.includes('User cancelled')) {
        toast.dismiss('bt-print');
        return;
      }
      // Preview iframe blocks Web Bluetooth via Permissions Policy.
      // Don't silently open the browser print dialog (looks like a PDF) — tell the user.
      if (msg.includes('permissions policy') || msg.includes('disallowed')) {
        toast.error('Bluetooth bloqueado en la vista previa. Abre la app publicada (rutapp.mx) para imprimir por Bluetooth.', { id: 'bt-print', duration: 6000 });
        return;
      }
      console.warn('[Print] BT failed, falling back to browser print:', msg);
      toast.error('Impresora no disponible, abriendo diálogo de impresión…', { id: 'bt-print' });
    }
  }


  // ── 2) Fallback: browser print dialog ──
  const html = p.html();

  // Iframe + print() del navegador (mismo HTML del modelo único; sin capturas)
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.left = '-9999px';
  iframe.style.top = '0';
  iframe.style.width = '420px';
  iframe.style.height = '800px';
  iframe.style.border = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument ?? iframe.contentWindow?.document;
  if (!doc) {
    toast.error('No se pudo abrir ventana de impresión');
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${p.titulo}</title><style>@media print{@page{margin:0}body{margin:0}}</style></head><body>${html}</body></html>`);
  doc.close();

  // Wait for content to render, then print
  await new Promise(r => setTimeout(r, 300));

  try {
    iframe.contentWindow?.focus();
    iframe.contentWindow?.print();
  } catch {
    // Some browsers block iframe print — fallback to new window
    const win = window.open('', '_blank', 'width=420,height=600');
    if (win) {
      win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${p.titulo}</title><style>@media print{@page{margin:0}body{margin:0}}</style></head><body>${html}</body></html>`);
      win.document.close();
      setTimeout(() => { win.focus(); win.print(); }, 300);
    } else {
      toast.error('No se pudo abrir ventana de impresión');
    }
  }

  // Clean up iframe after a delay
  setTimeout(() => {
    try { document.body.removeChild(iframe); } catch {}
  }, 2000);
}

/**
 * Build TicketData from common venta fields.
 */
export function buildTicketDataFromVenta(params: {
  empresa: any;
  venta: {
    folio?: string | null;
    fecha: string;
    subtotal?: number;
    descuento_total?: number | null;
    iva_total?: number;
    ieps_total?: number;
    total?: number;
    saldo_pendiente?: number;
    condicion_pago?: string;
    metodo_pago?: string;
    status?: string | null;
  };
  clienteNombre: string;
  clienteRfc?: string | null;
  clienteTelefono?: string | null;
  clienteDireccion?: string | null;
  vendedorNombre?: string;
  vendedorTelefono?: string | null;
  lineas: Array<{
    nombre: string;
    codigo?: string | null;
    cantidad: number;
    precio_unitario: number;
    total: number;
    iva_monto?: number;
    ieps_monto?: number;
    descuento_pct?: number;
    producto_id?: string;
    precio_sugerido_publico?: number;
    precio_lista_unitario?: number | null;
    descuento_promocion_monto?: number;
    descuento_manual_monto?: number;
    iva_pct?: number;
    ieps_pct?: number;
  }>;
  montoRecibido?: number;
  cambio?: number;
  promociones?: { descripcion: string; descuento: number; producto_id?: string; tipo?: string; cantidad_gratis?: number }[];
  saldoAnterior?: number;
  pagoAplicado?: number;
  saldoNuevo?: number;
  pagos?: { metodo: string; monto: number; referencia?: string | null }[];
  devoluciones?: { nombre: string; cantidad: number; motivo: string; accion: string; monto?: number; destino?: string | null }[];
}): TicketData {
  const { empresa, venta, clienteNombre, lineas } = params;
  return {
    empresa: {
      nombre: empresa?.nombre ?? '',
      rfc: empresa?.rfc ?? null,
      razon_social: empresa?.razon_social ?? null,
      telefono: empresa?.telefono ?? null,
      direccion: empresa?.direccion ?? null,
      colonia: empresa?.colonia ?? null,
      ciudad: empresa?.ciudad ?? null,
      estado: empresa?.estado ?? null,
      cp: empresa?.cp ?? null,
      email: empresa?.email ?? null,
      logo_url: empresa?.logo_url ?? null,
      moneda: empresa?.moneda ?? 'MXN',
      notas_ticket: empresa?.notas_ticket ?? null,
      ticket_campos: empresa?.ticket_campos ?? null,
    },
    folio: venta.folio ?? 'Sin folio',
    fecha: venta.fecha,
    clienteNombre,
    clienteRfc: params.clienteRfc ?? null,
    clienteTelefono: params.clienteTelefono ?? null,
    clienteDireccion: params.clienteDireccion ?? null,
    vendedorNombre: params.vendedorNombre,
    vendedorTelefono: params.vendedorTelefono ?? null,
    lineas: lineas.map(l => ({
      nombre: l.nombre,
      codigo: l.codigo ?? null,
      cantidad: l.cantidad,
      precio: l.precio_unitario,
      total: l.total,
      iva_monto: l.iva_monto ?? 0,
      ieps_monto: l.ieps_monto ?? 0,
      descuento_pct: l.descuento_pct ?? 0,
      producto_id: l.producto_id,
      precio_sugerido_publico: l.precio_sugerido_publico,
      precio_lista_unitario: l.precio_lista_unitario,
      descuento_promocion_monto: l.descuento_promocion_monto ?? 0,
      descuento_manual_monto: l.descuento_manual_monto ?? 0,
      iva_pct: l.iva_pct ?? 0,
      ieps_pct: l.ieps_pct ?? 0,
    })),
    subtotal: venta.subtotal ?? 0,
    descuento: venta.descuento_total ?? 0,
    iva: venta.iva_total ?? 0,
    ieps: venta.ieps_total ?? 0,
    total: venta.total ?? 0,
    condicionPago: venta.condicion_pago ?? 'contado',
    metodoPago: venta.metodo_pago,
    montoRecibido: params.montoRecibido,
    cambio: params.cambio,
    saldoAnterior: params.saldoAnterior,
    pagoAplicado: params.pagoAplicado,
    // Saldo de la venta tal como está en la BD (también 0 = pagada): el ticket ya
    // no supone pagado lo de contado sin pagos registrados.
    saldoNuevo: params.saldoNuevo ?? (venta.saldo_pendiente != null ? Math.max(Number(venta.saldo_pendiente) || 0, 0) : undefined),
    promociones: params.promociones,
    pagos: params.pagos,
    devoluciones: params.devoluciones,
    cancelado: venta.status === 'cancelado',
  };
}
