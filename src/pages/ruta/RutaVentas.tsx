import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Search, ChevronRight, Banknote, ShoppingCart } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useOfflineQuery } from '@/hooks/useOfflineData';
import { fmtDate } from '@/lib/utils';
import { useDateFilter } from '@/hooks/useDateFilter';
import DateFilterBar from '@/components/ruta/DateFilterBar';
import DatePresetButtons from '@/components/ruta/DatePresetButtons';
import { useRangoServidor } from '@/hooks/useRangoServidor';
import AvisoRango from '@/components/ruta/AvisoRango';
import { useCurrency } from '@/hooks/useCurrency';
import { isSuperAdminEmail } from '@/lib/superAdminEmail';
import { useDataVisibility } from '@/hooks/useDataVisibility';
import { estadoPagoMovil, etiquetaCondicionPago } from '@/lib/estadoPagoMovil';
import { usePagadoPorVentaOffline, usePagadoServidor, idsPedidosSinEntregarSaldoCero } from '@/hooks/usePagadoPorVentaOffline';

type Tab = 'directas' | 'pedidos' | 'por_cobrar';

export default function RutaVentas() {
  const navigate = useNavigate();
  const { empresa, profile, user, overrideVendedorId } = useAuth();
  const pagadoPorVenta = usePagadoPorVentaOffline(empresa?.id);
  const { fmt } = useCurrency();
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>('directas');
  const { desde, hasta, setDesde, setHasta, filterByDate } = useDateFilter();
  // Super admin impersonando: usa el vendedor seleccionado en el switcher "Viendo:"
  const isSA = isSuperAdminEmail(user?.email);
  const vendedorId = (isSA && overrideVendedorId) ? overrideVendedorId : profile?.id;

  // La configuración de empresa "clientes_visibilidad" manda en app móvil.
  // 'todos' = ve todas las ventas de la empresa; 'propios' = solo las de sus clientes asignados.
  const { clientesVisibilidad } = useDataVisibility('ventas');
  const limitarPorClientesPropios = clientesVisibilidad === 'propios' && !!vendedorId;

  const { data: ventas, isLoading } = useOfflineQuery('ventas', {
    empresa_id: empresa?.id,
  }, {
    enabled: !!empresa?.id && !!vendedorId,
    orderBy: 'created_at',
    ascending: false,
  });

  const { data: clientes } = useOfflineQuery('clientes', { empresa_id: empresa?.id }, { enabled: !!empresa?.id });
  const clienteMap = new Map((clientes ?? []).map((c: any) => [c.id, c.nombre]));

  const ventasVisibles = useMemo(() => {
    const list = (ventas ?? []) as any[];
    if (!limitarPorClientesPropios) return list;
    // Mostrar SOLO las ventas que YO hice (sin importar a qué cliente).
    // Antes filtrábamos por cliente.vendedor_id, lo que hacía que una venta
    // hecha por mí a un cliente de otro vendedor desapareciera de mi lista.
    return list.filter(v => v.vendedor_id === vendedorId);
  }, [ventas, limitarPorClientesPropios, vendedorId]);


  // Cuentas por cobrar (ignora filtro de fechas para no esconder vencidas)
  const porCobrar = useMemo(() => {
    return ventasVisibles
      .filter(v => (v.saldo_pendiente ?? 0) > 0 && v.status !== 'cancelado' && v.status !== 'borrador')
      .map(v => ({ ...v, _clienteNombre: clienteMap.get(v.cliente_id) ?? 'Sin cliente' }))
      .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
  }, [ventasVisibles, clientes]);

  const totalPorCobrar = porCobrar.reduce((s, v: any) => s + (v.saldo_pendiente ?? 0), 0);

  // D-075: fuera de los días guardados en el teléfono, el rango se completa con el servidor.
  const rango = useRangoServidor<any>({
    tabla: 'ventas', empresaId: empresa?.id, filtros: { vendedor_id: vendedorId },
    desde, hasta, local: ventasVisibles,
  });
  const enrichedTodas = filterByDate((rango.data ?? []) as any[], 'fecha').map((v: any) => ({
    ...v,
    _clienteNombre: clienteMap.get(v.cliente_id) ?? 'Sin cliente',
  }));

  // Separar ventas directas (cerradas) de pedidos (aún se pueden modificar/cancelar).
  const ventasDirectas = useMemo(
    () => enrichedTodas.filter((v: any) => v.tipo !== 'pedido'),
    [enrichedTodas],
  );
  const pedidos = useMemo(
    () => enrichedTodas.filter((v: any) => v.tipo === 'pedido'),
    [enrichedTodas],
  );

  // Los totales muestran lo REALMENTE vendido: excluyen canceladas (la lista sí
  // muestra la fila cancelada con su chip, pero no suma a estos totales).
  const totalDirectas = ventasDirectas.reduce((s, v: any) => s + (v.status === 'cancelado' ? 0 : (v.total ?? 0)), 0);
  const totalPedidos = pedidos.reduce((s, v: any) => s + (v.status === 'cancelado' ? 0 : (v.total ?? 0)), 0);

  const statusColors: Record<string, string> = {
    borrador: 'bg-card/50 text-muted-foreground',
    confirmado: 'bg-primary/10 text-primary',
    entregado: 'bg-success/10 text-success',
    facturado: 'bg-success/10 text-success',
    cancelado: 'bg-destructive/10 text-destructive',
  };

  const sourceList: any[] =
    tab === 'por_cobrar' ? porCobrar : tab === 'pedidos' ? pedidos : ventasDirectas;
  const filtered = sourceList.filter((v: any) =>
    !search || v.folio?.toLowerCase().includes(search.toLowerCase()) ||
    v._clienteNombre?.toLowerCase().includes(search.toLowerCase())
  );
  // Con conexión, lo pagado de los pedidos sin entregar se toma del servidor (incluye cobros de
  // oficina y ajustes de liquidación que el celular no descarga).
  const idsPorConsultar = useMemo(() => idsPedidosSinEntregarSaldoCero(filtered), [filtered]);
  const pagadoServidor = usePagadoServidor(idsPorConsultar);
  const pagadoDe = (id: string) => pagadoServidor?.get(id) ?? pagadoPorVenta.get(id) ?? null;

  const today = new Date();
  const diasVencido = (fecha: string) =>
    Math.max(0, Math.floor((today.getTime() - new Date(fecha).getTime()) / 86400000));

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 bg-background px-4 pt-3 pb-2">
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-[18px] font-bold text-foreground">Ventas</h1>
          <button
            onClick={() => navigate('/ruta/ventas/nueva')}
            className="bg-primary text-primary-foreground rounded-xl px-3 py-1.5 text-[12px] font-semibold flex items-center gap-1 active:scale-95 transition-transform"
          >
            <Plus className="h-4 w-4" /> Nueva
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 mb-2 bg-accent rounded-lg p-[3px] border-0">
          <button
            onClick={() => setTab('directas')}
            className={`flex-1 py-1.5 rounded-lg text-[12px] font-semibold transition-colors ${tab === 'directas' ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/25' : 'text-muted-foreground'}`}
          >
            Ventas
          </button>
          <button
            onClick={() => setTab('pedidos')}
            className={`flex-1 py-1.5 rounded-lg text-[12px] font-semibold transition-colors flex items-center justify-center gap-1.5 ${tab === 'pedidos' ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/25' : 'text-muted-foreground'}`}
          >
            Pedidos
            {pedidos.length > 0 && (
              <span className="bg-warning text-warning-foreground text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[18px]">
                {pedidos.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setTab('por_cobrar')}
            className={`flex-1 py-1.5 rounded-lg text-[12px] font-semibold transition-colors flex items-center justify-center gap-1.5 ${tab === 'por_cobrar' ? 'bg-primary text-primary-foreground shadow-sm shadow-primary/25' : 'text-muted-foreground'}`}
          >
            Por cobrar
            {porCobrar.length > 0 && (
              <span className="bg-destructive text-destructive-foreground text-[10px] font-bold rounded-full px-1.5 py-0.5 min-w-[18px]">
                {porCobrar.length}
              </span>
            )}
          </button>
        </div>

        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar por folio o cliente..."
            className="w-full bg-card border border-border rounded-xl pl-9 pr-3 py-2 text-[13px] focus:outline-none focus:ring-2 focus:ring-primary/30"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        {tab === 'directas' && (
          <>
            <DateFilterBar desde={desde} hasta={hasta} onDesdeChange={setDesde} onHastaChange={setHasta} />
            <DatePresetButtons desde={desde} hasta={hasta} onDesdeChange={setDesde} onHastaChange={setHasta} />
            <AvisoRango estado={rango.estado} aviso={rango.aviso} />
            {ventasDirectas.length > 0 && (
              <div className="mt-2 bg-card rounded-xl p-3 shadow-sm flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-10 h-10 rounded-full bg-primary/10">
                    <ShoppingCart className="h-5 w-5 text-primary" strokeWidth={1.5} />
                  </div>
                  <div className="flex flex-col">
                    <p className="text-[11px] font-bold text-primary/70 uppercase tracking-wider">Total vendido</p>
                    <p className="text-xl font-bold text-primary tabular-nums">{fmt(totalDirectas)}</p>
                  </div>
                </div>
                <p className="text-xs font-semibold text-muted-foreground">{ventasDirectas.length} ventas</p>
              </div>
            )}
          </>
        )}
        {tab === 'pedidos' && (
          <>
            <DateFilterBar desde={desde} hasta={hasta} onDesdeChange={setDesde} onHastaChange={setHasta} />
            <DatePresetButtons desde={desde} hasta={hasta} onDesdeChange={setDesde} onHastaChange={setHasta} />
            <AvisoRango estado={rango.estado} aviso={rango.aviso} />
            {pedidos.length > 0 && (
              <div className="mt-2 bg-warning/8 border border-warning/20 rounded-xl p-3 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex items-center justify-center w-10 h-10 rounded-full bg-warning/10">
                    <ShoppingCart className="h-5 w-5 text-warning" strokeWidth={1.5} />
                  </div>
                  <div className="flex flex-col">
                    <p className="text-[11px] font-bold text-warning/80 uppercase tracking-wider">Total en pedidos</p>
                    <p className="text-xl font-bold text-warning tabular-nums">{fmt(totalPedidos)}</p>
                    <p className="text-[10px] text-muted-foreground">No son ventas cerradas · pueden cambiar</p>
                  </div>
                </div>
                <p className="text-xs font-semibold text-muted-foreground">{pedidos.length} pedidos</p>
              </div>
            )}
          </>
        )}
        {tab === 'por_cobrar' && porCobrar.length > 0 && (
          <div className="mt-2 bg-destructive/8 border border-destructive/20 rounded-xl p-3 flex items-center justify-between">
            <div>
              <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Total por cobrar</p>
              <p className="text-xl font-bold text-destructive tabular-nums">{fmt(totalPorCobrar)}</p>
            </div>
            <p className="text-xs text-muted-foreground">{porCobrar.length} ventas</p>
          </div>
        )}
      </div>


      <div className="flex-1 px-4 space-y-1.5 pb-4">
        {isLoading && <p className="text-center text-muted-foreground text-[13px] py-8">Cargando...</p>}
        {filtered.map((v: any) => {
          const esCredito = v.condicion_pago === 'credito';
          const pago = estadoPagoMovil(v, pagadoDe(v.id));
          const dias = tab === 'por_cobrar' ? diasVencido(v.fecha) : 0;
          return (
            <div
              key={v.id}
              className="w-full bg-card border border-border rounded-xl p-2.5 flex items-center gap-2.5 text-left"
            >
              <button
                onClick={() => navigate(`/ruta/ventas/${v.id}`)}
                className="flex-1 min-w-0 text-left active:opacity-70"
              >
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-semibold text-foreground">{v.folio ?? '—'}</span>
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${statusColors[v.status] ?? ''}`}>
                    {v.status}
                  </span>
                  <span className={`text-[10px] font-medium ${esCredito ? 'text-warning' : 'text-muted-foreground'}`}>
                    · {etiquetaCondicionPago(v.condicion_pago)}
                  </span>
                </div>
                <p className="text-[12px] text-muted-foreground truncate mt-0.5">{v._clienteNombre}</p>
                <p className="text-[11px] text-muted-foreground">
                  {fmtDate(v.fecha)}
                  {tab === 'por_cobrar' && dias > 0 && (
                    <span className={`ml-2 font-medium ${dias > 30 ? 'text-destructive' : dias > 15 ? 'text-warning' : 'text-muted-foreground'}`}>
                      · {dias}d
                    </span>
                  )}
                </p>
              </button>
              <div className="text-right shrink-0">
                <p className="text-[14px] font-bold text-foreground">{fmt(v.total ?? 0)}</p>
                {pago.tipo === 'saldo' && (
                  <p className="text-[11px] font-medium text-destructive">Saldo: {fmt(pago.monto)}</p>
                )}
                {pago.tipo === 'pendiente' && (
                  <p className="text-[11px] font-medium text-warning">Pendiente de pago</p>
                )}
                {pago.tipo === 'pagado' && (
                  <p className="text-[11px] font-medium text-primary">Pagado</p>
                )}
              </div>
              {tab === 'por_cobrar' ? (
                <button
                  onClick={() => navigate(`/ruta/ventas/${v.id}`)}
                  className="shrink-0 bg-success text-white rounded-lg px-2 py-1.5 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform"
                  title="Cobrar"
                >
                  <Banknote className="h-3.5 w-3.5" />
                  Cobrar
                </button>
              ) : (
                <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0" />
              )}
            </div>
          );
        })}
        {!isLoading && filtered.length === 0 && (
          <p className="text-center text-muted-foreground text-[13px] py-8">
            {tab === 'por_cobrar' ? 'Sin cuentas por cobrar 🎉' : tab === 'pedidos' ? 'No hay pedidos' : 'No hay ventas'}
          </p>
        )}
      </div>

    </div>
  );
}
