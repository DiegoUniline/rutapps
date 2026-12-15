import { DateRangePicker } from '@/components/shared/DateRangePicker';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useManejaLotes } from '@/hooks/useManejaLotes';
import { useAlmacenes, useProductosForSelect } from '@/hooks/useData';
import { useKardexUbicacion } from '@/hooks/useKardexUbicacion';
import { origenDestinoMovimiento } from '@/lib/kardexOrigenDestino';
import { useKardexReferencias } from '@/hooks/useKardexReferencias';
import { supabase } from '@/integrations/supabase/client';
import { fetchAllPages } from '@/lib/supabasePaginate';
import { useQuery } from '@tanstack/react-query';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ArrowDownCircle, ArrowUpCircle, RefreshCw, Download, Search, BookOpen, ExternalLink } from 'lucide-react';
import { cn, fmtNum } from '@/lib/utils';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useIsMobile } from '@/hooks/use-mobile';
import { OdooFilterBar } from '@/components/OdooFilterBar';
import { ListaTarjetaMovil, ListaTarjetasMovil, EncabezadoListaMovil, useCargarMasMovil } from '@/components/layout/ListaTarjetaMovil';
import { useSortableTable, SortableTh } from '@/hooks/useSortableTable';

const REFERENCIA_LABELS: Record<string, string> = {
  ajuste: 'Ajuste inventario',
  auditoria: 'Auditoría',
  compra: 'Compra',
  venta: 'Venta',
  venta_ruta: 'Venta ruta',
  traspaso: 'Traspaso',
  entrega: 'Surtido / Entrega',
  carga: 'Carga camión',
  devolucion: 'Devolución',
  descarga: 'Descarga ruta',
  cancelacion_venta: 'Cancel. venta',
  reverso_borrador: 'Vuelta a borrador',
  conteo: 'Conteo físico',
  manual: 'Manual',
  carga_inicial: 'Carga inicial',
};

const TIPO_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  entrada: { label: 'Entrada', icon: ArrowDownCircle, color: 'text-green-600' },
  salida: { label: 'Salida', icon: ArrowUpCircle, color: 'text-destructive' },
  transferencia: { label: 'Transferencia', icon: RefreshCw, color: 'text-primary' },
};

/** Fecha local (YYYY-MM-DD) de hace 30 días. */
function haceDias(n: number): string {
  const d = new Date(); d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function fmtCad(d: string | null): string {
  if (!d) return 'sin caducidad';
  return new Date(d + 'T00:00:00').toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: '2-digit' });
}

function getReferenciaRoute(tipo: string | null, id: string | null): string | null {
  if (!tipo || !id) return null;
  switch (tipo) {
    case 'venta':
    case 'venta_ruta':
    case 'cancelacion_venta':
    case 'reverso_borrador':
      return `/ventas/${id}`;
    case 'compra':
      return `/almacen/compras/${id}`;
    case 'traspaso':
      return `/almacen/traspasos/${id}`;
    case 'entrega':
      return `/entregas/${id}`;
    case 'auditoria':
      return `/almacen/auditorias/${id}/resultados`;
    case 'ajuste':
      return `/almacen/ajustes`;
    case 'conteo':
      return `/almacen/conteos`;
    case 'descarga':
      return `/almacen/descargas`;
    case 'devolucion':
      return `/ventas/devoluciones`;
    case 'merma':
      return `/almacen/mermas`;
    default:
      return null;
  }
}

export default function KardexPage() {
  const { empresa } = useAuth();
  const { data: almacenes } = useAlmacenes({ includeMermas: true });
  const { data: productosActivos } = useProductosForSelect();
  // D-044: el kardex es histórico; los productos inactivos se pueden consultar, marcados «(inactivo)».
  const { data: productosInactivos } = useQuery({
    queryKey: ['kardex-productos-inactivos', empresa?.id],
    enabled: !!empresa?.id,
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const data = await fetchAllPages<any>((from, to) => supabase.from('productos')
        .select('id, codigo, nombre, status')
        .eq('empresa_id', empresa!.id)
        .neq('status', 'activo')
        .order('nombre')
        .range(from, to));
      return (data ?? []).map((p: any) => ({ ...p, inactivo: `(${p.status ?? 'inactivo'})` }));
    },
  });
  const productos = useMemo(
    () => [...(productosActivos ?? []), ...(productosInactivos ?? [])],
    [productosActivos, productosInactivos],
  );

  const [searchParams, setSearchParams] = useSearchParams();
  const updateParam = (key: string, value: string) => {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev);
      if (value) next.set(key, value); else next.delete(key);
      return next;
    }, { replace: true });
  };

  const almacenId = searchParams.get('alm') ?? '';
  const productoId = searchParams.get('prod') ?? '';
  // Sin producto, por defecto los últimos 30 días: el historial completo de la empresa
  // era la segunda consulta más pesada de la base. Se puede elegir otra fecha.
  // Por omisión: 90 días con producto (el saldo inicial lo da la BD), 30 días sin producto.
  const fechaDesde = searchParams.get('fd') ?? haceDias(productoId ? 90 : 30);
  const fechaHasta = searchParams.get('fh') ?? '';
  const filterTipo = searchParams.get('ft') ?? 'todos';
  const search = searchParams.get('q') ?? '';
  const manejaLotes = useManejaLotes();
  const loteId = manejaLotes ? (searchParams.get('lote') ?? '') : '';

  const setAlmacenId = (v: string) => updateParam('alm', v);
  // Al cambiar de producto se limpia el filtro de lote (los lotes son por producto).
  const setProductoId = (v: string) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    if (v) next.set('prod', v); else next.delete('prod');
    next.delete('lote');
    return next;
  }, { replace: true });
  const setFechaDesde = (v: string) => updateParam('fd', v);
  const setFechaHasta = (v: string) => updateParam('fh', v);
  // Rango en UNA sola actualización: setSearchParams parte de los parámetros del render,
  // y dos llamadas seguidas perdían «desde» (volvía a los 90/30 días por omisión).
  const setRangoFechas = (desde: string, hasta: string) => setSearchParams(prev => {
    const next = new URLSearchParams(prev);
    if (desde) next.set('fd', desde); else next.delete('fd');
    if (hasta) next.set('fh', hasta); else next.delete('fh');
    return next;
  }, { replace: true });
  const setFilterTipo = (v: string) => updateParam('ft', v === 'todos' ? '' : v);
  const setSearch = (v: string) => updateParam('q', v);
  const setLoteId = (v: string) => updateParam('lote', v);

  const [productoSearch, setProductoSearch] = useState('');
  const [productoDropdownOpen, setProductoDropdownOpen] = useState(false);

  const productosFiltered = useMemo(() => {
    const list = productos ?? [];
    if (!productoSearch.trim()) return list.slice(0, 200);
    const q = productoSearch.toLowerCase();
    return list.filter((p: any) =>
      (p.nombre ?? '').toLowerCase().includes(q) || (p.codigo ?? '').toLowerCase().includes(q)
    ).slice(0, 200);
  }, [productos, productoSearch]);

  const productoSel = useMemo(
    () => (productos ?? []).find((p: any) => p.id === productoId),
    [productos, productoId],
  );
  const almacenSel = useMemo(
    () => (almacenes ?? []).find((a: any) => a.id === almacenId),
    [almacenes, almacenId],
  );

  // Sync product search input label when productoId is set externally (e.g. back navigation)
  useEffect(() => {
    if (productoSel && !productoSearch) {
      setProductoSearch(`${productoSel.codigo} · ${productoSel.nombre}${(productoSel as any).inactivo ? ` ${(productoSel as any).inactivo}` : ''}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productoSel?.id]);

  // Real current stock from stock_almacen
  const { data: stockActual } = useQuery({
    queryKey: ['stock-almacen-kardex', empresa?.id, almacenId, productoId],
    enabled: !!empresa?.id && !!almacenId && !!productoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('stock_almacen')
        .select('cantidad')
        .eq('empresa_id', empresa!.id)
        .eq('almacen_id', almacenId)
        .eq('producto_id', productoId)
        .maybeSingle();
      if (error) throw error;
      return Number(data?.cantidad ?? 0);
    },
  });

  // Lotes del producto seleccionado, para el filtro por lote.
  const { data: lotesProducto } = useQuery({
    queryKey: ['kardex-lotes-producto', empresa?.id, productoId],
    enabled: !!empresa?.id && !!productoId,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('lotes')
        .select('id, codigo, fecha_caducidad')
        .eq('empresa_id', empresa!.id)
        .eq('producto_id', productoId)
        .order('fecha_caducidad', { ascending: true });
      if (error) throw error;
      return data ?? [];
    },
  });

  const { rows, isLoading, refetch, saldoInicial } = useKardexUbicacion(
    productoId || null,
    almacenId || null,
    'almacen',
    fechaDesde || undefined,
    fechaHasta || undefined,
    loteId || undefined,
  );

  const { data: refInfo } = useKardexReferencias(rows);

  const getOrigenDestino = (row: any) =>
    origenDestinoMovimiento(row, refInfo, () => undefined, almacenSel?.nombre);


  const filtered = useMemo(() => {
    let list = [...rows].reverse();
    if (filterTipo.startsWith('ref:')) {
      const refKey = filterTipo.slice(4);
      list = list.filter(r => r.referencia_tipo === refKey);
    } else if (filterTipo !== 'todos') {
      list = list.filter(r => r.tipo === filterTipo);
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      list = list.filter(r =>
        (r.referencia_tipo ?? '').toLowerCase().includes(q) ||
        (r.notas ?? '').toLowerCase().includes(q) ||
        (REFERENCIA_LABELS[r.referencia_tipo ?? ''] ?? '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [rows, filterTipo, search]);
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const movil = useCargarMasMovil(filtered, `${almacenId}|${productoId}|${filterTipo}|${search}|${fechaDesde}|${fechaHasta}|${loteId}`);
  // Orden por columna (todos los movimientos del periodo ya están en memoria); sin orden: más recientes primero.
  const orden = useSortableTable(filtered, (row: any, k) => {
    if (k === 'producto') {
      const info = row.producto_id ? (refInfo?.productos?.[row.producto_id] ?? (row.producto_id === productoSel?.id ? { nombre: productoSel?.nombre } : null)) : null;
      return info?.nombre ?? '';
    }
    if (k === 'lote') return row.lote_id ? refInfo?.lotes?.[row.lote_id]?.codigo ?? '' : '';
    if (k === 'tipo') return (TIPO_CONFIG[row.tipo] ?? TIPO_CONFIG.entrada).label;
    if (k === 'referencia') return REFERENCIA_LABELS[row.referencia_tipo ?? ''] ?? row.referencia_tipo ?? '';
    if (k === 'origen') return getOrigenDestino(row).origen ?? '';
    if (k === 'destino') return getOrigenDestino(row).destino ?? '';
    if (k === 'usuario') return row.user_id ? (refInfo?.usuarios?.[row.user_id] ?? '') : 'Sistema';
    if (k === 'entrada') return row.delta > 0 ? row.delta : null;
    if (k === 'salida') return row.delta < 0 ? Math.abs(row.delta) : null;
    return row?.[k];
  }, undefined, 'kardex');

  const saldoFinal = rows.length > 0 ? rows[rows.length - 1].saldo : saldoInicial;
  const cuadra = stockActual !== undefined && Math.abs(saldoFinal - (stockActual ?? 0)) < 0.001;

  const handleExportCSV = () => {
    if (filtered.length === 0) return;
    const esc = (v: string) => `"${(v ?? '').replace(/"/g, '""')}"`;
    const header = 'Fecha,Producto,Codigo,Lote,Caducidad,Tipo,Referencia,Origen,Destino,Usuario,Entrada,Salida,Saldo,Notas';
    const csvRows = filtered.map(r => {
      const fecha = new Date(r.created_at).toLocaleString('es-MX');
      const tipo = REFERENCIA_LABELS[r.referencia_tipo ?? ''] ?? r.referencia_tipo ?? '';
      const entrada = r.delta > 0 ? r.delta : '';
      const salida = r.delta < 0 ? Math.abs(r.delta) : '';
      const notas = r.notas ?? '';
      const od = getOrigenDestino(r);
      const prodInfo = r.producto_id
        ? (refInfo?.productos?.[r.producto_id] ?? (r.producto_id === productoSel?.id ? { nombre: productoSel?.nombre, codigo: productoSel?.codigo } : null))
        : null;
      const usuario = r.user_id ? (refInfo?.usuarios?.[r.user_id] ?? `ID ${r.user_id.slice(0, 8)}`) : 'Sistema';
      const lote = r.lote_id ? refInfo?.lotes?.[r.lote_id] : null;
      return [
        esc(fecha),
        esc(prodInfo?.nombre ?? ''),
        esc(prodInfo?.codigo ?? ''),
        esc(lote?.codigo ?? ''),
        esc(lote?.fecha_caducidad ?? ''),
        esc(tipo),
        esc(r.referencia_id ?? ''),
        esc(od.origen),
        esc(od.destino),
        esc(usuario),
        entrada,
        salida,
        almacenId && productoId ? r.saldo : '',
        esc(notas),
      ].join(',');
    });
    const blob = new Blob([header + '\n' + csvRows.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const fileName = productoSel && almacenSel
      ? `kardex_${productoSel.nombre.replace(/\s+/g, '_')}_${almacenSel.nombre.replace(/\s+/g, '_')}.csv`
      : `movimientos_inventario.csv`;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
  };


  return (
    <div className="p-2 md:p-4">
    {/* D-037: una sola hoja blanca */}
    <div className="bg-card border border-border rounded-xl shadow-sm px-3 md:px-4 py-3 space-y-3">
      {isMobile && (
        <EncabezadoListaMovil titulo="Kardex">
          <OdooFilterBar
            search={search}
            onSearchChange={setSearch}
            placeholder="Buscar movimientos"
            filterOptions={[
              { key: 'tipo', label: 'Tipo', options: [{ value: 'entrada', label: 'Solo entradas' }, { value: 'salida', label: 'Solo salidas' }, ...Object.entries(REFERENCIA_LABELS).map(([k, v]) => ({ value: `ref:${k}`, label: v }))] },
              ...(manejaLotes && productoId && (lotesProducto?.length ?? 0) > 0 ? [{ key: 'lote', label: 'Lote', options: (lotesProducto ?? []).map((l: any) => ({ value: l.id, label: l.codigo })) }] : []),
            ]}
            activeFilters={{ ...(filterTipo !== 'todos' ? { tipo: [filterTipo] } : {}), ...(loteId ? { lote: [loteId] } : {}) }}
            onToggleFilter={(key, val) => { if (key === 'tipo') setFilterTipo(filterTipo === val ? 'todos' : val); if (key === 'lote') setLoteId(loteId === val ? '' : val); }}
            onSetFilter={(key, vals) => { const v = vals[vals.length - 1]; if (key === 'tipo') setFilterTipo(v ?? 'todos'); if (key === 'lote') setLoteId(v ?? ''); }}
            onClearFilters={() => { setFilterTipo('todos'); setLoteId(''); setSearch(''); }}
            dateFrom={fechaDesde}
            dateTo={fechaHasta}
            onDateRangeChange={setRangoFechas}
            onDateFromChange={setFechaDesde}
            onDateToChange={setFechaHasta}
          />
        </EncabezadoListaMovil>
      )}
      <div className="flex items-center gap-2 max-md:hidden">
        <BookOpen className="h-5 w-5 text-primary" />
        <h1 className="text-xl font-bold">Kardex</h1>
        <span className="text-sm text-muted-foreground">— Consulta de movimientos por producto y almacén</span>
      </div>

      {/* Selectors */}
      <div className="space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Almacén</label>
            <select
              className="w-full mt-1 h-9 text-sm border border-border rounded px-2 bg-background"
              value={almacenId}
              onChange={e => setAlmacenId(e.target.value)}
            >
              <option value="">— Selecciona almacén —</option>
              {(almacenes ?? []).map((a: any) => (
                <option key={a.id} value={a.id}>{a.nombre}{a.es_merma ? ' (Mermas)' : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-medium text-muted-foreground uppercase">Producto</label>
            <div className="relative mt-1">
              <Input
                placeholder="Buscar por nombre o código..."
                className="h-9 text-sm"
                value={productoSearch}
                onChange={e => { setProductoSearch(e.target.value); setProductoDropdownOpen(true); }}
                onFocus={() => setProductoDropdownOpen(true)}
                onBlur={() => setTimeout(() => setProductoDropdownOpen(false), 150)}
              />
              {productoDropdownOpen && productosFiltered.length > 0 && (
                <div className="absolute z-20 mt-1 w-full max-h-72 overflow-auto bg-popover border border-border rounded-md shadow-lg">
                  {productosFiltered.map((p: any) => (
                    <button
                      key={p.id}
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setProductoId(p.id);
                        setProductoSearch(`${p.codigo} · ${p.nombre}${p.inactivo ? ` ${p.inactivo}` : ''}`);
                        setProductoDropdownOpen(false);
                      }}
                      className={cn(
                        "w-full text-left px-3 py-2 text-sm hover:bg-accent border-b border-border/40 last:border-0",
                        productoId === p.id && "bg-accent"
                      )}
                    >
                      <div className="font-medium truncate">
                        {p.nombre}
                        {p.inactivo && <span className="ml-1 text-xs font-normal text-muted-foreground">{p.inactivo}</span>}
                      </div>
                      <div className="text-[11px] text-muted-foreground">{p.codigo}</div>
                    </button>
                  ))}
                </div>
              )}
              {productoDropdownOpen && productoSearch.trim() && productosFiltered.length === 0 && (
                <div className="absolute z-20 mt-1 w-full bg-popover border border-border rounded-md shadow-lg p-3 text-sm text-muted-foreground">
                  Sin resultados
                </div>
              )}
            </div>
          </div>
        </div>
        {(almacenId || productoId) && (
          <div className="flex justify-end">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-[12px]"
              onClick={() => {
                setSearchParams(prev => {
                  const next = new URLSearchParams(prev);
                  next.delete('alm');
                  next.delete('prod');
                  next.delete('lote');
                  return next;
                }, { replace: true });
                setProductoSearch('');
              }}
            >
              Limpiar selección
            </Button>
          </div>
        )}
      </div>


      {/* Kardex view - siempre visible, se filtra conforme se selecciona */}
      <>
        {/* Header summary: solo cuando hay producto + almacén (saldo corrido tiene sentido) */}
        {almacenId && productoId && (
          <div className="flex flex-wrap items-center justify-between gap-3 bg-card border border-border rounded-lg p-3">
            <div className="min-w-0">
              <div className="text-base font-semibold truncate">{productoSel?.nombre}{(productoSel as any)?.inactivo ? ` ${(productoSel as any).inactivo}` : ''}</div>
              <div className="text-xs text-muted-foreground">{productoSel?.codigo} · {almacenSel?.nombre}</div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="secondary" className="text-sm px-3 py-1">
                Saldo kardex: {fmtNum(saldoFinal)}
              </Badge>
              <Badge variant="secondary" className="text-sm px-3 py-1">
                Stock real: {fmtNum(stockActual ?? 0)}
              </Badge>
              {stockActual !== undefined && (
                cuadra ? (
                  <Badge className="bg-green-600 text-white text-xs">Cuadra ✓</Badge>
                ) : (
                  <Badge variant="destructive" className="text-xs">
                    Δ {fmtNum((stockActual ?? 0) - saldoFinal)}
                  </Badge>
                )
              )}
            </div>
          </div>
        )}

        {!almacenId && !productoId && (
          <div className="text-[12px] text-muted-foreground px-1">
            Mostrando los movimientos de la empresa desde la fecha elegida. Selecciona almacén o producto para filtrar.
          </div>
        )}


          {/* Filters */}
          <div className="flex flex-wrap items-center gap-2 max-md:hidden">
            <div className="relative flex-1 min-w-[150px]">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <Input placeholder="Buscar referencia/notas..." className="pl-8 h-8 text-[12px]" value={search} onChange={e => setSearch(e.target.value)} />
            </div>
            <DateRangePicker from={fechaDesde} to={fechaHasta} onChange={setRangoFechas} />
            <select
              className="h-8 text-[12px] border border-border rounded px-2 bg-background"
              value={filterTipo}
              onChange={e => setFilterTipo(e.target.value)}
            >
              <option value="todos">Todos los tipos</option>
              <option value="entrada">Solo entradas</option>
              <option value="salida">Solo salidas</option>
              <optgroup label="Por concepto">
                {Object.entries(REFERENCIA_LABELS).map(([k, v]) => (
                  <option key={k} value={`ref:${k}`}>{v}</option>
                ))}
              </optgroup>
            </select>
            {manejaLotes && productoId && (lotesProducto?.length ?? 0) > 0 && (
              <select
                className="h-8 text-[12px] border border-border rounded px-2 bg-background"
                value={loteId}
                onChange={e => setLoteId(e.target.value)}
                title="Filtrar por lote"
              >
                <option value="">Todos los lotes</option>
                {(lotesProducto ?? []).map((l: any) => (
                  <option key={l.id} value={l.id}>
                    {l.codigo}{l.fecha_caducidad ? ` · cad. ${fmtCad(l.fecha_caducidad)}` : ''}
                  </option>
                ))}
              </select>
            )}
            <Button variant="outline" size="sm" className="h-8 text-[11px]" onClick={() => refetch()}>
              <RefreshCw className="h-3 w-3 mr-1" /> Actualizar
            </Button>
            <Button variant="outline" size="sm" className="h-8 text-[11px]" onClick={handleExportCSV} disabled={filtered.length === 0}>
              <Download className="h-3 w-3 mr-1" /> CSV
            </Button>
          </div>

          {/* Summary */}
          {rows.length > 0 && (
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]">
              <span className="text-muted-foreground">{rows.length} movimientos</span>
              <span className="text-green-600 font-medium">
                + {rows.filter(r => r.delta > 0).reduce((s, r) => s + r.delta, 0).toLocaleString('es-MX')} entradas
              </span>
              <span className="text-destructive font-medium">
                − {Math.abs(rows.filter(r => r.delta < 0).reduce((s, r) => s + r.delta, 0)).toLocaleString('es-MX')} salidas
              </span>
            </div>
          )}

          {/* Table */}
          {isMobile ? (
            isLoading ? <div className="py-8 text-center text-[12px] text-muted-foreground">Cargando kardex...</div> : (
            <ListaTarjetasMovil aLoAncho vacia={movil.total === 0} mensajeVacio={rows.length === 0 ? 'Sin movimientos registrados' : 'Sin resultados con los filtros actuales'} {...movil}>
              {movil.visibles.map(row => {
                const od = getOrigenDestino(row);
                const prodInfo = row.producto_id
                  ? (refInfo?.productos?.[row.producto_id] ?? (row.producto_id === productoSel?.id ? { nombre: productoSel?.nombre, codigo: productoSel?.codigo } : null))
                  : null;
                const route = getReferenciaRoute(row.referencia_tipo, row.referencia_id);
                const label = REFERENCIA_LABELS[row.referencia_tipo ?? ''] ?? row.referencia_tipo ?? '—';
                const fecha = new Date(row.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: '2-digit' });
                return (
                  <ListaTarjetaMovil
                    key={row.id}
                    titulo={prodInfo?.nombre ?? '—'}
                    linea2={<>{fecha} · {label}{od.origen || od.destino ? ` · ${od.origen || '—'} → ${od.destino || '—'}` : ''}{almacenId && productoId ? ` · Saldo ${fmtNum(row.saldo)}` : ''}</>}
                    pildora={`${row.delta > 0 ? '+' : '−'}${fmtNum(Math.abs(row.delta))}`}
                    tono={row.delta > 0 ? 'exito' : 'peligro'}
                    onClick={route ? () => navigate(route) : undefined}
                  />
                );
              })}
            </ListaTarjetasMovil>
            )
          ) : (
          <div className="border border-border rounded overflow-auto max-h-[65vh]">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-card z-10">
                <tr className="border-b border-border">
                  <SortableTh sortKey="created_at" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Fecha</SortableTh>
                  <SortableTh sortKey="producto" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Producto</SortableTh>
                  {manejaLotes && <SortableTh sortKey="lote" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Lote</SortableTh>}
                  <SortableTh sortKey="tipo" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Tipo</SortableTh>
                  <SortableTh sortKey="referencia" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Referencia</SortableTh>
                  <SortableTh sortKey="origen" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Origen</SortableTh>
                  <SortableTh sortKey="destino" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Destino</SortableTh>
                  <SortableTh sortKey="usuario" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Usuario</SortableTh>
                  <SortableTh sortKey="entrada" sort={orden.sort} onToggle={orden.toggle} align="right" className="text-right text-[11px] font-medium px-3 py-2 text-muted-foreground">Entrada</SortableTh>
                  <SortableTh sortKey="salida" sort={orden.sort} onToggle={orden.toggle} align="right" className="text-right text-[11px] font-medium px-3 py-2 text-muted-foreground">Salida</SortableTh>
                  {almacenId && productoId && (
                    <SortableTh sortKey="saldo" sort={orden.sort} onToggle={orden.toggle} align="right" className="text-right text-[11px] font-semibold px-3 py-2 text-muted-foreground">Saldo</SortableTh>
                  )}
                  <SortableTh sortKey="notas" sort={orden.sort} onToggle={orden.toggle} className="text-left text-[11px] font-medium px-3 py-2 text-muted-foreground">Notas</SortableTh>
                </tr>
              </thead>
              <tbody>
                {isLoading ? (
                  <tr><td colSpan={manejaLotes ? 13 : 12} className="py-8 text-center text-[12px] text-muted-foreground">Cargando kardex...</td></tr>
                ) : filtered.length === 0 ? (
                  <tr><td colSpan={manejaLotes ? 13 : 12} className="py-8 text-center text-[12px] text-muted-foreground">
                    {rows.length === 0 ? 'Sin movimientos registrados' : 'Sin resultados con los filtros actuales'}
                  </td></tr>
                ) : (
                  orden.sorted.map(row => {
                    const cfg = TIPO_CONFIG[row.tipo] ?? TIPO_CONFIG.entrada;
                    const Icon = cfg.icon;
                    const od = getOrigenDestino(row);
                    const prodInfo = row.producto_id
                      ? (refInfo?.productos?.[row.producto_id] ?? (row.producto_id === productoSel?.id ? { nombre: productoSel?.nombre, codigo: productoSel?.codigo } : null))
                      : null;
                    const usuario = row.user_id
                      ? (refInfo?.usuarios?.[row.user_id] ?? `ID ${row.user_id.slice(0, 8)}`)
                      : 'Sistema';
                    const lote = row.lote_id ? refInfo?.lotes?.[row.lote_id] : null;
                    return (
                      <tr key={row.id} className="border-b border-border/50 last:border-0 hover:bg-accent/30">
                        <td className="py-1.5 px-3 text-[12px] whitespace-nowrap">
                          {new Date(row.created_at).toLocaleDateString('es-MX', { day: '2-digit', month: 'short', year: '2-digit' })}
                          <span className="text-muted-foreground ml-1 text-[10px]">
                            {new Date(row.created_at).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-[12px] max-w-[200px]">
                          <div className="truncate font-medium" title={prodInfo?.nombre ?? ''}>{prodInfo?.nombre ?? '—'}</div>
                          <div className="text-[10px] text-muted-foreground truncate">{prodInfo?.codigo ?? ''}</div>
                        </td>
                        {manejaLotes && (
                        <td className="py-1.5 px-3 text-[12px] max-w-[140px]">
                          {row.lote_id && lote ? (
                            <>
                              <div className="truncate font-medium" title={lote.codigo}>{lote.codigo}</div>
                              <div className="text-[10px] text-muted-foreground truncate">cad. {fmtCad(lote.fecha_caducidad)}</div>
                            </>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        )}
                        <td className="py-1.5 px-3">
                          <span className={cn("flex items-center gap-1 text-[12px] font-medium", cfg.color)}>
                            <Icon className="h-3.5 w-3.5" />
                            {cfg.label}
                          </span>
                        </td>
                        <td className="py-1.5 px-3 text-[12px]">
                          {(() => {
                            const label = REFERENCIA_LABELS[row.referencia_tipo ?? ''] ?? row.referencia_tipo ?? '—';
                            const route = getReferenciaRoute(row.referencia_tipo, row.referencia_id);
                            const shortId = row.referencia_id ? `#${row.referencia_id.slice(0, 8)}` : '';
                            if (route) {
                              return (
                                <Link
                                  to={route}
                                  className="inline-flex items-center gap-1 text-primary hover:underline"
                                  title="Abrir detalle"
                                >
                                  {label}
                                  {shortId && <span className="text-muted-foreground text-[10px]">{shortId}</span>}
                                  <ExternalLink className="h-3 w-3 opacity-60" />
                                </Link>
                              );
                            }
                            return (
                              <>
                                {label}
                                {shortId && <span className="text-muted-foreground ml-1 text-[10px]">{shortId}</span>}
                              </>
                            );
                          })()}
                        </td>
                        <td className="py-1.5 px-3 text-[11px] max-w-[180px]">
                          <span className="truncate block" title={od.origen}>{od.origen || '—'}</span>
                        </td>
                        <td className="py-1.5 px-3 text-[11px] max-w-[180px] font-medium">
                          <span className="truncate block" title={od.destino}>{od.destino || '—'}</span>
                        </td>
                        <td className="py-1.5 px-3 text-[11px] max-w-[160px]">
                          <span className="truncate block" title={usuario}>{usuario}</span>
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums text-[12px] text-green-600">
                          {row.delta > 0 ? fmtNum(row.delta) : ''}
                        </td>
                        <td className="py-1.5 px-3 text-right tabular-nums text-[12px] text-destructive">
                          {row.delta < 0 ? fmtNum(Math.abs(row.delta)) : ''}
                        </td>
                        {almacenId && productoId && (
                          <td className="py-1.5 px-3 text-right tabular-nums text-[12px] font-semibold">
                            {fmtNum(row.saldo)}
                          </td>
                        )}
                        <td className="py-1.5 px-3 text-[11px] text-muted-foreground max-w-[260px] truncate">
                          {row.notas ?? ''}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          )}
      </>
    </div>
    </div>
  );
}
