import { useState, useCallback, useMemo } from 'react';
import { clienteTextoBusqueda } from '@/lib/buscarCliente';
import { AlertTriangle, Loader2, RefreshCw } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { usePermisos } from '@/hooks/usePermisos';
import { condicionPagoDesdeCliente } from '@/lib/condicionPago';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { OdooStatusbar } from '@/components/OdooStatusbar';
import { OdooTabs } from '@/components/OdooTabs';
import { VentaFormHeader } from '@/components/venta/VentaFormHeader';
import { VentaPagosTab, type Pago } from '@/components/venta/VentaPagosTab';
import { VentaEntregasTab } from '@/components/venta/VentaEntregasTab';
import { VentaDevolucionesTab } from '@/components/venta/VentaDevolucionesTab';
import { DevolucionVentaModal } from '@/components/venta/DevolucionVentaModal';
import { VentaGastosTab } from '@/components/venta/VentaGastosTab';
import { FacturaDrawer } from '@/components/facturacion/FacturaDrawer';
import { VentaHistorialTab } from '@/components/venta/VentaHistorialTab';
import { CfdiHistory } from '@/components/facturacion/CfdiHistory';
import { TableSkeleton } from '@/components/TableSkeleton';
import DocumentPreviewModal from '@/components/DocumentPreviewModal';
import { VentaCheckoutModal } from '@/components/venta/VentaCheckoutModal';
import { LotesLineaMovilModal, type LoteAsignacion } from '@/components/lotes/LotesLineaMovilModal';
import { lotesLabel } from '@/lib/lotesFefo';
import { useManejaLotes } from '@/hooks/useManejaLotes';
import { VentaLineaLotesDialog } from '@/components/lotes/VentaLineaLotesDialog';
import { toast } from 'sonner';
import type { StatusVenta } from '@/types';
import { useVentaForm, VENTA_STEPS_FULL, VENTA_STEPS_INMEDIATA } from './useVentaForm';
import { VentaFormFields } from './VentaFormFields';
import { VentaLineasTab } from './VentaLineasTab';
import { generarVentaPdf } from './VentaPdfHandler';
import { phoneWithLada } from '@/lib/phoneWithLada';
import { fmtMoney } from '@/lib/currency';

import { printTicket, buildTicketDataFromVenta } from '@/lib/printTicketUtil';
import { fetchVentaDesktopTicketSaldo } from '@/lib/ventaDesktopTicketSaldo';
import { printCobroTicket } from '@/lib/cobroTicket';
import { fmtDate, todayInTimezone, cn } from '@/lib/utils';
import { useCurrency } from '@/hooks/useCurrency';
import { isSuperAdminEmail } from '@/lib/superAdminEmail';
import { nextVisitDate } from '@/lib/nextVisitDate';
import { RepriceListaDialog } from '@/components/venta/RepriceListaDialog';
import { useVendedores, usePerfilesNombres } from '@/hooks/useClientes';
import { ticketAnchoEmpresa } from '@/lib/ticketPdf';
import { ConvertirPedidoDialog } from '@/components/venta/ConvertirPedidoDialog';
import { puedeConvertirPedido, type ResultadoConversion } from '@/lib/convertirPedido';
import { motivoAlmacenBloqueado } from '@/lib/editarVentaEncabezado';

export default function VentaFormPage() {
  const isMobile = useIsMobile();
  const { hasPermiso, isOwner } = usePermisos();
  const canDeleteCancelada = hasPermiso('ventas', 'eliminar');
  const canEditCondicion = hasPermiso('ventas.editar_condicion_pago', 'ver');
  const canChangePrice = isOwner || hasPermiso('ventas.cambiar_precio', 'ver');
  const canApplyDiscount = isOwner || hasPermiso('ventas.aplicar_descuento', 'ver');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showCheckout, setShowCheckout] = useState(false);
  const [showPago, setShowPago] = useState(false);
  const [checkoutSaving, setCheckoutSaving] = useState(false);
  const [showDevolucion, setShowDevolucion] = useState(false);
  const [showConvertir, setShowConvertir] = useState(false);
  const h = useVentaForm();
  const { data: vendedoresList } = useVendedores();
  const { data: perfilesNombres } = usePerfilesNombres();
  const manejaLotesEmpresa = useManejaLotes();
  const {
    id, isNew, form, lineas, setLineas, readOnly, isLoading, ventaLoadError, catalogLoadError, retryInitialLoad,
    profile, user, empresa, navigate, queryClient,
    clientesList, productosList, tarifasList, almacenesList,
    entregasExistentes, entregasActivas, hayEntregas, remaining, fullyDelivered, canCreateEntrega, lineDeliverySummary,
    pagosData, totalPagado, saldoPendiente, totals, promoResults,
    pdfBlob, setPdfBlob, showPdfModal, setShowPdfModal, showFacturaDrawer, setShowFacturaDrawer,
    sinImpuestos, setSinImpuestos, pricingReady,
    pendingReprice, confirmReprice, dismissReprice,
    saveVenta, crearEntrega, PinDialog,
    set, handleProductSelect, handleSave: baseSave, handleDelete, handleStatusChange, handleAddPago,
    handleCancelPago, handleReactivarPago, handleDeletePago, handleUpdatePago,
    addLine, updateLine, removeLine, setCellRef, handleCellKeyDown, navigateCell, changeLineListaPrecio,
  } = h;
  const { fmt: fmtMoneda } = useCurrency();
  // D-062: pedido en borrador/confirmado sin entregas activas → «Convertir a venta directa».
  const puedeConvertir = !isNew && !h.editandoConfirmada
    && puedeConvertirPedido(form as Parameters<typeof puedeConvertirPedido>[0], { entregasActivas: entregasActivas.length, tienePermiso: hasPermiso('ventas', 'editar') });
  const abrirConvertir = () => {
    if (h.dirty) { toast.error('Guarda los cambios del pedido antes de convertirlo'); return; }
    setShowConvertir(true);
  };
  const onPedidoConvertido = async (r: ResultadoConversion) => {
    for (const k of ['venta-pagos', 'ventas', 'cxc', 'saldos', 'stock-almacen-form', 'productos', 'apartado-disponible']) {
      queryClient.invalidateQueries({ queryKey: k === 'venta-pagos' ? [k, form.id] : [k] });
    }
    await h.recargarVenta();
    // Igual que una venta: si queda saldo se abre el cobro.
    if (r.saldo_pendiente > 0.005) setShowPago(true);
  };

  // Wrap handleSave: for venta_directa, open checkout modal after save+confirm
  const handleSave = useCallback(async (autoConfirm = false) => {
    if (form.tipo === 'venta_directa' && isNew) {
      // Save + auto-confirm, then open checkout
      const ventaId = await baseSave(true);
      if (ventaId) {
        setShowCheckout(true);
      }
    } else {
      await baseSave(autoConfirm);
    }
  }, [form.tipo, isNew, baseSave]);

  // Fetch pending accounts for the selected client (for checkout distribution)
  const { data: clientePendingVentas } = useQuery({
    queryKey: ['checkout-pending-ventas', empresa?.id, form.cliente_id],
    enabled: !!empresa?.id && !!form.cliente_id && showCheckout,
    queryFn: async () => {
      const { data } = await supabase
        .from('ventas')
        .select('id, folio, fecha, total, saldo_pendiente, dias_credito')
        .eq('empresa_id', empresa!.id)
        .eq('cliente_id', form.cliente_id!)
        .gt('saldo_pendiente', 0)
        .neq('id', form.id ?? '')
        .in('status', ['confirmado', 'entregado', 'facturado'])
        .order('fecha');
      return data ?? [];
    },
  });

  // Devoluciones de esta venta (para ticket/impresión)
  const { data: devolucionesVenta } = useQuery({
    // Bajo el prefijo 'venta-devoluciones' para que se refresque al registrar una devolución.
    queryKey: ['venta-devoluciones', form.id, 'ticket'],
    enabled: !!form.id && !isNew,
    queryFn: async () => {
      const { data: heads } = await supabase.from('devoluciones').select('id').eq('venta_id', form.id!);
      const ids = (heads ?? []).map((h: any) => h.id);
      if (ids.length === 0) return [] as any[];
      const { data } = await supabase
        .from('devolucion_lineas')
        .select('cantidad, motivo, accion, monto_credito, producto:productos!devolucion_lineas_producto_id_fkey(nombre)')
        .in('devolucion_id', ids);
      return data ?? [];
    },
  });

  const { data: gastosCount } = useQuery({
    queryKey: ['venta-gastos-count', form.id],
    enabled: !!form.id && !isNew,
    queryFn: async () => {
      const { count } = await supabase.from('gastos').select('id', { count: 'exact', head: true }).is('cancelado_at', null).eq('venta_id', form.id!);
      return count ?? 0;
    },
  });


  const { data: cfdisCount } = useQuery({
    queryKey: ['cfdis-count-venta', form.id],
    enabled: !!form.id && !isNew,
    queryFn: async () => {
      const { count } = await supabase
        .from('cfdis')
        .select('id', { count: 'exact', head: true })
        .eq('venta_id', form.id!)
        .in('status', ['borrador', 'timbrado', 'cancelado']);
      return count ?? 0;
    },
  });

  const checkoutCuentasPendientes = useMemo(() =>
    (clientePendingVentas ?? []).map((v: any) => ({
      id: v.id,
      folio: v.folio,
      fecha: v.fecha,
      total: v.total ?? 0,
      saldo_pendiente: v.saldo_pendiente ?? 0,
      dias_credito: v.dias_credito ?? 0,
    })),
    [clientePendingVentas]
  );


  const handleCheckoutConfirm = useCallback(async (
    pagos: { metodo: string; monto: number; referencia: string }[],
    condicion: 'contado' | 'credito',
    cuentasAplicadas?: { id: string; monto: number }[],
  ) => {
    setCheckoutSaving(true);
    try {
      if (condicion === 'credito') {
        await saveVenta.mutateAsync({ id: form.id, condicion_pago: 'credito' } as any);
      } else {
        await saveVenta.mutateAsync({ id: form.id, condicion_pago: 'contado' } as any);

        // Distribute payments: first to current sale, then to pending accounts
        let saleRemaining = totals.total;
        const accountApplied = new Map<string, number>();
        const cuentas = cuentasAplicadas ?? [];

        // Un cobro por forma de pago, aplicado a la venta actual y a las cuentas pendientes en UNA
        // sola operación de la BD (aplicar_cobro): o se aplica todo o nada. Antes se partía en un
        // cobro por cuenta y un error en una dejaba el pago aplicado a medias sin avisar.
        for (const pago of pagos) {
          let remaining = pago.monto;
          const aplicaciones: { venta_id: string; monto_aplicado: number }[] = [];

          if (saleRemaining > 0 && remaining > 0) {
            const apply = Math.round(Math.min(remaining, saleRemaining) * 100) / 100;
            aplicaciones.push({ venta_id: form.id!, monto_aplicado: apply });
            saleRemaining -= apply;
            remaining -= apply;
          }
          for (const cuenta of cuentas) {
            if (remaining <= 0.01) break;
            const alreadyApplied = accountApplied.get(cuenta.id) ?? 0;
            const cuentaRemaining = cuenta.monto - alreadyApplied;
            if (cuentaRemaining <= 0.01) continue;
            const apply = Math.round(Math.min(remaining, cuentaRemaining) * 100) / 100;
            aplicaciones.push({ venta_id: cuenta.id, monto_aplicado: apply });
            accountApplied.set(cuenta.id, alreadyApplied + apply);
            remaining -= apply;
          }
          if (aplicaciones.length === 0) continue;

          const montoCobro = Math.round(aplicaciones.reduce((t, x) => t + x.monto_aplicado, 0) * 100) / 100;
          const { data: cobroId, error: cobroErr } = await (supabase as any).rpc('aplicar_cobro', {
            p_empresa_id: empresa!.id,
            p_cliente_id: form.cliente_id!,
            p_monto: montoCobro,
            p_metodo: pago.metodo,
            p_referencia: pago.referencia || null,
            p_fecha: todayInTimezone(empresa?.zona_horaria),
            p_aplicaciones: aplicaciones,
            p_user_id: user!.id,
          });
          if (cobroErr) throw cobroErr;
          if (cobroId) import('@/lib/enviarReciboCobro').then(m => m.enviarReciboCobro(cobroId, empresa!.id));
        }
      }
      setShowCheckout(false);
      toast.success('Venta cobrada exitosamente');
      if (queryClient) {
        queryClient.invalidateQueries({ queryKey: ['venta', form.id] });
        queryClient.invalidateQueries({ queryKey: ['venta-pagos', form.id] });
        queryClient.invalidateQueries({ queryKey: ['checkout-pending-ventas'] });
      }
    } catch (e: any) {
      toast.error(e.message || 'Error al registrar cobro');
    } finally {
      setCheckoutSaving(false);
    }
  }, [form.id, form.cliente_id, totals.total, empresa, user, saveVenta, queryClient]);

  if (!isNew && isLoading) return (
    <div className="p-4 min-h-full space-y-3">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" /> Cargando la venta y sus productos…
      </div>
      <TableSkeleton rows={6} cols={4} />
    </div>
  );

  if (!isNew && ventaLoadError) {
    const detail = ventaLoadError instanceof Error ? ventaLoadError.message : 'No fue posible consultar la venta.';
    return (
      <div className="min-h-full p-4 sm:p-6">
        <div className="mx-auto mt-8 max-w-xl rounded-lg border border-destructive/40 bg-destructive/5 p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1 space-y-3">
              <div>
                <h2 className="font-semibold text-foreground">No se pudo cargar esta venta</h2>
                <p className="mt-1 text-sm text-muted-foreground">Tus datos no se modificaron. Revisa la conexión y vuelve a intentarlo.</p>
                <p className="mt-2 break-words text-xs text-destructive">{detail}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => void retryInitialLoad()} className="btn-odoo-primary text-xs">
                  <RefreshCw className="h-3.5 w-3.5" /> Reintentar
                </button>
                <button type="button" onClick={() => navigate('/ventas')} className="btn-odoo-secondary text-xs">Volver a Ventas</button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const clienteOptions = (clientesList ?? []).map(c => ({ value: c.id, label: `${c.codigo ? c.codigo + ' · ' : ''}${c.nombre}`, searchText: clienteTextoBusqueda(c) }));
  const savedClienteId = form.cliente_id as string | null | undefined;
  if (savedClienteId && !clienteOptions.some(option => option.value === savedClienteId)) {
    const savedLabel = (form as any).clientes?.nombre || 'Cliente de la venta';
    clienteOptions.unshift({ value: savedClienteId, label: savedLabel, searchText: savedLabel });
  }
  const tarifaOptions = (tarifasList ?? []).map(t => ({ value: t.id, label: t.nombre }));
  const almacenOptions = (() => {
    const opts = (almacenesList ?? []).map(a => ({ value: a.id, label: a.nombre }));
    // El almacén guardado en la venta puede no estar en el catálogo cargado
    // (super admin viendo otra empresa, almacén inactivo, etc.). Lo agregamos
    // para que el selector no se muestre vacío ni se pierda el valor.
    const saved = form.almacen_id as string | null | undefined;
    if (saved && !opts.some(o => o.value === saved)) {
      opts.unshift({ value: saved, label: (form as any).almacenes?.nombre || 'Almacén de la venta' });
    }
    return opts;
  })();
  const clienteSel = clientesList?.find(c => c.id === form.cliente_id) ?? (form as any).clientes;
  const clienteNombre = clienteSel?.nombre;
  const clienteNotasFiscales = (clienteSel as any)?.notas_fiscales as string | undefined;
  const registradoPorId = (form as any).creado_por ?? (isNew ? profile?.id : null);
  // Quien registró puede estar dado de baja: su nombre sale de la lista completa.
  const registradoPorNombre = (perfilesNombres ?? vendedoresList ?? []).find((v: any) => v.id === registradoPorId)?.nombre
    ?? (registradoPorId === profile?.id ? profile?.nombre : undefined);
  const steps = form.entrega_inmediata ? VENTA_STEPS_INMEDIATA : VENTA_STEPS_FULL;

  const handleGenerarPdf = async () => {
    // Empresas con plantilla personalizada por ID (ej. DIFASUR con lotes)
    const licencia = String((empresa as any)?.licencia ?? '');
    if (licencia === '53021303' && (form as any).id) {
      const { generateVentaPdfById } = await import('@/lib/ventaPdfFromId');
      const { blob } = await generateVentaPdfById((form as any).id, (empresa as any)?.id);
      setPdfBlob(blob);
      setShowPdfModal(true);
      return;
    }
    const clienteData = clientesList?.find(c => c.id === form.cliente_id);
    const almacenName = almacenesList?.find((a: any) => a.id === form.almacen_id)?.nombre;
    const promos = (promoResults ?? []).filter((r: any) => r.descuento > 0).map((r: any) => ({ descripcion: r.descripcion, descuento: r.descuento }));
    const vendedorNombre = (form as any).vendedores?.nombre;
    // Use LIVE computed totals so the printed document reflects the latest edits
    // (form.subtotal/total may still hold stale DB values until handleSave runs).
    const formWithLiveTotals = {
      ...form,
      subtotal: totals.subtotal,
      iva_total: totals.iva_total,
      ieps_total: totals.ieps_total,
      descuento_total: (totals as any).descuento_total ?? form.descuento_total ?? 0,
      total: totals.total,
      saldo_pendiente: saldoPendiente,
    };
    const blob = await generarVentaPdf({
      form: formWithLiveTotals, empresa, profile, userEmail: user?.email, clienteData, almacenName,
      lineas, productosList: productosList ?? [], entregasExistentes: entregasExistentes ?? [], pagosData: pagosData ?? [],
      promociones: promos, vendedorNombre,
      devoluciones: (devolucionesVenta ?? []).map((d: any) => ({
        nombre: d.producto?.nombre ?? 'Producto',
        cantidad: Number(d.cantidad) || 0,
        motivo: d.motivo,
        accion: d.accion,
        monto: Number(d.monto_credito ?? 0) || 0,
      })),
    });
    setPdfBlob(blob);
    setShowPdfModal(true);
  };

  const handlePrintTicket = async () => {
    // Saldo de la cuenta del cliente (otras ventas + esta) en computadora y celular por igual;
    // antes solo en computadora y el ticket del celular mostraba solo el saldo de este pedido.
    let saldoCuenta: { saldoAnterior: number; saldoNuevo: number } | undefined;
    try {
      saldoCuenta = await fetchVentaDesktopTicketSaldo(empresa?.id, form.cliente_id, form.id, saldoPendiente);
    } catch {
      toast.error('No se pudo consultar el saldo anterior. Intenta imprimir nuevamente.');
      return;
    }
    const clienteData = clientesList?.find(c => c.id === form.cliente_id);
    const vendedorNombreTicket = (form as any).vendedores?.nombre ?? profile?.nombre ?? '';
    const td = buildTicketDataFromVenta({
      empresa,
      venta: {
        folio: form.folio,
        fecha: fmtDate(form.fecha),
        subtotal: totals.subtotal,
        iva_total: totals.iva_total,
        ieps_total: totals.ieps_total,
        total: totals.total,
        saldo_pendiente: saldoPendiente,
        condicion_pago: form.condicion_pago,
        status: (form as any).status,
      },
      clienteNombre: clienteData?.nombre ?? 'Sin cliente',
      clienteRfc: (clienteData as any)?.rfc ?? null,
      clienteTelefono: (clienteData as any)?.telefono ?? null,
      clienteDireccion: [(clienteData as any)?.direccion, (clienteData as any)?.colonia].filter(Boolean).join(', ') || null,
      vendedorNombre: vendedorNombreTicket,
      vendedorTelefono: ((form as any).vendedores?.telefono) ?? profile?.telefono ?? null,
      lineas: lineas.filter(l => l.producto_id).map(l => ({
        nombre: productosList?.find(p => p.id === l.producto_id)?.nombre ?? l.descripcion ?? '—',
        codigo: (productosList?.find(p => p.id === l.producto_id) as { codigo?: string | null } | undefined)?.codigo ?? null,
        cantidad: Number(l.cantidad),
        precio_unitario: Number(l.precio_unitario),
        total: Number(l.total ?? 0),
        iva_monto: Number(l.iva_monto ?? 0),
        ieps_monto: Number(l.ieps_monto ?? 0),
        descuento_pct: Number((l as any).descuento_porcentaje ?? (l as any).descuento_pct ?? 0),
        producto_id: l.producto_id,
        precio_lista_unitario: (l as any).precio_lista_unitario,
        descuento_promocion_monto: Number((l as any).descuento_promocion_monto ?? 0),
        descuento_manual_monto: Number((l as any).descuento_manual_monto ?? 0),
        iva_pct: Number((l as any).iva_pct ?? 0),
        ieps_pct: Number((l as any).ieps_pct ?? 0),
      })),
      promociones: (promoResults ?? []).filter((r: any) => r.descuento > 0).map((r: any) => ({ descripcion: r.descripcion, descuento: r.descuento, producto_id: r.producto_id, tipo: r.tipo, cantidad_gratis: r.cantidad_gratis })),
      saldoNuevo: saldoPendiente > 0 ? saldoPendiente : undefined,
      ...saldoCuenta,
      pagos: (pagosData ?? []).map((p: any) => ({ metodo: (p.cobros as any)?.metodo_pago ?? 'efectivo', monto: Number(p.monto_aplicado ?? 0), fecha: fmtDate((p.cobros as any)?.fecha ?? ''), referencia: (p.cobros as any)?.referencia })),
      devoluciones: (devolucionesVenta ?? []).map((d: any) => ({
        nombre: d.producto?.nombre ?? 'Producto',
        cantidad: Number(d.cantidad) || 0,
        motivo: d.motivo,
        accion: d.accion,
        monto: Number(d.monto_credito ?? 0) || 0,
      })),
    });
    const ticketAncho = ticketAnchoEmpresa(empresa);
    printTicket(td, { ticketAncho });
  };

  const handlePrintPago = (p: Pago) => {
    printCobroTicket(empresa, {
      cobro: {
        id: p.cobro_id ?? p.id,
        fecha: p.cobros?.fecha ?? p.created_at,
        monto: Number(p.monto_aplicado ?? 0),
        metodo_pago: p.cobros?.metodo_pago ?? 'efectivo',
        referencia: p.cobros?.referencia ?? null,
      },
      clienteNombre: clientesList?.find(c => c.id === form.cliente_id)?.nombre ?? 'Sin cliente',
      aplicaciones: [{ folio: (form as any).folio ?? null, monto: Number(p.monto_aplicado ?? 0) }],
    });
  };

  const onClienteChange = (cId: string) => {
    set('cliente_id', cId);
    const c = clientesList?.find(cl => cl.id === cId);
    // D-028: al editar una venta confirmada se conservan sus precios (no se cambia lista/tarifa).
    if (h.editandoConfirmada) {
      set('condicion_pago', condicionPagoDesdeCliente(c));
      return;
    }
    const clienteTarifa = c?.tarifa_id || tarifasList?.find(t => t.tipo === 'general')?.id;
    if (clienteTarifa) set('tarifa_id', clienteTarifa);
    if (c && (c as any).lista_precio_id) set('lista_precio_id', (c as any).lista_precio_id);
    else set('lista_precio_id', null);
    if (c?.requiere_factura) set('requiere_factura', true);
    // Auto-fill fecha de entrega según los días de visita del cliente
    if (form.tipo === 'pedido' && !form.entrega_inmediata && !form.fecha_entrega) {
      const dias = (c as any)?.dia_visita as string[] | null | undefined;
      set('fecha_entrega', nextVisitDate(dias, new Date(), c as any));
    }
    // La condición de pago se toma siempre del cliente al seleccionarlo:
    // cliente con crédito → 'credito', sin crédito → 'contado', público general → 'por definir'.
    // Si el usuario tiene permiso, puede cambiarla después manualmente.
    set('condicion_pago', condicionPagoDesdeCliente(c));

  };

  const billingEnabled = isSuperAdminEmail(user?.email);
  return (
    // D-037: fondo gris y TODA la venta (encabezado, cliente, productos, pagos…) en una sola hoja blanca.
    <div className="min-h-full p-2 md:p-4">
    <div className="bg-card border border-border rounded-xl shadow-sm overflow-clip">
      <RepriceListaDialog pending={pendingReprice} onConfirm={confirmReprice} onDismiss={dismissReprice} />
      {h.excedenteDialog}
      {h.cancelarPagoDialog}
      <VentaFormHeader
        isNew={isNew} folio={form.folio} clienteNombre={clienteNombre} registradoPorNombre={registradoPorNombre} status={form.status}
        entregaInmediata={form.entrega_inmediata} tipo={form.tipo}
        requiereFactura={billingEnabled && (form as any).requiere_factura} readOnly={readOnly}
        canCreateEntrega={canCreateEntrega} canDeleteCancelada={canDeleteCancelada} hayEntregas={hayEntregas}
        entregasExistentes={(entregasExistentes ?? []).map(e => ({ id: e.id, folio: e.folio, status: e.status }))}
        lineasPendientesFactura={lineas.filter(l => l.producto_id && !l.facturado).length}
        isSaving={saveVenta.isPending} isCreatingEntrega={crearEntrega.isPending}
        onBack={() => navigate('/ventas')} onSave={handleSave} onDelete={() => setShowDeleteConfirm(true)} onStatusChange={handleStatusChange}
        onCreateEntrega={async () => {
          const loteByProducto = new Map((lineas ?? []).filter(l => l.producto_id && (l as any).lote_id).map(l => [l.producto_id!, (l as any).lote_id as string]));
          const linesToUse = remaining?.length ? remaining.map(r => ({ producto_id: r.producto_id, unidad_id: lineas.find(l => l.producto_id === r.producto_id)?.unidad_id, cantidad_pedida: r.cantidad_pendiente, lote_id: loteByProducto.get(r.producto_id) ?? null }))
            : (lineas ?? []).filter(l => l.producto_id && Number(l.cantidad) > 0).map(l => ({ producto_id: l.producto_id!, unidad_id: l.unidad_id, cantidad_pedida: Number(l.cantidad), lote_id: (l as any).lote_id ?? null }));
          if (!linesToUse.length) { toast.error('No hay líneas pendientes'); return; }
          try { const result = await crearEntrega.mutateAsync({ pedidoId: form.id, vendedorId: form.vendedor_id, clienteId: form.cliente_id, almacenId: form.almacen_id, lineas: linesToUse }); toast.success('Entrega creada'); navigate(`/logistica/entregas/${result.id}`); } catch (e: any) { toast.error(e.message); }
        }}
        onNavigateEntrega={(eid) => navigate(`/logistica/entregas/${eid}`)}
        onGenerarPdf={handleGenerarPdf}
        onPrintTicket={!isNew ? handlePrintTicket : undefined}
        onFacturar={() => setShowFacturaDrawer(true)}
        onDevolucion={!isNew ? () => setShowDevolucion(true) : undefined}
        movil={!isNew ? {
          cobrar: !h.editandoConfirmada && form.status !== 'borrador' && form.status !== 'cancelado' && saldoPendiente > 0.005 ? () => setShowPago(true) : undefined,
          editar: h.puedeEditarConfirmada ? h.iniciarEdicionConfirmada : undefined,
          cancelarEdicion: h.editandoConfirmada ? h.cancelarEdicionConfirmada : undefined,
          convertir: puedeConvertir ? abrirConvertir : undefined,
        } : undefined}
        accionesFinales={!isNew ? (
          <>
            {!h.editandoConfirmada && form.status !== 'borrador' && form.status !== 'cancelado' && saldoPendiente > 0.005 && (
              <button className="btn-odoo-primary text-xs" onClick={() => setShowPago(true)}>Cobrar</button>
            )}
            {puedeConvertir && (
              <button className="btn-odoo-primary text-xs" onClick={abrirConvertir}>Convertir a venta directa</button>
            )}
            {h.editandoConfirmada && (
              <button className="btn-odoo-secondary text-xs" onClick={h.cancelarEdicionConfirmada}>Cancelar edición</button>
            )}
            {h.puedeEditarConfirmada && (
              <button className="btn-odoo-editar text-xs" onClick={h.iniciarEdicionConfirmada}>Editar venta</button>
            )}
          </>
        ) : undefined}
      />
      {!isNew && (
        <div className="px-3 sm:px-5 pt-3 flex items-center gap-3 flex-wrap">
          <div className="flex-1 min-w-0 flex items-center gap-2 sm:gap-3 flex-wrap">
            <OdooStatusbar steps={steps} current={form.status as string} onStepClick={readOnly || h.editandoConfirmada ? undefined : (k => handleStatusChange(k as StatusVenta))} />
            {form.status !== 'borrador' && form.status !== 'cancelado' && (
              <span className={cn(
                "inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full text-[12px] font-semibold border",
                saldoPendiente > 0.005 ? "bg-destructive/10 text-destructive border-destructive/20"
                  : saldoPendiente < -0.005 ? "bg-success/10 text-success border-success/20"
                  : "bg-muted text-muted-foreground border-border"
              )}>
                {saldoPendiente > 0.005 ? <>Saldo {fmtMoneda(saldoPendiente)}</>
                  : saldoPendiente < -0.005 ? <>Saldo a favor {fmtMoneda(Math.abs(saldoPendiente))}</>
                  : 'Pagada'}
              </span>
            )}
          </div>
        </div>
      )}
      <div className="w-full max-w-none">
        {catalogLoadError && (
          <div className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-400/50 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
            <span className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
              La venta cargó, pero uno o más catálogos no respondieron. Los datos guardados permanecen intactos.
            </span>
            <button type="button" onClick={() => void retryInitialLoad()} className="btn-odoo-secondary text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Reintentar catálogos
            </button>
          </div>
        )}
        <div className="px-3 sm:px-5 py-3">
          {h.editandoConfirmada && <div className="mb-3 text-xs text-foreground bg-accent/40 border border-border px-3 py-2 rounded">Editando venta {form.status}: agrega, quita o cambia productos. Al guardar se mueve solo la diferencia de stock y se recalcula el saldo.</div>}
          {!isNew && String(form.tipo) !== 'saldo_inicial' && Number(form.total) > 0 && lineas.filter(l => l.producto_id).length === 0 && (
            <div className="mb-3 text-xs bg-destructive/10 border border-destructive/30 text-destructive px-3 py-2 rounded">
              Esta venta llegó sin sus productos: el equipo móvil registró el total pero las partidas todavía no se subieron. Pide al vendedor que abra la App Móvil con señal para completar el envío.
            </div>
          )}
          <VentaFormFields form={form} readOnly={readOnly} bloquearTipoAlmacen={h.editandoConfirmada}
            almacenBloqueadoMotivo={motivoAlmacenBloqueado({ editando: h.editandoConfirmada, tipo: form.tipo, entregasActivas: entregasActivas.length })}
            almacenOriginalId={h.editandoConfirmada ? h.almacenOriginalId : null} isNew={isNew} clienteOptions={clienteOptions} tarifaOptions={tarifaOptions} almacenOptions={almacenOptions} clienteNombre={clienteNombre} clienteNotasFiscales={clienteNotasFiscales} totalPagado={totalPagado} saldoPendiente={saldoPendiente} canEditCondicion={canEditCondicion} set={set} onClienteChange={onClienteChange} />
        </div>
        <div className="border-t border-border">
          <OdooTabs tabs={[
            { key: 'lineas', label: 'Líneas de venta', content: <VentaLineasTab lineas={lineas} pricingReady={pricingReady} productosList={productosList ?? []} readOnly={readOnly} totals={totals} cerradoSnapshot={(form as any).cerrado_at ? ((form as any).cerrado_snapshot ?? null) : null} promoResults={promoResults} onChangePresentation={h.changePresentation} getPrecioLista={h.precioListaProducto} onProductSelect={handleProductSelect} onUpdateLine={updateLine} onRemoveLine={removeLine} onAddLine={addLine} setCellRef={setCellRef} onCellKeyDown={handleCellKeyDown} navigateCell={navigateCell} setLineas={setLineas} sinImpuestos={sinImpuestos} setSinImpuestos={setSinImpuestos} readOnlyForm={readOnly} saldoPendiente={isNew ? undefined : saldoPendiente} totalPagado={isNew ? undefined : totalPagado} canChangePrice={canChangePrice} canApplyDiscount={canApplyDiscount} descuentoExtraValor={Number((form as any).descuento_extra) || 0} descuentoExtraTipo={(form as any).descuento_extra_tipo || 'porcentaje'} onDescuentoExtraChange={(value) => set('descuento_extra', value)} onToggleDescuentoExtraTipo={() => set('descuento_extra_tipo', (form as any).descuento_extra_tipo === 'monto' ? 'porcentaje' : 'monto')} onChangeLineListaPrecio={changeLineListaPrecio} onPickLote={(idx) => { const l: any = lineas[idx]; if (!l?.producto_id) return; const prod: any = (productosList ?? []).find((p: any) => p.id === l.producto_id); h.setLoteParaLinea({ idx, producto: { id: l.producto_id, nombre: prod?.nombre ?? l.descripcion ?? 'Producto' } }); }} /> },
            ...(!isNew ? [{ key: 'pagos', label: `Pagos (${(pagosData ?? []).length})`, content: <VentaPagosTab pagos={(pagosData ?? []) as any} totalPagado={totalPagado} saldoPendiente={saldoPendiente} isMobile={isMobile} onAddPago={handleAddPago} onCancelPago={handleCancelPago} onReactivarPago={handleReactivarPago} onDeletePago={handleDeletePago} onUpdatePago={handleUpdatePago} onRealizarPago={() => setShowPago(true)} onPrintPago={handlePrintPago} /> }] : []),
            ...(!isNew ? [{ key: 'entregas', label: `Entregas (${entregasActivas.length})`, content: <VentaEntregasTab tipo={form.tipo} lineas={lineas} productosList={(productosList ?? []).map((p: any) => ({ id: p.id, codigo: p.codigo, nombre: p.nombre }))} entregasExistentes={(entregasExistentes ?? []) as any} entregasActivas={entregasActivas as any} lineDeliverySummary={lineDeliverySummary} canCreateEntrega={canCreateEntrega} fullyDelivered={fullyDelivered} remaining={remaining} isCreatingEntrega={crearEntrega.isPending} isMobile={isMobile} onCreateEntrega={async (items) => { try { const entrega = await crearEntrega.mutateAsync({ pedidoId: form.id, vendedorId: form.vendedor_id ?? undefined, clienteId: form.cliente_id ?? undefined, almacenId: form.almacen_id ?? undefined, lineas: items }); toast.success(`Entrega ${entrega.folio} creada`); } catch (e: any) { toast.error(e.message); } }} /> }] : []),
            ...(billingEnabled && !isNew ? [{ key: 'facturacion', label: `Facturas (${cfdisCount ?? 0})`, content: <div className="p-4"><CfdiHistory ventaId={form.id!} lineas={lineas} productosList={productosList ?? []} />{lineas.every(l => !l.producto_id || l.facturado) && lineas.some(l => l.facturado) && <div className="text-sm font-medium flex items-center gap-2 text-muted-foreground mt-4"><span className="inline-block w-2 h-2 rounded-full bg-primary" />Todas las líneas facturadas</div>}</div> }] : []),
            ...(!isNew ? [{ key: 'devoluciones', label: `Devoluciones (${(devolucionesVenta ?? []).length})`, content: <VentaDevolucionesTab ventaId={form.id!} clienteId={form.cliente_id} folio={form.folio} readOnly={readOnly || h.editandoConfirmada} /> }] : []),
            ...(!isNew ? [{ key: 'gastos', label: `Gastos (${gastosCount ?? 0})`, content: <VentaGastosTab ventaId={form.id!} /> }] : []),
            { key: 'notas', label: 'Notas', content: <div className="p-4">{readOnly ? <p className="text-[13px] text-foreground whitespace-pre-wrap">{form.notas || 'Sin notas'}</p> : <textarea className="input-odoo w-full min-h-[100px]" value={form.notas ?? ''} onChange={e => set('notas', e.target.value)} placeholder="Notas internas de la venta..." />}</div> },
            ...(!isNew ? [{ key: 'historial', label: 'Historial', content: <VentaHistorialTab ventaId={form.id!} /> }] : []),
          ]} />
        </div>
      </div>
    </div>
      {(() => {
        const cli = clientesList?.find(c => c.id === form.cliente_id);
        const phoneWA = phoneWithLada(cli?.telefono, (cli as any)?.lada, (empresa as any)?.lada || '52');
        const nombreCli = cli?.nombre || 'estimado cliente';
        const esCotizacion = (form.tipo as string) === 'cotizacion';
        const esPedido = !esCotizacion;
        const totalTxt = fmtMoney(Number(totals?.total ?? 0));
        const saldoTxt = fmtMoney(Number(saldoPendiente ?? 0));
        const empresaNombre = (empresa as any)?.nombre ?? '';
        const docLabel = esCotizacion ? 'cotización' : 'pedido';
        const caption = [
          `Hola ${nombreCli}, 👋`,
          '',
          `Adjuntamos su ${docLabel} *${form.folio ?? ''}*.`,
          `• Total: *${totalTxt}*`,
          ...(esPedido && Number(saldoPendiente ?? 0) > 0 ? [`• Saldo pendiente: *${saldoTxt}*`] : []),
          '',
          'Cualquier duda o aclaración estamos a sus órdenes. ¡Gracias por su preferencia! 🙌',
          empresaNombre ? `\n_${empresaNombre}_` : '',
        ].filter(Boolean).join('\n');
        return (
          <DocumentPreviewModal
            open={showPdfModal}
            onClose={() => { setShowPdfModal(false); setPdfBlob(null); }}
            pdfBlob={pdfBlob}
            fileName={`${form.folio ?? 'pedido'}.pdf`}
            empresaId={empresa?.id ?? ''}
            defaultPhone={phoneWA}
            caption={caption}
            tipo="pedido"
            referencia_id={form.id}
          />
        );
      })()}
      {billingEnabled && showFacturaDrawer && form.id && form.cliente_id && <FacturaDrawer open={showFacturaDrawer} onClose={() => setShowFacturaDrawer(false)} ventaId={form.id} cliente={clientesList?.find(c => c.id === form.cliente_id) as any} lineas={lineas as any} productosList={productosList ?? []} />}
      <PinDialog />

      {/* Línea ya guardada → asignación de uno o varios lotes */}
      {manejaLotesEmpresa && h.loteParaLinea && empresa?.id && form.id && (lineas[h.loteParaLinea.idx] as any)?.id && (
        <VentaLineaLotesDialog
          open
          empresaId={empresa.id}
          ventaId={form.id}
          lineaId={(lineas[h.loteParaLinea.idx] as any).id}
          almacenId={(form.almacen_id as string) ?? null}
          producto={h.loteParaLinea.producto}
          cantidadTotal={Number((lineas[h.loteParaLinea.idx] as any)?.cantidad) || 0}
          userId={user?.id}
          readOnly={form.status !== 'borrador' && form.status !== 'confirmado'}
          onClose={() => h.setLoteParaLinea(null)}
          onChanged={({ loteId, label }) => {
            const idx = h.loteParaLinea!.idx;
            setLineas((prev: any[]) => {
              const next = [...prev];
              if (next[idx]) next[idx] = { ...next[idx], lote_id: loteId, lote_codigo: label };
              return next;
            });
            queryClient.invalidateQueries({ queryKey: ['venta_linea_lotes'] });
          }}

        />
      )}

      {/* Línea sin guardar → reparto en uno o varios lotes (FEFO) */}
      {manejaLotesEmpresa && h.loteParaLinea && empresa?.id && form.almacen_id && !(lineas[h.loteParaLinea.idx] as any)?.id && (
        <LotesLineaMovilModal
          empresaId={empresa.id}
          almacenId={form.almacen_id as string}
          producto={h.loteParaLinea.producto}
          cantidad={Number((lineas[h.loteParaLinea.idx] as any)?.cantidad) || 1}
          asignadas={((lineas[h.loteParaLinea.idx] as any)?.lotes ?? []) as LoteAsignacion[]}
          excluirVentaId={form.id ?? null}
          onClose={() => h.setLoteParaLinea(null)}
          onConfirm={(rep) => {
            const idx = h.loteParaLinea!.idx;
            setLineas((prev: any[]) => {
              const next = [...prev];
              if (next[idx]) next[idx] = { ...next[idx], lote_id: rep[0]?.lote_id ?? null, lote_codigo: rep.length ? lotesLabel(rep) : null, lotes: rep };
              return next;
            });
            h.setLoteParaLinea(null);
          }}
        />
      )}


      {/* Checkout modal for Venta Directa */}
      {(() => {
        const cliente = clientesList?.find(c => c.id === form.cliente_id);
        return (
          <VentaCheckoutModal
            open={showCheckout}
            total={totals.total}
            clienteNombre={cliente?.nombre ?? 'Sin cliente'}
            clienteId={form.cliente_id}
            clienteCredito={!!cliente?.credito}
            clienteDiasCredito={(cliente as any)?.dias_credito ?? 0}
            clienteLimiteCredito={(cliente as any)?.limite_credito ?? 0}
            cuentasPendientes={checkoutCuentasPendientes}
            saving={checkoutSaving}
            onConfirm={handleCheckoutConfirm}
            onClose={() => setShowCheckout(false)}
          />
        );
      })()}

      {/* Realizar pago sobre una venta existente — reutiliza el modal de checkout
          (calcula cambio si dan de más y toma solo el monto justo o menor). */}
      {(() => {
        const cliente = clientesList?.find(c => c.id === form.cliente_id);
        return (
          <VentaCheckoutModal
            open={showPago}
            total={Math.max(0, saldoPendiente)}
            clienteNombre={cliente?.nombre ?? 'Sin cliente'}
            clienteId={form.cliente_id}
            clienteCredito={!!cliente?.credito}
            clienteDiasCredito={(cliente as any)?.dias_credito ?? 0}
            clienteLimiteCredito={(cliente as any)?.limite_credito ?? 0}
            cuentasPendientes={[]}
            saving={checkoutSaving}
            onConfirm={async (pagos) => {
              setCheckoutSaving(true);
              try {
                let restante = saldoPendiente;
                for (const p of pagos) {
                  if (restante <= 0.01) break;
                  const aplicar = Math.min(p.monto, restante);
                  if (aplicar > 0) { await handleAddPago(aplicar, p.metodo, p.referencia); restante -= aplicar; }
                }
                setShowPago(false);
              } finally { setCheckoutSaving(false); }
            }}
            onClose={() => setShowPago(false)}
          />
        );
      })()}

      <AlertDialog open={showDeleteConfirm} onOpenChange={setShowDeleteConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar esta venta?</AlertDialogTitle>
            <AlertDialogDescription>Esta acción no se puede deshacer. La venta y todas sus líneas serán eliminadas permanentemente.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="border border-destructive/40 bg-destructive/5 text-destructive hover:bg-destructive/10" onClick={handleDelete}>Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {showConvertir && form.id && (
        <ConvertirPedidoDialog
          open={showConvertir}
          onClose={() => setShowConvertir(false)}
          venta={{ id: form.id, folio: form.folio, almacen_id: (form.almacen_id as string | null | undefined) ?? null, vendedor_id: (form.vendedor_id as string | null | undefined) ?? null }}
          almacenUsuarioId={profile?.almacen_id ?? null}
          onConvertido={onPedidoConvertido}
        />
      )}
      {showDevolucion && !isNew && (
        <DevolucionVentaModal
          venta={{ id: form.id!, folio: form.folio, cliente_id: form.cliente_id }}
          onClose={() => setShowDevolucion(false)}
          onDone={() => { setShowDevolucion(false); queryClient.invalidateQueries({ queryKey: ['venta-devoluciones', form.id] }); }}
        />
      )}
    </div>
  );
}
