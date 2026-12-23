import { useState, useCallback, useEffect, useMemo } from 'react';
import { clienteCoincide } from '@/lib/buscarCliente';
import { useNavigate, useLocation } from 'react-router-dom';
import { Search, Phone, MapPin, ChevronUp, ChevronDown, Calendar, Navigation, ShoppingCart, Crosshair, Loader2, CheckCircle2, MoreVertical, Plus, Info } from 'lucide-react';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useAuth } from '@/contexts/AuthContext';
import { useOfflineQuery, useOfflineMutation } from '@/hooks/useOfflineData';
import { useDataVisibility } from '@/hooks/useDataVisibility';
import { usePermisos } from '@/hooks/usePermisos';
import { cn , todayLocal } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import AlertasVendedor from '@/components/ruta/AlertasVendedor';
import ClienteHistorial from '@/components/ruta/ClienteHistorial';
import { toast } from 'sonner';
import { locationService } from '@/lib/locationService';
import { queueOperation } from '@/lib/syncQueue';
import { deterministicUuid } from '@/lib/deterministicId';
import { supabase } from '@/lib/supabase';
import { fetchAllPages } from '@/lib/supabasePaginate';
import { useQuery } from '@tanstack/react-query';
import { useClienteOrdenRuta, swapOrdenRuta, useInvalidateOrdenRuta } from '@/hooks/useClienteOrdenRuta';
import { useRealtimeInvalidate } from '@/hooks/useRealtimeInvalidate';
import { clienteTieneDia, diaFromDate } from '@/lib/rutaDays';
import { isSuperAdminEmail } from '@/lib/superAdminEmail';
import { tocaVisitaPorFrecuencia, etiquetaFrecuencia, esFrecuenciaCalendario, tocaVisitaCliente, fechaProximaDelDia } from '@/lib/frecuenciaVisita';
import { useZonaFiltroRuta, clienteEnZona } from '@/components/ruta/ZonaFiltroRuta';


const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];

// localStorage as offline fallback
const VISITED_KEY = () => `rutapp_visited_${todayLocal()}`;

function getLocalVisitedSet(): Set<string> {
  try {
    const raw = localStorage.getItem(VISITED_KEY());
    return raw ? new Set(JSON.parse(raw)) : new Set();
  } catch { return new Set(); }
}

function saveLocalVisitedSet(set: Set<string>) {
  localStorage.setItem(VISITED_KEY(), JSON.stringify([...set]));
}

export default function RutaClientes() {
  const navigate = useNavigate();
  const location = useLocation();
  const { empresa, profile, user, overrideEmpresaId, overrideVendedorId } = useAuth();
  // Super admin viendo como un vendedor: también en su propia empresa (sin cambiar de empresa).
  // Antes solo contaba al cambiar de empresa; en la propia, el vendedor elegido en la barra SA
  // se ignoraba y la lista salía vacía (sin pendientes ni botón Navegar), a diferencia de
  // Navegar y Ventas, que sí lo respetan.
  const saVendedorPropio = !overrideEmpresaId && isSuperAdminEmail(user?.email) && !!overrideVendedorId;
  const isSAOverride = !!overrideEmpresaId || saVendedorPropio;
  const effectiveVendedorId = isSAOverride ? overrideVendedorId : (profile?.id ?? null);
  const { clientesVisibilidad } = useDataVisibility('clientes');
  const { hasPermisoMovil } = usePermisos();
  const canCrearCliente = hasPermisoMovil('ruta.cliente_crear');
  const [search, setSearch] = useState('');
  const diaHoy = diaFromDate(todayLocal());
  const [diaFiltro, setDiaFiltro] = useState<string>(diaHoy);
  const [modo, setModo] = useState<'visitas' | 'visitados' | 'todos'>('visitas');
  // Zona universal (barra arriba de las pestañas; la misma en Entregas, CxC y Navegar).
  const { zona, setZona } = useZonaFiltroRuta();
  const [historialCliente, setHistorialCliente] = useState<{ id: string; nombre: string } | null>(null);
  const [capturingGpsId, setCapturingGpsId] = useState<string | null>(null);
  const [localVisited, setLocalVisited] = useState<Set<string>>(getLocalVisitedSet);
  const { mutate: offlineMutate } = useOfflineMutation();

  // Fetch today's visits from the database (works across devices)
  const todayStr = todayLocal();
  const { data: dbVisitas } = useQuery({
    queryKey: ['ruta-visitas-hoy', empresa?.id, todayStr],
    enabled: !!empresa?.id,
    queryFn: async () => {
      const startOfDay = `${todayStr}T00:00:00`;
      const endOfDay = `${todayStr}T23:59:59`;
      const { data } = await supabase
        .from('visitas')
        .select('cliente_id')
        .eq('empresa_id', empresa!.id)
        .gte('fecha', startOfDay)
        .lte('fecha', endOfDay);
      return data ?? [];
    },
    staleTime: 30_000,
  });

  // Última visita previa por cliente (40 días) para respetar la frecuencia
  // quincenal/mensual. Si falla o está offline, el mapa queda vacío y el
  // cliente se muestra (comportamiento anterior, nunca oculta de más).
  const { data: visitasPrevias } = useQuery({
    queryKey: ['ruta-visitas-previas', empresa?.id, todayStr],
    enabled: !!empresa?.id,
    // Son días anteriores a hoy: no cambian durante el día (la llave lleva la fecha).
    staleTime: 6 * 60 * 60 * 1000,
    queryFn: async () => {
      const inicio = new Date(new Date(`${todayStr}T12:00:00`).getTime() - 40 * 86400000).toISOString();
      // Una fila por cliente (última visita) calculada en la base; antes se bajaban todas las
      // visitas de la empresa de 40 días en cada celular. Paginado por si hay más de 1000 clientes.
      return fetchAllPages<{ cliente_id: string | null; fecha: string | null }>((from, to) => (supabase as any)
        .rpc('ultima_visita_por_cliente', { p_empresa_id: empresa!.id, p_desde: inicio, p_hasta: `${todayStr}T00:00:00` })
        .order('cliente_id')
        .range(from, to));
    },
  });

  const ultimaVisitaPorCliente = useMemo(() => {
    const map = new Map<string, string>();
    (visitasPrevias ?? []).forEach((v: any) => {
      if (!v.cliente_id || !v.fecha) return;
      const prev = map.get(v.cliente_id);
      if (!prev || v.fecha > prev) map.set(v.cliente_id, v.fecha);
    });
    return map;
  }, [visitasPrevias]);


  // Realtime: invalida visitas cuando hay cambios (reemplaza refetchInterval 60s).
  // Solo las visitas de este usuario: antes cada visita de cualquier vendedor
  // re-descargaba las de toda la empresa en todos los celulares.
  useRealtimeInvalidate({
    table: 'visitas', empresaId: empresa?.id, queryKeys: [['ruta-visitas-hoy', empresa?.id, todayStr]],
    filter: !isSAOverride && user?.id ? `user_id=eq.${user.id}` : undefined,
  });

  // Reconcile: drop local visits that have NO DB record (ghost visits from cancelled flows)
  useEffect(() => {
    if (!dbVisitas) return;
    const dbSet = new Set((dbVisitas as any[]).map(v => v.cliente_id).filter(Boolean));
    setLocalVisited(prev => {
      const cleaned = new Set([...prev].filter(id => dbSet.has(id)));
      if (cleaned.size !== prev.size) {
        saveLocalVisitedSet(cleaned);
        return cleaned;
      }
      return prev;
    });
  }, [dbVisitas]);

  // Merge DB visits + local (offline) visits
  const visited = useMemo(() => {
    const merged = new Set(localVisited);
    dbVisitas?.forEach((v: any) => { if (v.cliente_id) merged.add(v.cliente_id); });
    return merged;
  }, [localVisited, dbVisitas]);

  // Sync localStorage on mount, navigation back, and focus
  useEffect(() => {
    setLocalVisited(getLocalVisitedSet());
  }, [location.key]);

  useEffect(() => {
    const onFocus = () => setLocalVisited(getLocalVisitedSet());
    window.addEventListener('focus', onFocus);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setLocalVisited(getLocalVisitedSet());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const markVisited = useCallback(async (clienteId: string) => {
    setLocalVisited(prev => {
      const next = new Set(prev);
      next.add(clienteId);
      saveLocalVisitedSet(next);
      return next;
    });
    // ANTES: la marca de "visitado" solo quedaba en localStorage del teléfono,
    // así que NO aparecía en el reporte de supervisor (que lee la tabla visitas).
    // Solo se registraban las visitas que venían con venta. Ahora también se
    // crea la fila en `visitas` (offline-safe). Id determinista por día para no
    // duplicar si se re-marca.
    if (!empresa?.id || !user?.id) return;
    try {
      const loc = locationService.getLastKnownLocation();
      const id = await deterministicUuid('visita', empresa.id, clienteId, user.id, todayLocal());
      await queueOperation('visitas', 'insert', {
        id, empresa_id: empresa.id, cliente_id: clienteId, user_id: user.id,
        tipo: 'sin_compra', motivo: null, notas: null,
        gps_lat: loc?.lat ?? null, gps_lng: loc?.lng ?? null,
        venta_id: null, fecha: new Date().toISOString(), created_at: new Date().toISOString(),
      }, 'id');
    } catch (e) { console.warn('No se pudo registrar la visita', e); }
  }, [empresa?.id, user?.id]);

  const unmarkVisited = useCallback(async (clienteId: string) => {
    setLocalVisited(prev => {
      const next = new Set(prev);
      next.delete(clienteId);
      saveLocalVisitedSet(next);
      return next;
    });
    // Borra la visita creada por la marca (mismo id determinista del día).
    if (!empresa?.id || !user?.id) return;
    try {
      const id = await deterministicUuid('visita', empresa.id, clienteId, user.id, todayLocal());
      await queueOperation('visitas', 'delete', { id }, 'id');
    } catch (e) { console.warn('No se pudo quitar la visita', e); }
  }, [empresa?.id, user?.id]);

  const captureGps = useCallback(async (cliente: any) => {
    const loc = locationService.getLastKnownLocation();
    if (!loc) {
      toast.error('Aún no se tiene ubicación GPS. Espera unos segundos e intenta de nuevo.');
      return;
    }
    setCapturingGpsId(cliente.id);
    await offlineMutate('clientes', 'update', {
      ...cliente,
      gps_lat: loc.lat,
      gps_lng: loc.lng,
    });
    refetch();
    setCapturingGpsId(null);
    toast.success(`GPS guardado para ${cliente.nombre}`);
  }, [offlineMutate]);

  const offlineRes = useOfflineQuery('clientes', {
    empresa_id: empresa?.id,
    status: 'activo',
  }, {
    enabled: !!empresa?.id && !isSAOverride,
    orderBy: 'orden',
  });
  const saRes = useQuery({
    queryKey: ['sa-ruta-clientes', empresa?.id],
    enabled: !!empresa?.id && isSAOverride,
    queryFn: async () => {
      const data = await fetchAllPages((from, to) =>
        supabase.from('clientes')
          .select('*').eq('empresa_id', empresa!.id).eq('status', 'activo').order('orden').range(from, to)
      );
      return data ?? [];
    },
  });
  const clientes = isSAOverride ? saRes.data : offlineRes.data;
  const isLoading = isSAOverride ? saRes.isLoading : offlineRes.isLoading;
  const refetch = isSAOverride ? saRes.refetch : offlineRes.refetch;
  const { data: allEntregas } = useOfflineQuery('entregas', { empresa_id: empresa?.id }, { enabled: !!empresa?.id });

  // Read the SAME table the desktop "Mapa de Clientes" writes to
  // so mobile shows literally the same numbering the supervisor optimized.
  const { ordenMap } = useClienteOrdenRuta(effectiveVendedorId, diaFiltro);
  const invalidateOrdenRuta = useInvalidateOrdenRuta();

  // Clientes que tienen entregas asignadas al usuario actual como REPARTIDOR (vendedor_ruta_id).
  // Un cliente solo tiene un vendedor, pero puede tener varios repartidores, así que
  // en modo 'propios' también deben verse los clientes de sus entregas asignadas.
  const clientesComoRepartidor = useMemo(() => {
    const set = new Set<string>();
    const uid = effectiveVendedorId ?? profile?.id;
    if (!uid) return set;
    (allEntregas ?? []).forEach((e: any) => {
      if (e.vendedor_ruta_id === uid && e.cliente_id) set.add(e.cliente_id);
    });
    return set;
  }, [allEntregas, effectiveVendedorId, profile?.id]);

  // Filter by vendedor assignment when visibility is 'propios'
  const myClientes = (clientes ?? []).filter((c: any) => {
    if (isSAOverride && effectiveVendedorId) {
      return c.vendedor_id === effectiveVendedorId || clientesComoRepartidor.has(c.id);
    }
    if (clientesVisibilidad === 'propios' && profile?.id) {
      return c.vendedor_id === profile.id || clientesComoRepartidor.has(c.id);
    }
    return true;
  });

  // Frecuencia: un cliente quincenal/mensual solo entra a la lista de visitas
  // cuando ya pasó su intervalo desde la última visita registrada. Antes solo
  // se miraba `dia_visita`, por eso los quincenales salían cada 8 días.
  // D-074: cada 2/3 semanas se evalúa en la fecha del día que se está viendo (calendario fijo);
  // las demás frecuencias, como siempre, contra hoy.
  const fechaDiaFiltro = useMemo(() => fechaProximaDelDia(diaFiltro, todayStr), [diaFiltro, todayStr]);
  const tocaHoy = useCallback((c: any) => (
    esFrecuenciaCalendario(c.frecuencia)
      ? tocaVisitaCliente(c, null, fechaDiaFiltro)
      : tocaVisitaPorFrecuencia(c.frecuencia, ultimaVisitaPorCliente.get(c.id) ?? null, todayStr)
  ), [ultimaVisitaPorCliente, todayStr, fechaDiaFiltro]);

  // Lista del modo/día/búsqueda, antes de la zona (base del reordenamiento y de los conteos por zona).
  const filteredBase = myClientes.filter((c: any) => {
    if (search) {
      if (!clienteCoincide(c, search, [c.direccion])) return false;
    }
    if (modo === 'visitas') {
      if (visited.has(c.id)) return false;
      return clienteTieneDia(c, diaFiltro) && tocaHoy(c);
    }
    if (modo === 'visitados') {
      return visited.has(c.id);
    }
    return true;
  }).sort((a: any, b: any) => {
    // Priority 1: optimized order from desktop (cliente_orden_ruta)
    const oa = ordenMap.get(a.id);
    const ob = ordenMap.get(b.id);
    if (oa != null && ob != null) return oa - ob;
    if (oa != null) return -1;
    if (ob != null) return 1;
    // Priority 2: legacy global orden on the cliente row
    return (a.orden ?? 9999) - (b.orden ?? 9999);
  });
  const filtered = zona ? filteredBase.filter((c: any) => clienteEnZona(c, zona)) : filteredBase;

  const visitadosCount = myClientes.filter((c: any) => visited.has(c.id) && clienteEnZona(c, zona)).length;
  const pendientesCount = myClientes.filter((c: any) => {
    if (visited.has(c.id) || !clienteEnZona(c, zona)) return false;
    return clienteTieneDia(c, diaFiltro) && tocaHoy(c);
  }).length;

  const clienteById = useMemo(() => new Map((clientes ?? []).map((c: any) => [c.id, c])), [clientes]);
  const paradasNavegablesCount = useMemo(() => {
    const clientesDelDia = myClientes.filter((c: any) => c.gps_lat && c.gps_lng && clienteTieneDia(c, diaFiltro) && clienteEnZona(c, zona)).length;
    const entregasDelDia = (allEntregas ?? []).filter((e: any) => {
      const cliente = clienteById.get(e.cliente_id) as any;
      return (e.status === 'cargado' || e.status === 'en_ruta')
        && (e.fecha ?? '').slice(0, 10) === todayStr
        && (e.vendedor_ruta_id ? e.vendedor_ruta_id === effectiveVendedorId : e.vendedor_id === effectiveVendedorId)
        && !!cliente?.gps_lat && !!cliente?.gps_lng && clienteEnZona(cliente, zona);
    }).length;
    return clientesDelDia + entregasDelDia;
  }, [myClientes, allEntregas, clienteById, diaFiltro, todayStr, effectiveVendedorId, zona]);

  const moveItem = useCallback(async (idx: number, direction: 'up' | 'down') => {
    if (!filtered || !empresa?.id) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= filtered.length) return;
    // Con zona elegida se reordena sobre la ruta completa del día (todas las zonas):
    // guardar solo la zona visible borraría el orden de las demás.
    const ordenCompleto = filteredBase.map((c: any) => c.id);
    const fromIdx = ordenCompleto.indexOf(filtered[idx].id);
    const toIdx = ordenCompleto.indexOf(filtered[targetIdx].id);
    if (fromIdx < 0 || toIdx < 0) return;
    try {
      await swapOrdenRuta({
        empresaId: empresa.id,
        vendedorId: profile?.id ?? null,
        dia: diaFiltro,
        currentOrder: ordenCompleto,
        fromIdx,
        toIdx,
      });
      invalidateOrdenRuta();
    } catch (e: any) {
      toast.error(e?.message || 'No se pudo reordenar (necesitas conexión)');
    }
  }, [filtered, filteredBase, empresa?.id, profile?.id, diaFiltro, invalidateOrdenRuta]);

  const openMaps = (lat: number, lng: number, nombre: string) => {
    window.open(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&destination_place_id=${encodeURIComponent(nombre)}`, '_blank');
  };

  return (
    <div className="flex flex-col h-full">
      <div className="sticky top-0 z-10 bg-card px-4 pt-2 pb-1 space-y-2">

        <div className="flex items-center gap-2">
          <h1 className="text-[18px] font-bold text-foreground">Clientes</h1>
          <Badge variant="secondary" className="text-[11px]">{pendientesCount} pendientes</Badge>
          {paradasNavegablesCount > 0 && (
            <button
              onClick={() => navigate('/ruta/navegacion')}
              className="ml-auto inline-flex items-center gap-1.5 rounded-xl bg-primary px-2.5 py-1 text-[11px] font-semibold text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              <Navigation className="h-3.5 w-3.5" /> Navegar
            </button>
          )}
        </div>

        <div className="flex gap-0.5 bg-accent rounded-lg p-[4px] border-0">
          <button
            onClick={() => setModo('visitas')}
            className={cn(
              "flex-1 py-1.5 rounded-md text-[11px] font-semibold transition-colors relative",
              modo === 'visitas' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground"
            )}
          >
            Pendientes
            {pendientesCount > 0 && (
              <span className={cn(
                "ml-0.5 text-[9px] px-1 py-px rounded-full font-bold",
                modo === 'visitas' ? "bg-primary-foreground/20 text-primary-foreground" : "bg-primary/10 text-primary"
              )}>{pendientesCount}</span>
            )}
          </button>
          <button
            onClick={() => setModo('visitados')}
            className={cn(
              "flex-1 py-1.5 rounded-md text-[11px] font-semibold transition-colors relative",
              modo === 'visitados' ? "bg-emerald-600 text-white shadow-sm" : "text-muted-foreground"
            )}
          >
            Visitados
            {visitadosCount > 0 && (
              <span className={cn(
                "ml-0.5 text-[9px] px-1 py-px rounded-full font-bold",
                modo === 'visitados' ? "bg-white/20 text-white" : "bg-emerald-500/10 text-emerald-600"
              )}>{visitadosCount}</span>
            )}
          </button>
          <button
            onClick={() => setModo('todos')}
            className={cn(
              "flex-1 py-1.5 rounded-md text-[11px] font-semibold transition-colors",
              modo === 'todos' ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground"
            )}
          >
            Todos
          </button>
        </div>

        {modo === 'visitas' && (
          <div className="flex gap-1.5 overflow-x-auto pb-1 -mx-1 px-1 scrollbar-none">
            {DIAS.map(d => {
              const count = myClientes.filter((c: any) => clienteTieneDia(c, d) && clienteEnZona(c, zona)).length;
              return (
                <button
                  key={d}
                  onClick={() => setDiaFiltro(d)}
                  className={cn(
                    "shrink-0 px-3 py-2 rounded-full text-xs font-semibold transition-colors capitalize",
                    diaFiltro === d ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground"
                  )}
                >
                  {d.slice(0, 3)}
                  {count > 0 && <span className="ml-1 opacity-70">({count})</span>}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder="Buscar por nombre, código o dirección..."
              className="w-full bg-card border border-border rounded-xl pl-9 pr-3 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30"
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          <button
            onClick={() => navigate('/ruta/ventas/nueva')}
            className="shrink-0 h-[44px] w-[44px] rounded-xl bg-emerald-600 text-white flex items-center justify-center active:scale-90 transition-transform"
            title="Venta rápida (elegir cliente después)"
          >
            <ShoppingCart className="h-5 w-5" />
          </button>
          {canCrearCliente && (
            <button
              onClick={() => navigate(`/ruta/clientes/nuevo?vendedorId=${profile?.id ?? ''}`)}
              className="shrink-0 h-[44px] w-[44px] rounded-xl bg-primary text-primary-foreground flex items-center justify-center active:scale-90 transition-transform"
              title="Nuevo cliente"
            >
              <Plus className="h-5 w-5" />
            </button>
          )}
        </div>
      </div>

      

      <div className="flex-1 overflow-auto px-4 space-y-2 pb-4 pt-2">
        {isLoading && <p className="text-center text-muted-foreground text-sm py-8">Cargando...</p>}

        {filtered.map((c: any, idx: number) => {
          const isVisited = visited.has(c.id);
          return (
            <div key={c.id} className={cn(
              "bg-card border rounded-xl px-2.5 py-2 active:bg-card transition-colors",
              isVisited ? "border-emerald-500/40 bg-emerald-500/5" : "border-border"
            )}>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => isVisited ? unmarkVisited(c.id) : markVisited(c.id)}
                  className={cn(
                    "w-7 h-7 rounded-md flex items-center justify-center transition-all active:scale-90 shrink-0",
                    isVisited
                      ? "bg-emerald-500 text-white"
                      : "bg-primary/10 text-primary"
                  )}
                  title={isVisited ? 'Desmarcar visitado' : 'Marcar como visitado'}
                >
                  {isVisited
                    ? <CheckCircle2 className="h-3.5 w-3.5" />
                    : <span className="font-bold text-[11px]">{idx + 1}</span>
                  }
                </button>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-1">
                    <button onClick={() => setHistorialCliente({ id: c.id, nombre: c.nombre })} className={cn(
                      "text-[13px] font-semibold truncate text-left flex-1 min-w-0",
                      isVisited ? "text-emerald-700 dark:text-emerald-300" : "text-foreground"
                    )}>{c.nombre}</button>
                    {c.codigo && <span className="text-[10px] text-muted-foreground font-mono shrink-0">{c.codigo}</span>}
                  </div>
                  {c.direccion && (
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1 truncate leading-tight">
                      <MapPin className="h-2.5 w-2.5 shrink-0" />{c.direccion}{c.colonia ? `, ${c.colonia}` : ''}
                    </p>
                  )}
                  {modo === 'todos' && (c.dia_visita?.length > 0 || etiquetaFrecuencia(c.frecuencia)) && (
                    <div className="flex gap-0.5 mt-0.5 flex-wrap">
                      {(c.dia_visita ?? []).map((d: string) => (
                        <span key={d} className={cn(
                          "text-[9px] px-1 py-px rounded-full font-medium capitalize",
                          clienteTieneDia({ dia_visita: [d] }, diaHoy) ? "bg-primary/10 text-primary" : "bg-card border border-border text-muted-foreground"
                        )}>
                          {d.slice(0, 3)}
                        </span>
                      ))}
                      {etiquetaFrecuencia(c.frecuencia) && (
                        <span className="text-[9px] px-1 py-px rounded-full font-medium bg-card border border-border text-muted-foreground">
                          {etiquetaFrecuencia(c.frecuencia)}
                        </span>
                      )}
                    </div>
                  )}

                </div>

                {modo !== 'visitados' && (
                  <div className="flex flex-col shrink-0">
                    <button onClick={() => moveItem(idx, 'up')} disabled={idx === 0}
                      className={cn("p-0.5", idx === 0 ? "opacity-20" : "text-muted-foreground active:text-primary")}>
                      <ChevronUp className="h-3.5 w-3.5" />
                    </button>
                    <button onClick={() => moveItem(idx, 'down')} disabled={idx === filtered.length - 1}
                      className={cn("p-0.5", idx === filtered.length - 1 ? "opacity-20" : "text-muted-foreground active:text-primary")}>
                      <ChevronDown className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                <button onClick={() => {
                  navigate(`/ruta/ventas/nueva?clienteId=${c.id}`);
                }}
                  className="h-7 w-7 rounded-md bg-primary/10 flex items-center justify-center text-primary active:scale-90 transition-transform shrink-0">
                  <ShoppingCart className="h-3.5 w-3.5" />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="h-7 w-7 rounded-md flex items-center justify-center text-muted-foreground active:bg-muted shrink-0">
                      <MoreVertical className="h-3.5 w-3.5" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="min-w-[160px]">
                    <DropdownMenuItem onClick={() => navigate(`/ruta/clientes/${c.id}`)}>
                      <Info className="h-4 w-4 mr-2" />
                      Ver datos
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => captureGps(c)} disabled={capturingGpsId === c.id}>
                      {capturingGpsId === c.id
                        ? <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        : <Crosshair className="h-4 w-4 mr-2" />}
                      {c.gps_lat ? 'Actualizar GPS' : 'Capturar GPS'}
                    </DropdownMenuItem>
                    {c.gps_lat && c.gps_lng && (
                      <DropdownMenuItem onClick={() => openMaps(c.gps_lat!, c.gps_lng!, c.nombre)}>
                        <Navigation className="h-4 w-4 mr-2" />
                        Navegar
                      </DropdownMenuItem>
                    )}
                    {c.telefono && (
                      <DropdownMenuItem onClick={() => window.open(`tel:${c.telefono}`)}>
                        <Phone className="h-4 w-4 mr-2" />
                        Llamar
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          );
        })}

        {!isLoading && filtered.length === 0 && zona && (
          <div className="text-center py-12">
            <MapPin className="h-12 w-12 mx-auto mb-3 text-muted-foreground/30" />
            <p className="text-muted-foreground text-base">No hay clientes de esta zona en esta vista</p>
            <button
              onClick={() => setZona('')}
              className="mt-3 inline-flex items-center rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground active:scale-95"
            >
              Ver todas las zonas
            </button>
          </div>
        )}

        {!isLoading && filtered.length === 0 && !zona && (
          <div className="text-center py-12">
            {modo === 'visitados' ? (
              <>
                <CheckCircle2 className="h-12 w-12 mx-auto mb-3 text-muted-foreground/30" />
                <p className="text-muted-foreground text-base">Aún no has visitado clientes hoy</p>
                <p className="text-muted-foreground/60 text-sm mt-1">Toca el número del cliente para marcarlo como visitado</p>
              </>
            ) : (
              <>
                <Calendar className="h-12 w-12 mx-auto mb-3 text-muted-foreground/30" />
                <p className="text-muted-foreground text-base">
                  {modo === 'visitas'
                    ? pendientesCount === 0 && visitadosCount > 0
                      ? '🎉 ¡Visitaste a todos los clientes del día!'
                      : `No hay visitas programadas para el ${diaFiltro}`
                    : 'No se encontraron clientes'}
                </p>
              </>
            )}
          </div>
        )}
      </div>

      {historialCliente && (
        <ClienteHistorial clienteId={historialCliente.id} clienteNombre={historialCliente.nombre} onClose={() => setHistorialCliente(null)} />
      )}
    </div>
  );
}
