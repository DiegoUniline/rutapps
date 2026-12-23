import { useState, useEffect, useRef, useMemo } from 'react';
import { useParams, useNavigate, Link, useSearchParams, useLocation } from 'react-router-dom';
import { usePermisos } from '@/hooks/usePermisos';
import { compressPhoto } from '@/lib/imageCompressor';
import { Save, Trash2, Star, Camera, Plus, Minus, Search, X, Crosshair, Loader2, Upload, FileText } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useIsMobile } from '@/hooks/use-mobile';
import { EncabezadoDetalleMovil } from '@/components/layout/EncabezadoDetalleMovil';
import { estadoPildora } from '@/components/layout/ListaTarjetaMovil';
import GpsMapPicker, { GpsMapPreview } from '@/components/GpsMapPicker';
import { OdooStatusbar } from '@/components/OdooStatusbar';
import { OdooTabs } from '@/components/OdooTabs';
import { OdooField, OdooSection } from '@/components/OdooFormField';
import { OdooDatePicker } from '@/components/OdooDatePicker';
import { useCliente, useSaveCliente, useDeleteCliente, useZonas, useVendedores, useCobradores, usePerfilesNombres, opcionesUsuarioConAsignado, usePedidoSugerido, useSavePedidoSugerido } from '@/hooks/useClientes';
import { useTarifasForSelect, useProductosForSelect, useAllListasPrecios } from '@/hooks/useData';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/contexts/AuthContext';
import { toast } from 'sonner';
import type { Cliente, StatusCliente, FrecuenciaVisita } from '@/types';
import { locationService } from '@/lib/locationService';
import { useCurrency } from '@/hooks/useCurrency';
import { resolveProductPricing, type TarifaLineaRule } from '@/lib/priceResolver';
import { todayLocal } from '@/lib/utils';
import { confirmDialog } from '@/lib/confirm';
import { fetchAllPages } from '@/lib/supabasePaginate';
import { puedeReemplazarFormulario } from '@/lib/formSync';
import { opcionesConAsignado } from '@/lib/registrosInactivos';
import { FRECUENCIA_OPCIONES, esFrecuenciaCalendario, exigeUnDiaDeVisita, validarProgramacionVisita, proximaVisitaCalendario } from '@/lib/frecuenciaVisita';

const defaultCliente: Partial<Cliente> = {
  codigo: '', nombre: '', contacto: '', telefono: '', lada: '', email: '', direccion: '',
  rfc: '', notas: '', colonia: '', frecuencia: 'semanal', dia_visita: [],
  credito: false, limite_credito: 0, dias_credito: 0, orden: 0, status: 'activo',
  requiere_factura: false, facturama_rfc: '', facturama_razon_social: '',
  facturama_regimen_fiscal: '', facturama_uso_cfdi: '', facturama_cp: '',
  facturama_direccion_fiscal: '', facturama_forma_pago: '',
  facturama_correo_facturacion: '', notas_fiscales: '',
  fecha_alta: todayLocal(),
};

const statusSteps = [
  { key: 'activo', label: 'Activo' },
  { key: 'inactivo', label: 'Inactivo' },
  { key: 'suspendido', label: 'Suspendido' },
];

const DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'];

/* ── Helpers ─────────────────────── */
const applyRedondeo = (precio: number, redondeo: string) => {
  if (!redondeo || redondeo === 'ninguno') return precio;
  if (redondeo === 'arriba') return Math.ceil(precio);
  if (redondeo === 'abajo') return Math.floor(precio);
  return Math.round(precio); // cercano
};

/* ── Precios tab component ─────────────────────── */
function ClientePreciosTab({ tarifaId, listaPrecioId }: { tarifaId?: string; listaPrecioId?: string }) {
  const [search, setSearch] = useState('');
  const { fmt: currFmt } = useCurrency();

  const { data: productos } = useQuery({
    queryKey: ['productos_precios_cliente', tarifaId, listaPrecioId],
    enabled: !!tarifaId,
    staleTime: 30_000,
    queryFn: async () => {
      const lineas = await fetchAllPages<any>((from, to) => supabase.from('tarifa_lineas')
        .select('*, tarifas(id, nombre), lista_precios(id, nombre, es_principal)')
        .eq('tarifa_id', tarifaId!)
        .order('created_at')
        .order('id')
        .range(from, to));

      const prods = await fetchAllPages<any>((from, to) => supabase.from('productos')
        .select('id, codigo, nombre, costo, precio_principal, clasificacion_id, lista_id, status, tiene_iva, tiene_ieps, iva_pct, ieps_pct, ieps_tipo')
        .eq('status', 'activo')
        .order('nombre')
        .range(from, to));

      if (!prods) return [];

      const filteredLineas = listaPrecioId
        ? lineas.filter((l: any) => l.lista_precio_id === listaPrecioId)
        : lineas;

      return prods.map(p => {
        const rule = filteredLineas.find((l: any) =>
          l.aplica_a === 'producto' && (l.producto_ids ?? []).includes(p.id)
        ) ?? filteredLineas.find((l: any) =>
          l.aplica_a === 'grupo' && p.lista_id && (l.grupos ?? []).includes(p.lista_id)
        ) ?? filteredLineas.find((l: any) =>
          l.aplica_a === 'categoria' && (l.clasificacion_ids ?? []).includes(p.clasificacion_id)
        ) ?? filteredLineas.find((l: any) =>
          l.aplica_a === 'todos'
        );

        if (!rule) return { ...p, precio_lista: p.precio_principal, precio_con_imp: p.precio_principal, regla: null, comision_pct: 0, base_precio: 'sin_impuestos', redondeo: 'ninguno' };

        let precio = 0;
        if (rule.tipo_calculo === 'precio_fijo') precio = Math.max(rule.precio ?? 0, rule.precio_minimo ?? 0);
        else if (rule.tipo_calculo === 'margen_costo') precio = Math.max(p.costo * (1 + (rule.margen_pct ?? 0) / 100), rule.precio_minimo ?? 0);
        else if (rule.tipo_calculo === 'descuento_precio') precio = Math.max(p.precio_principal * (1 - (rule.descuento_pct ?? 0) / 100), rule.precio_minimo ?? 0);

        // Apply rounding
        precio = applyRedondeo(precio, rule.redondeo ?? 'ninguno');

        // If base_precio is 'con_impuestos', add taxes to the price for display
        const basePrecio = rule.base_precio ?? 'sin_impuestos';
        let precioConImp = precio;
        if (basePrecio === 'con_impuestos') {
          // Price already includes taxes — precioConImp = precio
          // precio sin imp = precio / (1 + iva + ieps)
        } else {
          // Price is without taxes, calculate with taxes for display
          const iepsPct = p.tiene_ieps ? (p.ieps_pct ?? 0) : 0;
          const ivaPct = p.tiene_iva ? (p.iva_pct ?? 0) : 0;
          const baseIva = precio + (p.ieps_tipo === 'porcentaje' ? precio * iepsPct / 100 : 0);
          precioConImp = baseIva + baseIva * ivaPct / 100;
        }

        return {
          ...p,
          precio_lista: precio,
          precio_con_imp: precioConImp,
          regla: rule.tipo_calculo === 'precio_fijo' ? 'Fijo' : rule.tipo_calculo === 'margen_costo' ? `+${rule.margen_pct}%` : `-${rule.descuento_pct}%`,
          comision_pct: rule.comision_pct ?? 0,
          base_precio: basePrecio,
          redondeo: rule.redondeo ?? 'ninguno',
        };
      });
    },
  });

  if (!tarifaId) {
    return (
      <p className="text-[12px] text-muted-foreground text-center py-8 border border-dashed border-border rounded-md">
        Selecciona una lista de precios en la pestaña Comercial para ver los precios que aplican a este cliente.
      </p>
    );
  }

  const filtered = (productos ?? []).filter(p =>
    !search || p.nombre.toLowerCase().includes(search.toLowerCase()) || p.codigo.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div>
      <div className="flex items-center gap-3 mb-3">
        <div className="relative flex-1 max-w-sm">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            className="w-full bg-background rounded-md pl-8 pr-3 py-1.5 text-[12px] border border-input text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1.5 focus:ring-primary/40"
            placeholder="Buscar producto..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>
        <span className="text-[11px] text-muted-foreground">{filtered.length} productos</span>
      </div>
      <div className="overflow-x-auto border border-border rounded">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="border-b border-border bg-card">
              <th className="th-odoo text-left">Código</th>
              <th className="th-odoo text-left">Producto</th>
              <th className="th-odoo text-right">Costo</th>
              <th className="th-odoo text-right">Precio base</th>
              <th className="th-odoo text-right">Precio s/imp</th>
              <th className="th-odoo text-right">Precio c/imp</th>
              <th className="th-odoo text-left">Regla</th>
              <th className="th-odoo text-center">Base</th>
              <th className="th-odoo text-right">Ganancia</th>
              <th className="th-odoo text-right">Margen %</th>
              <th className="th-odoo text-right">Comisión %</th>
            </tr>
          </thead>
          <tbody>
            {filtered.slice(0, 200).map(p => {
              const ganancia = p.precio_lista - p.costo;
              const margen = p.costo > 0 ? (ganancia / p.costo) * 100 : 0;
              return (
                <tr key={p.id} className="border-b border-border/40 hover:bg-card/50">
                  <td className="py-1.5 px-3 font-mono text-muted-foreground">{p.codigo}</td>
                  <td className="py-1.5 px-3 text-foreground">{p.nombre}</td>
                  <td className="py-1.5 px-3 text-right font-mono text-muted-foreground">{currFmt(p.costo)}</td>
                  <td className="py-1.5 px-3 text-right font-mono text-muted-foreground">{currFmt(p.precio_principal)}</td>
                  <td className="py-1.5 px-3 text-right font-mono font-semibold text-primary">{currFmt(p.precio_lista)}</td>
                  <td className="py-1.5 px-3 text-right font-mono font-semibold text-foreground">{currFmt((p.precio_con_imp ?? p.precio_lista))}</td>
                  <td className="py-1.5 px-3 text-muted-foreground">{p.regla ?? '—'}</td>
                  <td className="py-1.5 px-3 text-center">
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${p.base_precio === 'con_impuestos' ? 'bg-accent text-accent-foreground' : 'bg-muted text-muted-foreground'}`}>
                      {p.base_precio === 'con_impuestos' ? 'Con imp.' : 'Sin imp.'}
                    </span>
                  </td>
                  <td className={`py-1.5 px-3 text-right font-mono font-semibold ${ganancia >= 0 ? 'text-green-600' : 'text-destructive'}`}>{currFmt(ganancia)}</td>
                  <td className={`py-1.5 px-3 text-right font-mono font-semibold ${margen >= 0 ? 'text-green-600' : 'text-destructive'}`}>{margen.toFixed(1)}%</td>
                  <td className="py-1.5 px-3 text-right font-mono text-primary">{p.comision_pct ? `${p.comision_pct}%` : '—'}</td>
                </tr>
              );
            })}
            {filtered.length === 0 && (
              <tr><td colSpan={11} className="text-center py-6 text-muted-foreground">Sin productos</td></tr>
            )}
          </tbody>
        </table>
      </div>
      {filtered.length > 200 && (
        <p className="text-[11px] text-muted-foreground mt-2">Mostrando 200 de {filtered.length}. Usa el buscador para filtrar.</p>
      )}
    </div>
  );
}

export default function ClienteFormPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const fromRuta = searchParams.get('from') === 'ruta';
  const fromState = (location.state as { from?: string } | null)?.from;
  const backPath = fromState || (fromRuta ? '/ruta/clientes' : '/clientes');
  const vendedorIdParam = searchParams.get('vendedorId');
  const navigate = useNavigate();
  const isMobile = useIsMobile();
  const { empresa } = useAuth();
  const { fmt: currFmt } = useCurrency();
  const qc = useQueryClient();
  const isNew = id === 'nuevo';
  const { data: existing } = useCliente(isNew ? undefined : id);
  const saveMutation = useSaveCliente();
  const deleteMutation = useDeleteCliente();

  const { hasPermiso } = usePermisos();
  const canEdit = hasPermiso('clientes', 'editar');
  const canCreate = hasPermiso('clientes', 'crear');
  const canDelete = hasPermiso('clientes', 'eliminar');
  const readOnly = isNew ? !canCreate : !canEdit;

  const { data: zonas } = useZonas();
  const { data: vendedores } = useVendedores();
  const { data: cobradores } = useCobradores();
  const { data: perfilesNombres } = usePerfilesNombres();
  const { data: tarifas } = useTarifasForSelect();
  const { data: productosSelect } = useProductosForSelect();
  const { data: pedidoSugerido } = usePedidoSugerido(isNew ? undefined : id);
  const savePedidoMutation = useSavePedidoSugerido();

  // SAT catalogs for fiscal section
  const { data: catRegimen } = useQuery({
    queryKey: ['cat_regimen_fiscal'], staleTime: 10 * 60 * 1000,
    queryFn: async () => { const { data } = await supabase.from('cat_regimen_fiscal').select('clave, descripcion').eq('activo', true).order('clave'); return data ?? []; },
  });
  const { data: catUsoCfdi } = useQuery({
    queryKey: ['cat_uso_cfdi'], staleTime: 10 * 60 * 1000,
    queryFn: async () => { const { data } = await supabase.from('cat_uso_cfdi').select('clave, descripcion').eq('activo', true).order('clave'); return data ?? []; },
  });
  const { data: catFormaPago } = useQuery({
    queryKey: ['cat_forma_pago'], staleTime: 10 * 60 * 1000,
    queryFn: async () => { const { data } = await supabase.from('cat_forma_pago').select('clave, descripcion').eq('activo', true).order('clave'); return data ?? []; },
  });

  const [form, setForm] = useState<Partial<Cliente>>(defaultCliente);
  const [originalForm, setOriginalForm] = useState<Partial<Cliente>>(defaultCliente);
  const [starred, setStarred] = useState(false);
  const [capturingGps, setCapturingGps] = useState(false);
  const [parsingCsf, setParsingCsf] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState<'foto' | 'fachada' | null>(null);
  const fotoInputRef = useRef<HTMLInputElement>(null);
  const fachadaInputRef = useRef<HTMLInputElement>(null);
  const { data: allListasPrecios } = useAllListasPrecios(empresa?.id);

  // Tarifa rules for resolving final price according to client's lista de precios
  const { data: tarifaRules } = useQuery({
    queryKey: ['tarifa_lineas_pedido', form.tarifa_id],
    enabled: !!form.tarifa_id,
    staleTime: 30_000,
    queryFn: async () => {
      return fetchAllPages<TarifaLineaRule>((from, to) => supabase.from('tarifa_lineas')
        .select('*')
        .eq('tarifa_id', form.tarifa_id!)
        .order('created_at')
        .order('id')
        .range(from, to));
    },
  });

  const getPrecioFinal = (productoId: string): number => {
    const p = productosSelect?.find(p => p.id === productoId);
    if (!p) return 0;
    const pricing = resolveProductPricing(tarifaRules ?? [], p as any, (form as any).lista_precio_id ?? null);
    return pricing.displayPrice;
  };

  // Pedido sugerido state
  const [pedidoItems, setPedidoItems] = useState<{ producto_id: string; nombre: string; codigo: string; cantidad: number }[]>([]);
  const [pedidoSearch, setPedidoSearch] = useState('');
  const [showPedidoSearch, setShowPedidoSearch] = useState(false);
  const [pedidoDirty, setPedidoDirty] = useState(false);
  const [showNewZona, setShowNewZona] = useState(false);
  const [newZonaNombre, setNewZonaNombre] = useState('');
  const [savingZona, setSavingZona] = useState(false);

  // Auto-assign default lista de precios for new clients
  useEffect(() => {
    const activas = (allListasPrecios ?? []).filter(l => l.activa);
    if (isNew && activas.length > 0 && !(form as any).lista_precio_id) {
      const principal = activas.find(l => l.es_principal) ?? activas[0];
      if (principal) {
        set('lista_precio_id' as any, principal.id);
        set('tarifa_id', principal.tarifa_id);
      }
    }
  }, [isNew, allListasPrecios]);

  // Auto-assign vendedor when coming from ruta
  useEffect(() => {
    if (isNew && vendedorIdParam && !form.vendedor_id) {
      set('vendedor_id', vendedorIdParam);
    }
  }, [isNew, vendedorIdParam]);

  // Default lada from empresa on new cliente
  useEffect(() => {
    if (isNew && empresa && !form.lada) {
      set('lada' as any, (empresa as any).lada || '52');
    }
  }, [isNew, empresa]);

  // Un refresco del registro (guardar algo relacionado aquí o en otra pantalla) se refleja,
  // pero nunca pisa cambios sin guardar del usuario.
  useEffect(() => {
    if (existing && puedeReemplazarFormulario(form, originalForm, existing)) { setForm(existing); setOriginalForm(existing); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al llegar una versión nueva del registro
  }, [existing]);

  useEffect(() => {
    if (pedidoSugerido) {
      const mapped = pedidoSugerido.map(ps => ({
        producto_id: ps.producto_id,
        nombre: ps.productos?.nombre ?? '',
        codigo: ps.productos?.codigo ?? '',
        cantidad: ps.cantidad,
      }));
      mapped.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
      setPedidoItems(mapped);
    }
  }, [pedidoSugerido]);

  const isDirty = isNew || JSON.stringify(form) !== JSON.stringify(originalForm);

  const set = (key: keyof Cliente, value: any) => setForm(prev => ({ ...prev, [key]: value }));
  // D-042: «Descartar» restaura el formulario y el pedido sugerido al último guardado.
  const handleDescartar = () => {
    if (isNew) { navigate(backPath); return; }
    setForm(originalForm);
    if (pedidoSugerido) {
      const mapped = pedidoSugerido.map(ps => ({
        producto_id: ps.producto_id,
        nombre: ps.productos?.nombre ?? '',
        codigo: ps.productos?.codigo ?? '',
        cantidad: ps.cantidad,
      }));
      mapped.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
      setPedidoItems(mapped);
    }
    setPedidoDirty(false);
  };
  const hayCambios = !isNew && (isDirty || pedidoDirty);

  const handlePhotoUpload = async (file: File, field: 'foto_url' | 'foto_fachada_url') => {
    if (!file.type.startsWith('image/')) { toast.error('Solo se permiten imágenes'); return; }
    const which = field === 'foto_url' ? 'foto' : 'fachada';
    setUploadingPhoto(which as any);
    try {
      const compressed = await compressPhoto(file);
      const ext = compressed.name.split('.').pop() || 'jpg';
      const path = `clientes/${id ?? 'nuevo'}/${which}_${Date.now()}.${ext}`;
      const { error: upErr } = await supabase.storage.from('empresa-assets').upload(path, compressed, { upsert: true });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from('empresa-assets').getPublicUrl(path);
      set(field as keyof Cliente, urlData.publicUrl);
      toast.success('Imagen subida');
    } catch (err: any) { toast.error(err.message || 'Error al subir imagen'); }
    finally { setUploadingPhoto(null); }
  };

  const handleSave = async () => {
    if (!form.nombre) { toast.error('Nombre es obligatorio'); return; }
    if (!(form as any).lista_precio_id) { toast.error('Lista de precios es obligatoria'); return; }
    if (!form.frecuencia) { toast.error('Frecuencia de visita es obligatoria'); return; }
    // D-074: un solo día (semanal, mensual, cada 2/3 semanas) y fecha de referencia válida.
    const errorVisita = validarProgramacionVisita({
      frecuencia: form.frecuencia, dias: form.dia_visita,
      fechaReferencia: form.fecha_referencia_visita ?? null, hoy: todayLocal(),
    });
    if (errorVisita) { toast.error(errorVisita); return; }
    const payload = esFrecuenciaCalendario(form.frecuencia) ? form : { ...form, fecha_referencia_visita: null };
    try {
      const result = await saveMutation.mutateAsync(isNew ? payload : { ...payload, id });
      // Save pedido sugerido
      const clienteId = isNew ? result?.id : id;
      if (clienteId && pedidoDirty) {
        await savePedidoMutation.mutateAsync({
          clienteId,
          items: pedidoItems.map(i => ({ producto_id: i.producto_id, cantidad: i.cantidad })),
        });
        setPedidoDirty(false);
      }
      toast.success('Cliente guardado');
      setOriginalForm({ ...form });
      if (isNew && result?.id) {
        navigate(fromState || (fromRuta ? '/ruta/clientes' : `/clientes/${result.id}`), { replace: true });
      }
    } catch (err: any) { toast.error(err.message); }
  };

  const handleDelete = async () => {
    if (!id || isNew) return;
    if (!await confirmDialog('¿Eliminar este cliente?')) return;
    try {
      await deleteMutation.mutateAsync(id);
      toast.success('Cliente eliminado');
      navigate(backPath);
    } catch (err: any) { toast.error(err.message); }
  };

  const handleCsfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type !== 'application/pdf') {
      toast.error('Solo se permiten archivos PDF');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('El archivo no debe superar 10MB');
      return;
    }
    setParsingCsf(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)));
      const { data, error } = await supabase.functions.invoke('parse-csf', {
        body: { pdf_base64: base64 },
      });
      if (error) throw error;
      if (!data?.success) throw new Error(data?.error || 'Error al procesar CSF');
      const d = data.data;
      setForm(prev => ({
        ...prev,
        requiere_factura: true,
        facturama_rfc: d.rfc || prev.facturama_rfc,
        facturama_razon_social: d.razon_social || prev.facturama_razon_social,
        facturama_regimen_fiscal: d.regimen_fiscal || prev.facturama_regimen_fiscal,
        facturama_cp: d.cp || prev.facturama_cp,
        facturama_direccion_fiscal: d.direccion || prev.facturama_direccion_fiscal,
        rfc: d.rfc || prev.rfc,
        direccion: d.direccion || prev.direccion,
        colonia: d.colonia || prev.colonia,
      }));
      toast.success('Datos fiscales extraídos de la CSF');
    } catch (err: any) {
      toast.error(err.message || 'Error al procesar la constancia');
    } finally {
      setParsingCsf(false);
      e.target.value = '';
    }
  };

  const captureGps = () => {
    const loc = locationService.getLastKnownLocation();
    if (loc) {
      setForm(prev => ({ ...prev, gps_lat: loc.lat, gps_lng: loc.lng }));
      toast.success('Ubicación GPS capturada');
    } else {
      toast.error('Aún no se tiene ubicación GPS. Espera unos segundos e intenta de nuevo.');
    }
  };

  const toggleDia = (dia: string) => {
    const current = form.dia_visita ?? [];
    // D-074: con frecuencias de un solo día, elegir un día reemplaza al anterior.
    const siguiente = exigeUnDiaDeVisita(form.frecuencia)
      ? (current.length === 1 && current[0] === dia ? [] : [dia])
      : (current.includes(dia) ? current.filter(d => d !== dia) : [...current, dia]);
    setForm(prev => ({
      ...prev,
      dia_visita: siguiente,
      // D-074: si cambia el día de un cliente cada 2/3 semanas, se pide una fecha de referencia nueva.
      ...(esFrecuenciaCalendario(prev.frecuencia) ? { fecha_referencia_visita: null } : {}),
    }));
  };

  const frecuenciaOpts = FRECUENCIA_OPCIONES;
  const proximaVisita = esFrecuenciaCalendario(form.frecuencia)
    ? proximaVisitaCalendario(form.frecuencia, form.fecha_referencia_visita, todayLocal())
    : null;

  // Pedido sugerido helpers
  const addPedidoProduct = (p: { id: string; codigo: string; nombre: string }) => {
    if (pedidoItems.find(i => i.producto_id === p.id)) return;
    setPedidoItems(prev => [...prev, { producto_id: p.id, nombre: p.nombre, codigo: p.codigo, cantidad: 1 }]);
    setPedidoDirty(true);
    setShowPedidoSearch(false);
    setPedidoSearch('');
  };

  const updatePedidoQty = (productoId: string, qty: number) => {
    const safe = isNaN(qty) || qty < 0 ? 0 : qty;
    setPedidoItems(prev => prev.map(i => i.producto_id === productoId ? { ...i, cantidad: safe } : i));
    setPedidoDirty(true);
  };

  const removePedidoItem = (productoId: string) => {
    setPedidoItems(prev => prev.filter(i => i.producto_id !== productoId));
    setPedidoDirty(true);
  };

  // Always render alphabetically (A-Z) by product name
  const pedidoItemsSorted = useMemo(
    () => [...pedidoItems].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' })),
    [pedidoItems],
  );

  const filteredPedidoProducts = productosSelect?.filter(p =>
    !pedidoSearch || p.nombre.toLowerCase().includes(pedidoSearch.toLowerCase()) || p.codigo.toLowerCase().includes(pedidoSearch.toLowerCase())
  ).filter(p => !pedidoItems.find(i => i.producto_id === p.id));

  return (
    <div className="p-2 md:p-4 min-h-full">
    {/* D-037: una sola hoja blanca */}
    <div className="bg-card border border-border rounded-xl shadow-sm overflow-clip p-3 sm:p-4">
      {isMobile && (
        <EncabezadoDetalleMovil
          className="-mx-3 px-3 pb-2.5 mb-3 border-b border-border"
          onBack={() => navigate(backPath)}
          titulo={isNew ? 'Nuevo cliente' : form.nombre || 'Cliente'}
          estado={!isNew ? { texto: estadoPildora(form.status ?? 'activo').pildora, tono: estadoPildora(form.status ?? 'activo').tono } : null}
          subtitulo={form.codigo || undefined}
          principales={!readOnly ? [{ key: 'guardar', label: 'Guardar', icon: Save, onClick: handleSave, disabled: !isDirty && !pedidoDirty, cargando: saveMutation.isPending }] : []}
          menu={[
            ...(hayCambios ? [{ key: 'descartar', label: 'Descartar', icon: X, onClick: handleDescartar }] : []),
            ...(!isNew && canDelete ? [{ key: 'eliminar', label: 'Eliminar', icon: Trash2, destructiva: true, separar: hayCambios, onClick: handleDelete }] : []),
          ]}
        />
      )}
      <div className="mb-0.5 max-md:hidden">
        <Link to={backPath} className="text-[12px] text-muted-foreground hover:text-foreground transition-colors">← Volver</Link>
      </div>

      {/* Title + Photos */}
      <div className="flex items-start gap-4 mb-2 max-md:hidden">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <button onClick={() => setStarred(!starred)} className="text-warning hover:scale-110 transition-transform shrink-0">
              <Star className={`h-5 w-5 ${starred ? 'fill-warning' : ''}`} />
            </button>
            <h1 className="text-lg sm:text-[22px] font-bold text-foreground leading-tight break-words min-w-0">
              {isNew ? 'Nuevo Cliente' : form.nombre || 'Cliente'}
            </h1>
          </div>
        </div>
        <div className="hidden sm:flex gap-2 shrink-0">
          <input ref={fotoInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f, 'foto_url'); e.target.value = ''; }} />
          <input ref={fachadaInputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) handlePhotoUpload(f, 'foto_fachada_url'); e.target.value = ''; }} />
          <button onClick={() => fotoInputRef.current?.click()} disabled={uploadingPhoto === 'foto'} className="relative group">
            {form.foto_url ? (
              <img src={form.foto_url} alt="" className="w-[80px] h-[80px] rounded object-cover border border-border" />
            ) : (
              <div className="w-[80px] h-[80px] rounded border-2 border-dashed border-border flex flex-col items-center justify-center hover:border-primary/50 hover:bg-accent/30 transition-colors cursor-pointer">
                {uploadingPhoto === 'foto' ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Camera className="h-5 w-5 text-muted-foreground/40 group-hover:text-primary" />}
                <span className="text-[9px] text-muted-foreground">Foto</span>
              </div>
            )}
            {form.foto_url && <div className="absolute inset-0 bg-black/40 rounded opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Camera className="h-4 w-4 text-white" /></div>}
          </button>
          <button onClick={() => fachadaInputRef.current?.click()} disabled={uploadingPhoto === 'fachada'} className="relative group">
            {form.foto_fachada_url ? (
              <img src={form.foto_fachada_url} alt="" className="w-[80px] h-[80px] rounded object-cover border border-border" />
            ) : (
              <div className="w-[80px] h-[80px] rounded border-2 border-dashed border-border flex flex-col items-center justify-center hover:border-primary/50 hover:bg-accent/30 transition-colors cursor-pointer">
                {uploadingPhoto === 'fachada' ? <Loader2 className="h-5 w-5 animate-spin text-primary" /> : <Camera className="h-5 w-5 text-muted-foreground/40 group-hover:text-primary" />}
                <span className="text-[9px] text-muted-foreground">Fachada</span>
              </div>
            )}
            {form.foto_fachada_url && <div className="absolute inset-0 bg-black/40 rounded opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center"><Camera className="h-4 w-4 text-white" /></div>}
          </button>
        </div>
      </div>

      {/* Action buttons + statusbar */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        {!readOnly && (
          <button onClick={handleSave} disabled={saveMutation.isPending || (!isDirty && !pedidoDirty)} className={cn((isDirty || pedidoDirty) ? "btn-odoo-primary" : "btn-odoo-secondary opacity-60 cursor-not-allowed", "max-md:hidden")}>
            <Save className="h-3.5 w-3.5" /> Guardar
          </button>
        )}
        {hayCambios && !readOnly && (
          <button onClick={handleDescartar} className="btn-cancelar btn-odoo-secondary max-md:hidden">
            <X className="h-3.5 w-3.5" /> Descartar
          </button>
        )}
        {!isNew && canDelete && (
          <button onClick={handleDelete} className="btn-odoo-danger max-md:hidden">
            <Trash2 className="h-3.5 w-3.5" /> Eliminar
          </button>
        )}
        <div className="flex-1" />
        <OdooStatusbar
          steps={statusSteps}
          current={form.status ?? 'activo'}
          onStepClick={val => set('status', val as StatusCliente)}
        />
      </div>

      {/* Tabs */}
      <div className="border-t border-border -mx-3 sm:-mx-4 px-3 sm:px-4 pb-1 pt-1">
      <OdooTabs tabs={[
        {
          key: 'general', label: 'Información General',
          content: (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-1">
              <div className="space-y-1">
                <OdooField label="Código" value={form.codigo} onChange={v => set('codigo', v)} placeholder="Se asigna automáticamente" readOnly={!isNew} />
                <OdooField label="Nombre" value={form.nombre} onChange={v => set('nombre', v)} placeholder="Nombre del cliente" alwaysEdit={isNew} required />
                <OdooField label="Persona de Contacto" value={form.contacto} onChange={v => set('contacto', v)} />
                <div className="odoo-field-row">
                  <span className="odoo-field-label">Teléfono</span>
                  <div className="flex gap-1.5 items-center flex-1">
                    <div className="relative w-[70px]">
                      <span className="absolute left-1.5 top-1/2 -translate-y-1/2 text-muted-foreground text-[13px] pointer-events-none">+</span>
                      <input
                        className="input-odoo w-full pl-4 pr-1 text-[13px]"
                        value={form.lada ?? ''}
                        onChange={e => set('lada' as any, e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder={(empresa as any)?.lada || '52'}
                        readOnly={readOnly}
                        title="Código de país (lada)"
                      />
                    </div>
                    <input
                      className="input-odoo flex-1 min-w-0 text-[13px]"
                      value={form.telefono ?? ''}
                      onChange={e => set('telefono', e.target.value.replace(/\D/g, ''))}
                      placeholder="10 dígitos"
                      readOnly={readOnly}
                    />
                  </div>
                </div>
                <OdooField label="Email" value={form.email} onChange={v => set('email', v)} />
                
              </div>
              <div className="space-y-1">
                <OdooField label="Dirección" value={form.direccion} onChange={v => set('direccion', v)} />
                <OdooField label="Colonia" value={form.colonia} onChange={v => set('colonia', v)} />
                <div className="odoo-field-row">
                  <span className="odoo-field-label">Ubicación GPS</span>
                  <div className="flex flex-col gap-2 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 w-full sm:w-auto min-w-0">
                        <label className="text-[11px] text-muted-foreground font-medium">Coords</label>
                        <input
                          type="text"
                          value={form.gps_lat && form.gps_lng ? `${form.gps_lat}, ${form.gps_lng}` : ''}
                          onChange={e => {
                            const raw = e.target.value;
                            const parts = raw.split(',').map(s => s.trim());
                            if (parts.length === 2) {
                              const lat = parseFloat(parts[0]);
                              const lng = parseFloat(parts[1]);
                              if (!isNaN(lat) && !isNaN(lng)) {
                                setForm(prev => ({ ...prev, gps_lat: lat, gps_lng: lng }));
                                return;
                              }
                            }
                            // Allow typing freely — clear if invalid
                            if (raw === '') {
                              setForm(prev => ({ ...prev, gps_lat: undefined, gps_lng: undefined }));
                            }
                          }}
                          placeholder="19.763610, -104.355636"
                          className="w-full min-w-0 sm:w-[240px] h-8 px-2 rounded-md border border-input bg-background text-[12px] focus:outline-none focus:ring-2 focus:ring-ring"
                        />
                      </div>
                      <button
                        onClick={captureGps}
                        disabled={capturingGps}
                        className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary text-primary-foreground text-[12px] font-medium hover:bg-primary/90 active:scale-95 transition-all disabled:opacity-60"
                      >
                        {capturingGps ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Crosshair className="h-3.5 w-3.5" />
                        )}
                        Mi ubicación
                      </button>
                      <GpsMapPicker
                        lat={form.gps_lat ? Number(form.gps_lat) : null}
                        lng={form.gps_lng ? Number(form.gps_lng) : null}
                        onChange={(lat, lng) => setForm(prev => ({ ...prev, gps_lat: lat, gps_lng: lng }))}
                      />
                      {form.gps_lat && form.gps_lng && (
                        <button
                          onClick={() => setForm(prev => ({ ...prev, gps_lat: undefined, gps_lng: undefined }))}
                          className="text-[11px] text-destructive hover:underline"
                        >
                          Quitar
                        </button>
                      )}
                    </div>
                    {form.gps_lat && form.gps_lng && (
                      <div className="h-[240px] w-full max-w-[520px] overflow-hidden rounded-lg border border-border">
                        <GpsMapPreview lat={Number(form.gps_lat)} lng={Number(form.gps_lng)} />
                      </div>
                    )}
                  </div>
                </div>
                <OdooField label="Zona" value={form.zona_id} onChange={v => {
                  if (v === '__new__') { setShowNewZona(true); return; }
                  set('zona_id', v || null);
                }} type="select"
                  options={[{ value: '', label: 'Sin zona' }, ...opcionesConAsignado(zonas?.map(z => ({ value: z.id, label: z.nombre })) ?? [], form.zona_id, 'Zona'), { value: '__new__', label: '＋ Crear nueva zona' }]} />
                <OdooField label="Orden" value={form.orden} onChange={v => set('orden', +v)} type="number" />
                <div className="odoo-field-row">
                  <span className="odoo-field-label">Fecha de alta</span>
                  <div className="flex-1">
                    <OdooDatePicker value={form.fecha_alta ?? ''} onChange={v => set('fecha_alta', v)} />
                  </div>
                </div>
              </div>
            </div>
          ),
        },
        {
          key: 'fiscal', label: 'Datos Fiscales',
          content: (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-1">
              <div className="space-y-1">
                <div className="flex items-center gap-3 mb-3">
                  <div className="odoo-field-row flex-1">
                    <span className="odoo-field-label">¿Requiere factura?</span>
                    <input type="checkbox" checked={!!form.requiere_factura} onChange={e => set('requiere_factura', e.target.checked)} className="rounded border-input" />
                  </div>
                  {form.requiere_factura && (
                    <label className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-dashed border-primary/40 text-[12px] font-medium cursor-pointer hover:bg-primary/5 active:scale-95 transition-all ${parsingCsf ? 'opacity-60 pointer-events-none' : ''}`}>
                      {parsingCsf ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-primary" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-primary" />
                      )}
                      <span className="text-primary">{parsingCsf ? 'Procesando CSF...' : 'Subir CSF (PDF)'}</span>
                      <input type="file" accept="application/pdf" className="hidden" onChange={handleCsfUpload} disabled={parsingCsf} />
                    </label>
                  )}
                </div>
                {form.requiere_factura && (
                  <>
                    <OdooField label="RFC Fiscal" value={form.facturama_rfc} onChange={v => set('facturama_rfc', v?.toUpperCase())} placeholder="RFC del receptor" />
                    <OdooField label="Razón Social" value={form.facturama_razon_social} onChange={v => set('facturama_razon_social', v)} placeholder="Razón social como aparece en constancia" />
                    <OdooField label="Régimen Fiscal" value={form.facturama_regimen_fiscal} onChange={v => set('facturama_regimen_fiscal', v)} type="select"
                      options={(catRegimen ?? []).map(r => ({ value: r.clave, label: `${r.clave} - ${r.descripcion}` }))} />
                    <OdooField label="Dirección fiscal" value={form.facturama_direccion_fiscal} onChange={v => set('facturama_direccion_fiscal', v)} placeholder="Calle, número, colonia, ciudad y estado" />
                  </>
                )}
              </div>
              <div className="space-y-1">
                {form.requiere_factura && (
                  <>
                    <OdooField label="Uso CFDI" value={form.facturama_uso_cfdi} onChange={v => set('facturama_uso_cfdi', v)} type="select"
                      options={(catUsoCfdi ?? []).map(u => ({ value: u.clave, label: `${u.clave} - ${u.descripcion}` }))} />
                    <OdooField label="Código Postal" value={form.facturama_cp} onChange={v => set('facturama_cp', v)} placeholder="C.P. fiscal del receptor" />
                    <OdooField label="Forma de pago" value={form.facturama_forma_pago} onChange={v => set('facturama_forma_pago', v)} type="select"
                      options={(catFormaPago ?? []).map(fp => ({ value: fp.clave, label: `${fp.clave} - ${fp.descripcion}` }))} />
                    <OdooField label="Correo Facturación" value={form.facturama_correo_facturacion} onChange={v => set('facturama_correo_facturacion', v)} placeholder="email@ejemplo.com" />
                    <div>
                      <label className="label-odoo">Notas fiscales</label>
                      <textarea
                        value={(form as any).notas_fiscales ?? ''}
                        onChange={e => set('notas_fiscales', e.target.value)}
                        placeholder="Indicaciones especiales de facturación (se mostrarán al vender)"
                        rows={3}
                        className="w-full input-odoo text-[13px] py-1.5 resize-y"
                      />
                    </div>


                  </>
                )}
              </div>
            </div>
          ),
        },
        {
          key: 'comercial', label: 'Comercial',
          content: (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-1">
              <div className="space-y-1">
                <OdooSection title="Precios">
                  <OdooField label="Lista de precios" value={(form as any).lista_precio_id} required onChange={v => {
                    set('lista_precio_id' as any, v || null);
                    // Auto-resolve tarifa_id from lista
                    const lista = allListasPrecios?.find(l => l.id === v);
                    set('tarifa_id', lista?.tarifa_id || null);
                  }} type="select"
                    options={opcionesConAsignado(allListasPrecios?.filter(l => l.activa).map(l => ({ value: l.id, label: `${l.nombre}${l.es_principal ? ' ★' : ''}` })) ?? [],
                      (form as any).lista_precio_id, allListasPrecios?.find(l => l.id === (form as any).lista_precio_id)?.nombre, '(inactiva)')}
                    placeholder="Seleccionar lista de precios..." />
                </OdooSection>
                <OdooSection title="Visitas">
                  <OdooField label="Frecuencia" value={form.frecuencia} onChange={v => set('frecuencia', v as FrecuenciaVisita)} type="select" required
                    options={frecuenciaOpts} />
                  <div className="odoo-field-row">
                    <span className="odoo-field-label">Días de visita *</span>
                    <div className="flex flex-wrap gap-1">
                      {DIAS.map(d => (
                        <button key={d} onClick={() => toggleDia(d)}
                          className={`px-2 py-0.5 text-[11px] rounded border transition-colors ${
                            (form.dia_visita ?? []).includes(d)
                              ? 'bg-primary text-primary-foreground border-primary'
                              : 'border-input text-muted-foreground hover:bg-accent'
                          }`}>
                          {d.substring(0, 3)}
                        </button>
                      ))}
                    </div>
                  </div>
                  {esFrecuenciaCalendario(form.frecuencia) && (
                    <div className="odoo-field-row">
                      <span className="odoo-field-label">Fecha de referencia para comenzar a contar *</span>
                      <div className="flex flex-col gap-0.5">
                        <input type="date" value={form.fecha_referencia_visita ?? ''} max={todayLocal()}
                          onChange={e => set('fecha_referencia_visita', e.target.value || null)}
                          className="h-7 rounded border border-input bg-background px-2 text-[12px]" />
                        <span className="text-[11px] text-muted-foreground">
                          Última visita realizada; debe caer en el día de visita.
                          {proximaVisita ? ` Próxima visita: ${proximaVisita}` : ''}
                        </span>
                      </div>
                    </div>
                  )}
                </OdooSection>
              </div>
              <div className="space-y-1">
                <OdooSection title="Asignación">
                  <OdooField label="Vendedor" value={form.vendedor_id} onChange={v => set('vendedor_id', v || null)} type="select"
                    options={opcionesUsuarioConAsignado(vendedores, perfilesNombres, form.vendedor_id)} />
                  <OdooField label="Cobrador" value={form.cobrador_id} onChange={v => set('cobrador_id', v || null)} type="select"
                    options={opcionesUsuarioConAsignado(cobradores, perfilesNombres, form.cobrador_id)} />
                </OdooSection>
                <OdooSection title="Crédito">
                  <div className="odoo-field-row">
                    <span className="odoo-field-label">¿Crédito?</span>
                    <input type="checkbox" checked={!!form.credito} onChange={e => set('credito', e.target.checked)} className="rounded border-input" />
                  </div>
                  {form.credito && (
                    <>
                      <OdooField label="Límite de Crédito" value={form.limite_credito} onChange={v => set('limite_credito', +v)} type="number"
                        format={(v: number) => currFmt(v ?? 0)} />
                      <OdooField label="Días de Crédito" value={form.dias_credito} onChange={v => set('dias_credito', +v)} type="number" />
                    </>
                  )}
                </OdooSection>
              </div>
            </div>
          ),
        },
        {
          key: 'pedido_sugerido', label: 'Pedido Sugerido',
          content: (
            <div className="max-w-3xl">
              <p className="text-[12px] text-muted-foreground mb-3">
                Define los productos y cantidades que normalmente se surten a este cliente. Se usará como base para calcular el pedido en ruta.
              </p>

              {/* Add product */}
              <div className="mb-3">
                {!showPedidoSearch ? (
                  <div className="flex items-center gap-2 flex-wrap">
                    <button onClick={() => setShowPedidoSearch(true)} className="btn-odoo-secondary text-[12px]">
                      <Plus className="h-3.5 w-3.5" /> Agregar producto
                    </button>
                    <button
                      onClick={() => {
                        if (!productosSelect?.length) return;
                        const existing = new Set(pedidoItems.map(i => i.producto_id));
                        const nuevos = productosSelect
                          .filter(p => !existing.has(p.id))
                          .map(p => ({ producto_id: p.id, nombre: p.nombre, codigo: p.codigo, cantidad: 1 }));
                        if (!nuevos.length) return;
                        setPedidoItems(prev => [...prev, ...nuevos]);
                        setPedidoDirty(true);
                      }}
                      disabled={!productosSelect?.length}
                      className="btn-odoo-secondary text-[12px] disabled:opacity-50"
                      title="Agrega todos los productos disponibles con cantidad 1; podrás ajustar las cantidades después"
                    >
                      <Plus className="h-3.5 w-3.5" /> Cargar todos los productos
                    </button>
                    {pedidoItems.length > 0 && (
                      <button
                        onClick={() => { setPedidoItems([]); setPedidoDirty(true); }}
                        className="btn-odoo-secondary text-[12px] text-destructive"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Vaciar
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="border border-border rounded-md p-2.5 bg-accent/20">
                    <div className="flex items-center gap-2 mb-2">
                      <div className="relative flex-1">
                        <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                        <input
                          className="w-full bg-background rounded-md pl-8 pr-3 py-1.5 text-[12px] text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-1.5 focus:ring-primary/40"
                          placeholder="Buscar producto..."
                          value={pedidoSearch}
                          onChange={e => setPedidoSearch(e.target.value)}
                          autoFocus
                        />
                      </div>
                      <button onClick={() => { setShowPedidoSearch(false); setPedidoSearch(''); }}>
                        <X className="h-4 w-4 text-muted-foreground" />
                      </button>
                    </div>
                    <div className="max-h-40 overflow-auto space-y-0.5">
                      {filteredPedidoProducts?.slice(0, 15).map(p => (
                        <button
                          key={p.id}
                          onClick={() => addPedidoProduct(p)}
                          className="w-full text-left px-2.5 py-1.5 rounded hover:bg-accent text-[12px] flex justify-between text-foreground"
                        >
                          <span className="truncate">{p.codigo} — {p.nombre}</span>
                          <span className="text-muted-foreground shrink-0 ml-2">{currFmt(getPrecioFinal(p.id))}</span>
                        </button>
                      ))}
                      {filteredPedidoProducts?.length === 0 && <p className="text-[11px] text-muted-foreground text-center py-2">Sin resultados</p>}
                    </div>
                  </div>
                )}
              </div>

              {/* Items table */}
              {pedidoItems.length > 0 ? (
                <table className="w-full text-[12px]">
                  <thead>
                    <tr className="border-b border-border text-muted-foreground">
                      <th className="text-left py-1.5 font-medium">Producto</th>
                      <th className="text-left py-1.5 font-medium w-20">Código</th>
                      <th className="text-right py-1.5 font-medium w-24">Precio</th>
                      <th className="text-center py-1.5 font-medium w-28">Cantidad</th>
                      <th className="text-right py-1.5 font-medium w-24">Subtotal</th>
                      <th className="w-8"></th>
                    </tr>
                  </thead>
                  <tbody>
                    {pedidoItemsSorted.map((item, idx) => {
                      const precio = getPrecioFinal(item.producto_id);
                      const subtotal = precio * (Number(item.cantidad) || 0);
                      return (
                        <tr key={item.producto_id} className="border-b border-border/40">
                          <td className="py-1.5 text-foreground">{item.nombre}</td>
                          <td className="py-1.5 text-muted-foreground font-mono">{item.codigo}</td>
                          <td className="py-1.5 text-right text-muted-foreground">{currFmt(precio)}</td>
                          <td className="py-1.5">
                            <div className="flex items-center justify-center gap-1">
                              <button onClick={() => updatePedidoQty(item.producto_id, item.cantidad - 1)} className="w-6 h-6 rounded bg-accent flex items-center justify-center hover:bg-accent/80" tabIndex={-1}>
                                <Minus className="h-3 w-3" />
                              </button>
                              <input
                                type="number"
                                data-pedido-qty-idx={idx}
                                className="w-12 text-center bg-transparent text-foreground font-medium focus:outline-none focus:ring-1 focus:ring-primary/40 rounded [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                value={item.cantidad}
                                onFocus={e => e.currentTarget.select()}
                                onChange={e => updatePedidoQty(item.producto_id, parseInt(e.target.value) || 0)}
                                onKeyDown={e => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const next = document.querySelector<HTMLInputElement>(`input[data-pedido-qty-idx="${idx + 1}"]`);
                                    if (next) { next.focus(); next.select(); }
                                    else (e.currentTarget as HTMLInputElement).blur();
                                  }
                                }}
                              />
                              <button onClick={() => updatePedidoQty(item.producto_id, item.cantidad + 1)} className="w-6 h-6 rounded bg-accent flex items-center justify-center hover:bg-accent/80" tabIndex={-1}>
                                <Plus className="h-3 w-3" />
                              </button>
                            </div>
                          </td>
                          <td className="py-1.5 text-right font-medium text-foreground">{currFmt(subtotal)}</td>
                          <td className="py-1.5">
                            <button onClick={() => removePedidoItem(item.producto_id)} className="text-destructive hover:text-destructive/80" tabIndex={-1}>
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-border">
                      <td colSpan={3} className="py-2 text-right text-[11px] uppercase tracking-wide text-muted-foreground font-semibold">Estimado del pedido</td>
                      <td className="py-2 text-center text-[11px] text-muted-foreground">
                        {pedidoItems.reduce((s, i) => s + (Number(i.cantidad) || 0), 0)} u.
                      </td>
                      <td className="py-2 text-right text-[14px] font-bold text-primary">
                        {currFmt(pedidoItems.reduce((s, i) => {
                          return s + (getPrecioFinal(i.producto_id) * (Number(i.cantidad) || 0));
                        }, 0))}
                      </td>
                      <td></td>
                    </tr>
                  </tfoot>
                </table>
              ) : (
                <p className="text-[12px] text-muted-foreground text-center py-6 border border-dashed border-border rounded-md">
                  No hay productos configurados. Agrega productos para definir el pedido sugerido.
                </p>
              )}
            </div>
          ),
        },
        {
          key: 'precios', label: 'Precios',
          content: <ClientePreciosTab tarifaId={form.tarifa_id} listaPrecioId={(form as any).lista_precio_id} />,
        },
        {
          key: 'notas', label: 'Notas',
          content: (
            <div className="max-w-2xl">
              <textarea
                className="input-odoo w-full min-h-[120px] text-[13px]"
                value={form.notas ?? ''}
                onChange={e => set('notas', e.target.value)}
                placeholder="Notas internas..."
              />
            </div>
          ),
        },
      ]} />
      </div>

      {/* Modal crear zona */}
      {showNewZona && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40" onClick={() => { setShowNewZona(false); setNewZonaNombre(''); }}>
          <div className="bg-card border border-border rounded-xl shadow-xl w-full max-w-sm mx-4 p-5 space-y-4" onClick={e => e.stopPropagation()}>
            <h3 className="text-base font-semibold text-foreground">Crear nueva zona</h3>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block">Nombre de la zona</label>
              <input
                autoFocus
                type="text"
                className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
                placeholder="Ej: Zona Norte"
                value={newZonaNombre}
                onChange={e => setNewZonaNombre(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') document.getElementById('btn-save-zona')?.click(); }}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-cancelar px-4 py-2 text-sm rounded-lg border border-border text-muted-foreground hover:bg-accent transition-colors"
                onClick={() => { setShowNewZona(false); setNewZonaNombre(''); }}>
                Cancelar
              </button>
              <button id="btn-save-zona" type="button" disabled={!newZonaNombre.trim() || savingZona}
                className="px-4 py-2 text-sm rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
                onClick={async () => {
                  if (!newZonaNombre.trim()) return;
                  setSavingZona(true);
                  try {
                    const { data, error } = await supabase.from('zonas').insert({ nombre: newZonaNombre.trim(), empresa_id: empresa!.id }).select('id').single();
                    if (error) throw error;
                    qc.invalidateQueries({ queryKey: ['zonas'] });
                    set('zona_id', data.id);
                    toast.success('Zona creada');
                    setShowNewZona(false);
                    setNewZonaNombre('');
                  } catch (err: any) { toast.error(err.message); }
                  finally { setSavingZona(false); }
                }}>
                {savingZona ? 'Guardando...' : 'Crear'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
    </div>
  );
}