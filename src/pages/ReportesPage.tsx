import { DateRangePicker } from '@/components/shared/DateRangePicker';
import { useState, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import HelpButton from '@/components/HelpButton';
import { HELP } from '@/lib/helpContent';
import { BarChart3, ShoppingCart, Package, Users, TrendingUp, Truck, BoxIcon, RotateCcw, DollarSign, Printer, X, ChevronDown, Filter, UserX } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useReportesData } from '@/hooks/useReportesData';
import { useVendedores } from '@/hooks/useClientes';
import { ReporteResumen } from '@/components/reportes/ReporteResumen';
import { ReporteVentasProducto } from '@/components/reportes/ReporteVentasProducto';
import { ReporteVentasCliente } from '@/components/reportes/ReporteVentasCliente';
import { ReporteVendedores } from '@/components/reportes/ReporteVendedores';
import { ReporteEntregas } from '@/components/reportes/ReporteEntregas';
import { ReporteCargas } from '@/components/reportes/ReporteCargas';
import { ReporteDevoluciones } from '@/components/reportes/ReporteDevoluciones';
import { ReporteUtilidad } from '@/components/reportes/ReporteUtilidad';
import { ReportePromociones } from '@/components/reportes/ReportePromociones';
import { ReporteCuentasPorCobrar } from '@/components/reportes/ReporteCuentasPorCobrar';
import { ReporteSaldoClienteFecha } from '@/components/reportes/ReporteSaldoClienteFecha';
import { ReporteStockFecha } from '@/components/reportes/ReporteStockFecha';
import { ReporteProductoCliente } from '@/components/reportes/ReporteProductoCliente';
import { ReportLayout } from '@/components/reportes/ReportLayout';
import { ResumenGeneralVentas } from '@/components/reportes/ResumenGeneralVentas';
import { ReporteClientesNoVisitados } from '@/components/reportes/ReporteClientesNoVisitados';
import { ReporteComisionesVentas } from '@/components/reportes/ReporteComisionesVentas';
import { ExportButton } from '@/components/ExportButton';
import { exportToExcel, exportToPDF, generarPdfExport, type ExportColumn, type ExportOptions } from '@/lib/exportUtils';
import { abrirPdf } from '@/lib/pdfAcciones';
import { downloadBlob } from '@/lib/mergePdfs';
import type { GeneradorPdfReporte, RegistrarPdfReporte } from '@/hooks/useRegistrarPdfReporte';
import { toast } from 'sonner';
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover';

type ReportTab = 'resumen' | 'ventas_producto' | 'ventas_cliente' | 'producto_cliente' | 'vendedores' | 'entregas' | 'cargas' | 'devoluciones' | 'utilidad' | 'promociones' | 'cuentas_cobrar' | 'saldo_fecha' | 'stock_fecha' | 'no_visitados' | 'comisiones_ventas';

function getExportConfig(tab: ReportTab, data: any, desde: string, hasta: string): ExportOptions | null {
  const dateRange = { from: desde, to: hasta };

  switch (tab) {
    case 'resumen': {
      const columns: ExportColumn[] = [
        { key: 'concepto', header: 'Concepto', width: 20 },
        { key: 'valor', header: 'Valor', format: 'currency', width: 16 },
      ];
      return {
        fileName: 'Reporte_Resumen', title: 'Resumen General', columns, dateRange,
        data: [
          { concepto: 'Ventas', valor: data.totalVentas },
          { concepto: 'Cobros', valor: data.totalCobros },
          { concepto: 'Gastos', valor: data.totalGastos },
          { concepto: 'Ventas entregadas (base utilidad)', valor: data.ventasUtilidad ?? data.totalVentas },
          { concepto: 'Costo mercancía', valor: data.costoTotal },
          { concepto: 'Utilidad bruta', valor: data.utilidadBruta },
          { concepto: 'Utilidad neta', valor: data.utilidadNeta },
          { concepto: 'Por cobrar', valor: data.totalPendiente },
          { concepto: 'Flujo neto', valor: data.totalCobros - data.totalGastos },
        ],
      };
    }
    case 'ventas_producto': {
      const items = data.ventasPorProducto ?? [];
      return {
        fileName: 'Ventas_por_Producto', title: 'Ventas por Producto', dateRange,
        columns: [
          { key: 'codigo', header: 'Código', width: 12 },
          { key: 'nombre', header: 'Producto', width: 30 },
          { key: 'cantidad', header: 'Unidades', format: 'number', width: 10 },
          { key: 'total', header: 'Total', format: 'currency', width: 14 },
          { key: 'utilidad', header: 'Utilidad', format: 'currency', width: 14 },
        ],
        data: items,
        totals: {
          cantidad: items.reduce((s: number, p: any) => s + p.cantidad, 0),
          total: items.reduce((s: number, p: any) => s + p.total, 0),
          utilidad: items.reduce((s: number, p: any) => s + p.utilidad, 0),
        },
      };
    }
    case 'ventas_cliente': {
      const items = data.ventasPorCliente ?? [];
      return {
        fileName: 'Ventas_por_Cliente', title: 'Ventas por Cliente', dateRange,
        columns: [
          { key: 'nombre', header: 'Cliente', width: 30 },
          { key: 'ventas', header: 'Ventas', format: 'number', width: 10 },
          { key: 'total', header: 'Total', format: 'currency', width: 14 },
          { key: 'costo', header: 'Costo', format: 'currency', width: 14 },
          { key: 'utilidad', header: 'Utilidad', format: 'currency', width: 14 },
          { key: 'pendiente', header: 'Pendiente', format: 'currency', width: 14 },
        ],
        data: items,
        totals: {
          ventas: items.reduce((s: number, c: any) => s + c.ventas, 0),
          total: items.reduce((s: number, c: any) => s + c.total, 0),
          costo: items.reduce((s: number, c: any) => s + (c.costo ?? 0), 0),
          utilidad: items.reduce((s: number, c: any) => s + (c.utilidad ?? 0), 0),
          pendiente: items.reduce((s: number, c: any) => s + c.pendiente, 0),
        },
      };
    }
    case 'vendedores': {
      const items = data.topVendedores ?? [];
      return {
        fileName: 'Reporte_Vendedores', title: 'Reporte de Vendedores', dateRange,
        columns: [
          { key: 'nombre', header: 'Vendedor', width: 25 },
          { key: 'ventas', header: 'Ventas', format: 'number', width: 10 },
          { key: 'total', header: 'Total', format: 'currency', width: 14 },
          { key: 'costo', header: 'Costo', format: 'currency', width: 14 },
          { key: 'utilidad', header: 'Utilidad', format: 'currency', width: 14 },
        ],
        data: items,
        totals: {
          ventas: items.reduce((s: number, v: any) => s + v.ventas, 0),
          total: items.reduce((s: number, v: any) => s + v.total, 0),
          costo: items.reduce((s: number, v: any) => s + (v.costo ?? 0), 0),
          utilidad: items.reduce((s: number, v: any) => s + (v.utilidad ?? 0), 0),
        },
      };
    }
    case 'entregas': {
      const items = data.entregas ?? [];
      return {
        fileName: 'Reporte_Entregas', title: 'Reporte de Entregas', dateRange,
        columns: [
          { key: 'folio', header: 'Folio', width: 12 },
          { key: 'fecha', header: 'Fecha', format: 'date', width: 14 },
          { key: 'cliente', header: 'Cliente', width: 25 },
          { key: 'total', header: 'Total', format: 'currency', width: 14 },
          { key: 'status', header: 'Estado', width: 12 },
        ],
        data: items,
      };
    }
    case 'cargas': {
      const items = data.cargas ?? [];
      return {
        fileName: 'Reporte_Cargas', title: 'Reporte de Cargas', dateRange,
        columns: [
          { key: 'fecha', header: 'Fecha', format: 'date', width: 14 },
          { key: 'vendedor', header: 'Vendedor', width: 25 },
          { key: 'productos', header: 'Productos', format: 'number', width: 10 },
          { key: 'status', header: 'Estado', width: 12 },
        ],
        data: items,
      };
    }
    case 'devoluciones': {
      const items = data.devoluciones ?? [];
      return {
        fileName: 'Reporte_Devoluciones', title: 'Reporte de Devoluciones', dateRange,
        columns: [
          { key: 'fecha', header: 'Fecha', format: 'date', width: 14 },
          { key: 'cliente', header: 'Cliente', width: 25 },
          { key: 'producto', header: 'Producto', width: 25 },
          { key: 'cantidad', header: 'Cantidad', format: 'number', width: 10 },
          { key: 'motivo', header: 'Motivo', width: 14 },
        ],
        data: items,
      };
    }
    case 'utilidad': {
      const items = data.utilidadPorProducto ?? data.ventasPorProducto ?? [];
      return {
        fileName: 'Reporte_Utilidad', title: 'Reporte de Utilidad', dateRange,
        columns: [
          { key: 'codigo', header: 'Código', width: 12 },
          { key: 'nombre', header: 'Producto', width: 30 },
          { key: 'costo_total', header: 'Costo', format: 'currency', width: 14 },
          { key: 'total', header: 'Venta', format: 'currency', width: 14 },
          { key: 'utilidad', header: 'Utilidad', format: 'currency', width: 14 },
          { key: 'margen', header: 'Margen %', format: 'percent', width: 10 },
        ],
        data: items.map((p: any) => ({
          ...p,
          costo_total: p.costo_total ?? 0,
          margen: p.total > 0 ? (p.utilidad / p.total) * 100 : 0,
        })),
        totals: {
          total: items.reduce((s: number, p: any) => s + p.total, 0),
          utilidad: items.reduce((s: number, p: any) => s + p.utilidad, 0),
        },
      };
    }
    case 'producto_cliente': {
      const ventaLineas: any[] = data.ventaLineas ?? [];
      // Flatten: one row per client+product
      const map: Record<string, any> = {};
      for (const l of ventaLineas) {
        const cid = l.ventas?.cliente_id ?? 'sin-cliente';
        const pid = l.producto_id ?? '';
        const key = `${cid}__${pid}`;
        if (!map[key]) {
          map[key] = {
            cliente: (l.ventas?.clientes as any)?.nombre ?? 'Sin cliente',
            vendedor: (l.ventas?.vendedores as any)?.nombre ?? '—',
            codigo: (l.productos as any)?.codigo ?? '',
            producto: (l.productos as any)?.nombre ?? '',
            cantidad: 0,
            total: 0,
          };
        }
        map[key].cantidad += l.cantidad ?? 0;
        map[key].total += l.total ?? 0;
      }
      const items = Object.values(map).sort((a: any, b: any) => a.cliente.localeCompare(b.cliente) || b.total - a.total);
      return {
        fileName: 'Producto_por_Cliente', title: 'Producto por Cliente', dateRange,
        columns: [
          { key: 'cliente', header: 'Cliente', width: 25 },
          { key: 'vendedor', header: 'Vendedor', width: 20 },
          { key: 'codigo', header: 'Código', width: 12 },
          { key: 'producto', header: 'Producto', width: 28 },
          { key: 'cantidad', header: 'Uds', format: 'number' as const, width: 10 },
          { key: 'total', header: 'Total', format: 'currency' as const, width: 14 },
        ],
        data: items,
        totals: {
          cantidad: items.reduce((s: number, i: any) => s + i.cantidad, 0),
          total: items.reduce((s: number, i: any) => s + i.total, 0),
        },
      };
    }
    default: return null;
  }
}

export default function ReportesPage() {
  const { empresa } = useAuth();
  const now = new Date();
  // Mes actual en hora local (toISOString usa UTC y de noche cambiaba de día/mes).
  const mesActual = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const ultimoDia = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const [desde, setDesde] = useState(mesActual + '-01');
  const [hasta, setHasta] = useState(`${mesActual}-${String(ultimoDia).padStart(2, '0')}`);
  const [selectedVendedores, setSelectedVendedores] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [tipoFilter, setTipoFilter] = useState<'' | 'pedido' | 'venta_directa'>('');
  const { data: vendedoresList } = useVendedores();
  const [tab, setTab] = useState<ReportTab>('resumen');
  const globalDataRequired = ![
    'promociones',
    'cuentas_cobrar',
    'saldo_fecha',
    'stock_fecha',
    'no_visitados',
    'comisiones_ventas',
  ].includes(tab);
  const { data, isLoading, error, refetch } = useReportesData(
    desde,
    hasta,
    selectedVendedores.length > 0 ? selectedVendedores : undefined,
    selectedStatuses.length > 0 ? selectedStatuses : undefined,
    tipoFilter || undefined,
    tab,
    globalDataRequired,
  );
  if (error) console.error('[ReportesPage] query error:', error);

  // Estas pestañas administran su propia consulta. Un error del resumen global
  // no debe impedir que el reporte específico pueda abrir.
  const dataIndependent =
    tab === 'entregas'
    || tab === 'promociones'
    || tab === 'cuentas_cobrar'
    || tab === 'saldo_fecha'
    || tab === 'stock_fecha'
    || tab === 'no_visitados'
    || tab === 'comisiones_ventas';

  const statusOptions = [
    { value: 'borrador', label: 'Borrador' },
    { value: 'confirmado', label: 'Confirmado' },
    { value: 'entregado', label: 'Entregado' },
    { value: 'facturado', label: 'Facturado' },
    { value: 'cancelado', label: 'Cancelado' },
  ];

  const tabs: { key: ReportTab; label: string; icon: React.ElementType }[] = [
    { key: 'resumen', label: 'Resumen', icon: BarChart3 },
    { key: 'ventas_producto', label: 'Ventas x Producto', icon: Package },
    { key: 'ventas_cliente', label: 'Ventas x Cliente', icon: Users },
    { key: 'producto_cliente', label: 'Producto x Cliente', icon: ShoppingCart },
    { key: 'vendedores', label: 'Vendedores', icon: TrendingUp },
    { key: 'entregas', label: 'Entregas', icon: Truck },
    { key: 'cargas', label: 'Cargas', icon: BoxIcon },
    { key: 'devoluciones', label: 'Devoluciones', icon: RotateCcw },
    { key: 'utilidad', label: 'Utilidad', icon: DollarSign },
    { key: 'promociones', label: 'Promociones', icon: TrendingUp },
    { key: 'cuentas_cobrar', label: 'Cuentas por cobrar', icon: DollarSign },
    { key: 'saldo_fecha', label: 'Saldo a la fecha', icon: DollarSign },
    { key: 'stock_fecha', label: 'Stock a la fecha', icon: BoxIcon },
    { key: 'no_visitados', label: 'No visitados', icon: UserX },
    { key: 'comisiones_ventas', label: 'Reporte de comisiones', icon: DollarSign },
  ];

  const toggleVendedor = (id: string) => {
    setSelectedVendedores(prev =>
      prev.includes(id) ? prev.filter(v => v !== id) : [...prev, id]
    );
  };

  const toggleStatus = (val: string) => {
    setSelectedStatuses(prev =>
      prev.includes(val) ? prev.filter(v => v !== val) : [...prev, val]
    );
  };

  // Pestañas que cargan sus propios datos registran aquí su PDF por código (D-051).
  const pdfPestana = useRef<GeneradorPdfReporte | null>(null);
  const registrarPdf = useCallback<RegistrarPdfReporte>(g => { pdfPestana.current = g; }, []);

  /** Mismo encabezado de filtros que la pantalla (ReportLayout). */
  const filtrosPantalla = (): { label: string; value: string }[] => {
    const f: { label: string; value: string }[] = [];
    if (vendedorNames.length > 0) f.push({ label: 'Vendedor', value: vendedorNames.join(', ') });
    if (selectedStatuses.length > 0) f.push({ label: 'Estado', value: selectedStatuses.map(st => statusOptions.find(o => o.value === st)?.label ?? st).join(', ') });
    if (tipoFilter) f.push({ label: 'Tipo', value: tipoFilter === 'pedido' ? 'Preventa' : 'Venta directa' });
    return f;
  };

  const configExport = (): ExportOptions | null => {
    if (!data) return null;
    const config = getExportConfig(tab, data, desde, hasta);
    if (!config) return null;

    // Attach resumen general to all exports
    config.resumenGeneral = {
      totalVentas: data.totalVentas ?? 0,
      totalContado: data.totalContado ?? 0,
      totalCredito: data.totalCredito ?? 0,
      vendedores: (data.topVendedores ?? []).map((v: any) => ({
        nombre: v.nombre,
        total: v.total,
        pct: data.totalVentas > 0 ? (v.total / data.totalVentas) * 100 : 0,
      })),
      metodosPago: data.metodosPago ?? [],
    };
    config.empresa = empresa?.nombre;
    config.empresaInfo = { nombre: empresa?.nombre ?? '', rfc: empresa?.rfc, email: empresa?.email, logo_url: empresa?.logo_url };
    config.filtros = filtrosPantalla();
    return config;
  };

  /** PDF por código de la pestaña activa: tabla del reporte o el PDF propio de la pestaña. */
  const pdfPestanaActiva = async (): Promise<{ blob: Blob; fileName: string } | null> => {
    const config = configExport();
    if (config) return { blob: await generarPdfExport(config), fileName: `${config.fileName}.pdf` };
    return pdfPestana.current ? pdfPestana.current({ filtros: filtrosPantalla() }) : null;
  };

  const handleExport = async (format: 'excel' | 'pdf') => {
    try {
      const config = configExport();
      if (format === 'excel') {
        if (config) await exportToExcel(config);
        return;
      }
      if (config) { await exportToPDF(config); return; }
      const pdf = await pdfPestanaActiva();
      if (!pdf) { toast.info('Espera a que cargue el reporte'); return; }
      downloadBlob(pdf.blob, pdf.fileName);
    } catch (err) {
      toast.error(err instanceof Error ? `No se pudo generar el archivo: ${err.message}` : 'No se pudo generar el archivo');
    }
  };

  // Imprimir = abrir el PDF por código en el visor (antes: window.print() de la pantalla).
  const handlePrint = async () => {
    try {
      const pdf = await pdfPestanaActiva();
      if (!pdf) { toast.info('Espera a que cargue el reporte'); return; }
      abrirPdf(pdf.blob, pdf.fileName);
    } catch (err) {
      toast.error(err instanceof Error ? `No se pudo generar el PDF: ${err.message}` : 'No se pudo generar el PDF');
    }
  };

  const vendedorNames = selectedVendedores
    .map(id => vendedoresList?.find(v => v.id === id)?.nombre)
    .filter(Boolean);

  return (
    <div className="p-3 space-y-3 min-h-full">
      {/* Barra superior compacta — título + filtros + acciones en una sola línea */}
      <div className="flex items-center gap-2 flex-wrap">
        <h1 className="text-base font-semibold text-foreground flex items-center gap-1.5 mr-1">
          <BarChart3 className="h-4 w-4" /> Reportes
          <HelpButton title={HELP.reportes.title} sections={HELP.reportes.sections} />
        </h1>

        <DateRangePicker from={desde} to={hasta} onChange={(f, t) => { setDesde(f); setHasta(t); }} />

        {/* Vendedor multi-select */}
        <Popover>
          <PopoverTrigger asChild>
            <button className={cn(
              "input-odoo text-[12px] h-8 flex items-center gap-1.5 w-[150px] shrink-0 truncate",
              selectedVendedores.length > 0 && "border-primary/60 bg-primary/5"
            )}>

              <Users className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">
                {selectedVendedores.length === 0
                  ? 'Todos los usuarios'
                  : selectedVendedores.length === 1
                    ? vendedorNames[0]
                    : `${selectedVendedores.length} usuarios`}
              </span>
              <ChevronDown className="h-3 w-3 shrink-0 ml-auto text-muted-foreground" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-56 p-0" align="start">
            <div className="max-h-60 overflow-y-auto p-1">
              {vendedoresList?.map(v => (
                <label
                  key={v.id}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-accent cursor-pointer text-[13px]"
                >
                  <input
                    type="checkbox"
                    checked={selectedVendedores.includes(v.id)}
                    onChange={() => toggleVendedor(v.id)}
                    className="rounded border-input"
                  />
                  <span className="truncate">{v.nombre}</span>
                </label>
              ))}
              {(!vendedoresList || vendedoresList.length === 0) && (
                <p className="text-[12px] text-muted-foreground p-3 text-center">Sin usuarios</p>
              )}
            </div>
            {selectedVendedores.length > 0 && (
              <div className="border-t border-border p-1.5">
                <button
                  onClick={() => setSelectedVendedores([])}
                  className="w-full text-[12px] text-muted-foreground hover:text-foreground py-1 flex items-center justify-center gap-1"
                >
                  <X className="h-3 w-3" /> Limpiar filtro
                </button>
              </div>
            )}
          </PopoverContent>
        </Popover>

        {/* Tipo filter */}
        {tab !== 'comisiones_ventas' && (
          <select
            value={tipoFilter}
            onChange={e => setTipoFilter(e.target.value as '' | 'pedido' | 'venta_directa')}
            className={cn(
              "input-odoo text-[12px] h-8 w-[130px] shrink-0",
              tipoFilter && "border-primary/60 bg-primary/5"
            )}
          >
            <option value="">Todos los tipos</option>
            <option value="pedido">Preventa</option>
            <option value="venta_directa">Venta directa</option>
          </select>
        )}

        {/* Status filter */}
        {tab !== 'comisiones_ventas' && (
          <Popover>
            <PopoverTrigger asChild>
              <button className={cn(
                "input-odoo text-[12px] h-8 flex items-center gap-1.5 w-[140px] shrink-0 truncate",
                selectedStatuses.length > 0 && "border-primary/60 bg-primary/5"
              )}>

                <Filter className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  {selectedStatuses.length === 0
                    ? 'Todos los estados'
                    : `${selectedStatuses.length} estado${selectedStatuses.length > 1 ? 's' : ''}`}
                </span>
                <ChevronDown className="h-3 w-3 shrink-0 ml-auto text-muted-foreground" />
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-48 p-0" align="start">
              <div className="p-1">
                {statusOptions.map(o => (
                  <label
                    key={o.value}
                    className="flex items-center gap-2 px-2.5 py-1.5 rounded hover:bg-accent cursor-pointer text-[13px]"
                  >
                    <input
                      type="checkbox"
                      checked={selectedStatuses.includes(o.value)}
                      onChange={() => toggleStatus(o.value)}
                      className="rounded border-input"
                    />
                    <span>{o.label}</span>
                  </label>
                ))}
              </div>
              {selectedStatuses.length > 0 && (
                <div className="border-t border-border p-1.5">
                  <button
                    onClick={() => setSelectedStatuses([])}
                    className="w-full text-[12px] text-muted-foreground hover:text-foreground py-1 flex items-center justify-center gap-1"
                  >
                    <X className="h-3 w-3" /> Limpiar
                  </button>
                </div>
              )}
            </PopoverContent>
          </Popover>
        )}

        {/* Acciones alineadas a la derecha */}
        {tab !== 'comisiones_ventas' && (
          <div className="flex items-center gap-2 ml-auto shrink-0">
            <ExportButton
              onExcel={() => void handleExport('excel')}
              onPDF={() => void handleExport('pdf')}
            />
            <button onClick={() => void handlePrint()} className="btn-odoo-secondary h-8 flex items-center gap-1 print:hidden">
              <Printer className="h-3.5 w-3.5" /> Imprimir
            </button>
          </div>
        )}

      </div>

      {/* Chips de filtros activos — solo si hay alguno */}
      {(selectedVendedores.length > 0 || (tab !== 'comisiones_ventas' && (selectedStatuses.length > 0 || tipoFilter))) && (
        <div className="flex items-center gap-1.5 flex-wrap print:hidden -mt-1">
          {tab !== 'comisiones_ventas' && tipoFilter && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-medium">
              {tipoFilter === 'pedido' ? 'Preventa' : 'Venta directa'}
              <button onClick={() => setTipoFilter('')} className="hover:text-destructive">
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          {vendedorNames.map((name, i) => (
            <span key={selectedVendedores[i]} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary text-[11px] font-medium">
              {name}
              <button onClick={() => toggleVendedor(selectedVendedores[i])} className="hover:text-destructive">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
          {tab !== 'comisiones_ventas' && selectedStatuses.map(st => (
            <span key={st} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-accent text-accent-foreground text-[11px] font-medium">
              {statusOptions.find(o => o.value === st)?.label ?? st}
              <button onClick={() => toggleStatus(st)} className="hover:text-destructive">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}


      {/* Tabs */}
      <div className="flex gap-0.5 border-b border-border overflow-x-auto print:hidden">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)} className={cn(
            "flex items-center gap-1.5 px-3 py-2 text-[12px] font-medium border-b-2 transition-colors whitespace-nowrap",
            tab === t.key ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground"
          )}>
            <t.icon className="h-3.5 w-3.5" /> {t.label}
          </button>
        ))}
      </div>

      {isLoading && !dataIndependent && <div className="py-12 text-center text-muted-foreground">Cargando reportes...</div>}
      {error && !dataIndependent && (
        <div className="py-12 text-center text-sm space-y-3">
          <div className="text-destructive">Error al cargar reportes: {(error as any)?.message ?? 'Error desconocido'}</div>
          <button
            type="button"
            onClick={() => refetch()}
            className="btn-odoo-secondary h-8 px-3"
          >
            Reintentar
          </button>
        </div>
      )}

      {(data || dataIndependent) && (() => {
        const tabTitles: Record<ReportTab, string> = {
          resumen: 'Resumen General',
          ventas_producto: 'Ventas por Producto',
          ventas_cliente: 'Ventas por Cliente',
          producto_cliente: 'Producto por Cliente',
          vendedores: 'Reporte de Vendedores',
          entregas: 'Reporte de Entregas',
          cargas: 'Reporte de Cargas',
          devoluciones: 'Reporte de Devoluciones',
          utilidad: 'Reporte de Utilidad',
          promociones: 'Reporte de Promociones',
          cuentas_cobrar: 'Cuentas por Cobrar',
          saldo_fecha: 'Saldo de Clientes a la Fecha',
          stock_fecha: 'Stock a la Fecha',
          no_visitados: 'Clientes No Visitados',
          comisiones_ventas: 'Reporte de Comisiones',
        };

        const activeFilters: { label: string; value: string }[] = [];
        if (vendedorNames.length > 0) activeFilters.push({ label: 'Vendedor', value: vendedorNames.join(', ') });
        if (selectedStatuses.length > 0) activeFilters.push({ label: 'Estado', value: selectedStatuses.map(st => statusOptions.find(o => o.value === st)?.label ?? st).join(', ') });

        const resumenFooter = data ? (
          <ResumenGeneralVentas
            totalVentas={data.totalVentas}
            totalContado={data.totalContado ?? 0}
            totalCredito={data.totalCredito ?? 0}
            vendedores={(data.topVendedores ?? []).map((v: any) => ({
              nombre: v.nombre,
              total: v.total,
              pct: data.totalVentas > 0 ? (v.total / data.totalVentas) * 100 : 0,
            }))}
            metodosPago={data.metodosPago ?? []}
          />
        ) : null;

        return (
          <ReportLayout
            title={tabTitles[tab]}
            desde={desde}
            hasta={hasta}
            filters={activeFilters.length > 0 ? activeFilters : undefined}
            footer={data ? resumenFooter : undefined}
          >
            {tab === 'resumen' && <ReporteResumen data={data} />}
            {tab === 'ventas_producto' && <ReporteVentasProducto data={data} />}
            {tab === 'ventas_cliente' && <ReporteVentasCliente data={data} />}
            {tab === 'producto_cliente' && <ReporteProductoCliente data={data} />}
            {tab === 'vendedores' && <ReporteVendedores data={data} />}
            {tab === 'entregas' && <ReporteEntregas />}
            {tab === 'cargas' && <ReporteCargas data={data} />}
            {tab === 'devoluciones' && <ReporteDevoluciones data={data} />}
            {tab === 'utilidad' && <ReporteUtilidad data={data} />}
            {tab === 'promociones' && <ReportePromociones desde={desde} hasta={hasta} registrarPdf={registrarPdf} />}
            {tab === 'cuentas_cobrar' && <ReporteCuentasPorCobrar desde={desde} hasta={hasta} registrarPdf={registrarPdf} />}
            {tab === 'saldo_fecha' && <ReporteSaldoClienteFecha desde={desde} hasta={hasta} registrarPdf={registrarPdf} />}
            {tab === 'stock_fecha' && <ReporteStockFecha desde={desde} hasta={hasta} registrarPdf={registrarPdf} />}
            {tab === 'no_visitados' && <ReporteClientesNoVisitados desde={desde} hasta={hasta} vendedorIds={selectedVendedores.length > 0 ? selectedVendedores : undefined} registrarPdf={registrarPdf} />}
            {tab === 'comisiones_ventas' && <ReporteComisionesVentas desde={desde} hasta={hasta} vendedorIds={selectedVendedores.length > 0 ? selectedVendedores : undefined} />}
          </ReportLayout>
        );
      })()}
    </div>
  );
}
