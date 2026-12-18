import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/contexts/AuthContext';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  AlarmClock, CheckCircle2, ChevronDown, ClipboardList, Loader2, Mail, MessageCircle, Phone, Plus,
  RefreshCw, Search, Settings2, XCircle, Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { SortableTh, useSortableTable } from '@/hooks/useSortableTable';
import {
  FILTROS_RAPIDOS, GRUPOS, RESULTADOS_CIERRE, RESULTADOS_CONTACTO, agruparPorEmpresa, cumpleFiltroRapido, diasDesde, enlaceWhatsApp,
  etiquetaLicencia, etiquetaVencimiento, fechaReprogramar, filtrarTareas, grupoTarea, motivoTarea, rellenarPlantilla,
  telefonoInternacional, valorOrdenTarea,
  type CanalContacto, type FilaEmpresa, type FiltroRapido, type GrupoTarea, type PanelTareas, type ReglaCrm, type TareaCrm,
} from '@/lib/crmTareas';

/**
 * D-073 · «Mi día» (mockup aprobado 2026-12-04): grupos arriba (demos nuevas, sin usar, por cobrar,
 * pagaron, pago rechazado, en riesgo, hechas), filtros dentro del grupo, «Por qué» en palabras y
 * «Hecho» con resultado que quita la fila. Toda escritura pasa por RPC que validan super admin.
 */

type RpcLibre = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
const rpc: RpcLibre = (fn, args) => (supabase.rpc as unknown as RpcLibre)(fn, args);

type Accion = { tipo: 'hecha' | 'contacto' | 'reprogramar' | 'cancelar'; tarea: TareaCrm; extras?: TareaCrm[]; canal?: CanalContacto };
type Vista = GrupoTarea | 'hechas' | 'reglas';

const NO_CONTESTO = 'No contestó → volver a llamar mañana';

const ESTADO_LABEL: Record<string, string> = {
  hecha: 'Hecha', cancelada: 'Cancelada', resuelta_auto: 'Se resolvió sola', pendiente: 'Pendiente',
};

const fecha = (v: string | null, conHora = false) => {
  if (!v) return '—';
  const d = new Date(v);
  return d.toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })
    + (conHora ? ` ${d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}` : '');
};

function Cero({ n }: { n: number }) {
  return <span className={cn('font-semibold', n === 0 ? 'text-red-600' : 'text-emerald-700')}>{n}</span>;
}

function GrupoCard({ label, ayuda, n, tono, activo, onClick }: {
  label: string; ayuda: string; n: number; tono: 'red' | 'amber' | 'green' | 'slate'; activo: boolean; onClick: () => void;
}) {
  return (
    <button onClick={onClick} className={cn('flex-1 min-w-[150px] rounded-xl border bg-card p-3 text-left transition-colors',
      activo ? 'border-2 border-primary bg-primary/5' : 'hover:bg-muted/50')}>
      <p className="text-[10px] font-bold uppercase text-muted-foreground">{label}</p>
      <p className={cn('text-2xl font-black leading-tight', n > 0 && tono === 'red' && 'text-red-600',
        n > 0 && tono === 'amber' && 'text-amber-600', n > 0 && tono === 'green' && 'text-emerald-600')}>{n}</p>
      <p className="text-[11px] text-muted-foreground">{ayuda}</p>
    </button>
  );
}

function TareaFila({
  fila, regla, responsables, onAccion, onAsignar, onContactoDirecto,
}: {
  fila: FilaEmpresa;
  regla: ReglaCrm | undefined;
  responsables: PanelTareas['responsables'];
  onAccion: (a: Accion) => void;
  onAsignar: (ts: TareaCrm[], id: string | null) => void;
  onContactoDirecto: (t: TareaCrm, canal: CanalContacto) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const tarea = fila.principal;
  const extras = fila.todas.filter(t => t.id !== tarea.id);
  const pendiente = tarea.estado === 'pendiente';
  const venc = etiquetaVencimiento(tarea.vence_at);
  const datos = { empresa: tarea.empresa_nombre, asesor: tarea.responsable_nombre };
  const mensajeWa = rellenarPlantilla(regla?.mensaje_whatsapp ?? null, datos);
  const wa = enlaceWhatsApp(tarea.telefono, tarea.lada, mensajeWa);
  const tel = telefonoInternacional(tarea.telefono, tarea.lada);
  const guion = rellenarPlantilla(regla?.guion ?? null, datos);
  const alta = diasDesde(tarea.empresa_alta) ?? 0;
  const acceso = diasDesde(tarea.ultimo_acceso);
  const lic = etiquetaLicencia(tarea);

  return (
    <>
      <tr className="border-t border-border hover:bg-primary/[0.03]">
        <td className={cn('px-3 py-2.5', pendiente && venc.vencida && 'shadow-[inset_4px_0_0_#dc2626]')}>
          <button className="text-left font-bold hover:text-primary hover:underline" onClick={() => setAbierta(v => !v)}>
            {tarea.empresa_nombre}
            <ChevronDown className={cn('inline ml-1 h-3 w-3 text-muted-foreground transition-transform', abierta && 'rotate-180')} />
          </button>
          <p className="text-[11px] text-muted-foreground">{tarea.telefono || 'Sin teléfono'}</p>
        </td>
        <td className="px-3 py-2.5 w-[300px] min-w-[260px] !whitespace-normal break-words text-[12px] leading-snug">
          {fila.todas.length === 1 ? motivoTarea(tarea) : (
            <ul className="list-disc space-y-0.5 pl-4">{fila.todas.map(t => <li key={t.id}>{motivoTarea(t)}</li>)}</ul>
          )}
          {pendiente && venc.vencida && <p className="mt-0.5 text-[10px] font-bold text-red-600">{venc.texto}</p>}
        </td>
        <td className="px-3 py-2.5 whitespace-nowrap">{fecha(tarea.empresa_alta)}<p className="text-[11px] text-muted-foreground">{alta === 0 ? 'hoy' : `hace ${alta} d`}</p></td>
        <td className="px-3 py-2.5 whitespace-nowrap">
          <Badge variant="outline" className={cn('text-[11px] font-medium',
            lic.tono === 'demo' && 'border-blue-300 text-blue-700', lic.tono === 'alerta' && 'border-red-300 text-red-600',
            lic.tono === 'ok' && 'border-emerald-300 text-emerald-700')}>{lic.texto}</Badge>
        </td>
        <td className="px-3 py-2.5 text-center"><Cero n={tarea.productos} /></td>
        <td className="px-3 py-2.5 text-center"><Cero n={tarea.clientes} /></td>
        <td className="px-3 py-2.5 text-center"><Cero n={tarea.ventas_30d} /><p className="text-[10px] text-muted-foreground">{tarea.ultima_venta ? `última ${fecha(tarea.ultima_venta)}` : 'nunca'}</p></td>
        <td className="px-3 py-2.5 whitespace-nowrap">{acceso == null ? <span className="font-semibold text-red-600">Nunca</span> : acceso === 0 ? 'hoy' : `hace ${acceso} d`}</td>
        <td className="px-3 py-2.5">
          {pendiente ? (
            <Select value={tarea.responsable_id ?? 'sin'} onValueChange={v => onAsignar(fila.todas, v === 'sin' ? null : v)}>
              <SelectTrigger className={cn('h-8 w-[118px] text-xs', !tarea.responsable_id && 'text-red-600 font-semibold')}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="sin">Sin asignar</SelectItem>
                {responsables.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : <span className="text-xs">{tarea.responsable_nombre ?? '—'}</span>}
        </td>
        <td className="px-3 py-2.5">
          {pendiente ? (
            <div className="flex items-center justify-end gap-1.5 whitespace-nowrap">
              {tel && <Button asChild size="sm" variant="outline" className="h-8 text-blue-700"><a href={`tel:+${tel}`} onClick={() => onContactoDirecto(tarea, 'llamada')}><Phone className="h-3.5 w-3.5 mr-1" />Llamar</a></Button>}
              {wa && <Button asChild size="icon" variant="outline" className="h-8 w-8 text-emerald-700"><a href={wa} target="_blank" rel="noreferrer" title="WhatsApp" onClick={() => onContactoDirecto(tarea, 'whatsapp')}><MessageCircle className="h-4 w-4" /></a></Button>}
              <Button size="sm" className="h-8 bg-emerald-600 hover:bg-emerald-700" onClick={() => onAccion({ tipo: 'hecha', tarea, extras })}><CheckCircle2 className="h-3.5 w-3.5 mr-1" />Hecho</Button>
            </div>
          ) : (
            <div className="text-right">
              <Badge variant="secondary" className="text-[10px]">{ESTADO_LABEL[tarea.estado]}</Badge>
              <p className="text-[11px] text-muted-foreground">{tarea.resultado ?? tarea.nota_cierre ?? ''} · {fecha(tarea.cerrada_at, true)}</p>
            </div>
          )}
        </td>
      </tr>
      {abierta && (
        <tr className="bg-muted/30">
          <td colSpan={10} className="px-4 py-3 !whitespace-normal">
            <div className="grid gap-4 md:grid-cols-3">
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Guion de llamada</p>
                <p className="mt-1 whitespace-pre-line text-sm">{guion || 'Sin guion'}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold uppercase text-muted-foreground">Mensaje de WhatsApp</p>
                <p className="mt-1 whitespace-pre-line text-sm">{mensajeWa || '—'}</p>
              </div>
              <div className="space-y-1 text-xs">
                <p><b>Correo:</b> {tarea.email || '—'}</p>
                <p><b>Usuarios:</b> {tarea.usuarios} · <b>Pagos:</b> {tarea.pagos}</p>
                <p><b>Fin de demo:</b> {fecha(tarea.demo_fin)} · <b>Pagado hasta:</b> {fecha(tarea.periodo_fin)}</p>
                <p><b>Intentos:</b> {tarea.intentos}{tarea.ultima_actividad && ` · último: ${tarea.ultima_actividad.resultado || tarea.ultima_actividad.tipo} (${fecha(tarea.ultima_actividad.created_at, true)})`}</p>
                {pendiente && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onAccion({ tipo: 'reprogramar', tarea, extras })}><AlarmClock className="h-3 w-3 mr-1" />Reprogramar</Button>
                    {tarea.email && <Button asChild size="sm" variant="outline" className="h-7 text-xs"><a href={`mailto:${tarea.email}`} onClick={() => onContactoDirecto(tarea, 'correo')}><Mail className="h-3 w-3 mr-1" />Correo</a></Button>}
                    <Button size="sm" variant="ghost" className="h-7 text-xs text-muted-foreground" onClick={() => onAccion({ tipo: 'cancelar', tarea, extras })}><XCircle className="h-3 w-3 mr-1" />Ya no aplica</Button>
                  </div>
                )}
              </div>
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** Los contadores cuentan empresas (una fila por empresa), no tareas. */
const empresas = (ts: TareaCrm[]) => new Set(ts.map(t => t.empresa_id)).size;

const ordenFila = (f: FilaEmpresa, key: string) => valorOrdenTarea(f.principal, key);

function TablaTareas({ tareas, reglasPorClave, ...filaProps }: Omit<Parameters<typeof TareaFila>[0], 'fila' | 'regla'> & {
  tareas: TareaCrm[]; reglasPorClave: Map<string, ReglaCrm>;
}) {
  const filas = useMemo(() => agruparPorEmpresa(tareas), [tareas]);
  const { sorted, sort, toggle } = useSortableTable(filas, ordenFila, undefined, 'mi-dia-tareas');
  const th = (key: string, label: string, align: 'left' | 'center' = 'left') => (
    <SortableTh sortKey={key} sort={sort} onToggle={toggle} align={align} className={cn('px-3 py-2.5', align === 'center' ? 'text-center' : 'text-left')}>{label}</SortableTh>
  );
  return (
    <Card className="overflow-hidden">
      <CardContent className="p-0">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-muted/90">
              <tr className="text-muted-foreground">
                {th('empresa', 'Empresa')}
                <th className="px-3 py-2.5 text-left">Por qué hay que llamar</th>
                {th('alta', 'Alta')}
                {th('licencia', 'Licencia')}
                {th('productos', 'Productos', 'center')}
                {th('clientes', 'Clientes', 'center')}
                {th('ventas_30d', 'Ventas 30 d', 'center')}
                {th('ultimo_acceso', 'Último acceso')}
                {th('responsable', 'Responsable')}
                <th className="px-3 py-2.5 text-right">Acción</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map(f => (
                <TareaFila key={f.principal.empresa_id} fila={f} regla={f.principal.regla_clave ? reglasPorClave.get(f.principal.regla_clave) : undefined} {...filaProps} />
              ))}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

function ReglasPanel({ reglas, onGuardado }: { reglas: ReglaCrm[]; onGuardado: () => void }) {
  const [edit, setEdit] = useState<Record<string, ReglaCrm>>({});
  const [guardando, setGuardando] = useState<string | null>(null);

  const valor = (r: ReglaCrm) => edit[r.clave] ?? r;
  const cambiar = (r: ReglaCrm, parche: Partial<ReglaCrm>) => setEdit(prev => ({ ...prev, [r.clave]: { ...valor(r), ...parche } }));

  const guardar = async (r: ReglaCrm) => {
    const v = valor(r);
    setGuardando(r.clave);
    const { error } = await rpc('fn_crm_regla_guardar', {
      p_clave: r.clave, p_activa: v.activa, p_prioridad: v.prioridad, p_plazo_minutos: v.plazo_minutos,
      p_guion: v.guion, p_mensaje_whatsapp: v.mensaje_whatsapp,
    });
    setGuardando(null);
    if (error) { toast.error(error.message); return; }
    toast.success('Regla guardada');
    setEdit(prev => { const n = { ...prev }; delete n[r.clave]; return n; });
    onGuardado();
  };

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted-foreground">Cada regla crea tareas solas cada 5 minutos. «Plazo» es el tiempo para atenderla. En los textos puedes usar {'{empresa}'} y {'{asesor}'}.</p>
      {reglas.map(r => {
        const v = valor(r);
        const sucio = !!edit[r.clave];
        return (
          <Card key={r.clave} className={cn(!v.activa && 'opacity-60')}>
            <CardContent className="p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Switch checked={v.activa} onCheckedChange={c => cambiar(r, { activa: c })} />
                <div className="flex-1 min-w-[200px]">
                  <p className="font-bold">{r.nombre}</p>
                  <p className="text-xs text-muted-foreground">{r.descripcion}</p>
                </div>
                <div className="flex items-end gap-2">
                  <div><Label className="text-[10px]">Prioridad</Label><Input type="number" min={0} max={100} className="h-8 w-20" value={v.prioridad} onChange={e => cambiar(r, { prioridad: Number(e.target.value) })} /></div>
                  <div><Label className="text-[10px]">Plazo (min)</Label><Input type="number" min={0} className="h-8 w-24" value={v.plazo_minutos} onChange={e => cambiar(r, { plazo_minutos: Number(e.target.value) })} /></div>
                  <Button size="sm" className="h-8" disabled={!sucio || guardando === r.clave} onClick={() => guardar(r)}>
                    {guardando === r.clave ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Guardar'}
                  </Button>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <div><Label className="text-[10px]">Guion de llamada</Label><Textarea rows={4} className="text-xs" value={v.guion ?? ''} onChange={e => cambiar(r, { guion: e.target.value })} /></div>
                <div><Label className="text-[10px]">Mensaje de WhatsApp</Label><Textarea rows={4} className="text-xs" value={v.mensaje_whatsapp ?? ''} onChange={e => cambiar(r, { mensaje_whatsapp: e.target.value })} /></div>
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function NuevaTareaDialog({ open, onClose, responsables, onCreada }: {
  open: boolean; onClose: () => void; responsables: PanelTareas['responsables']; onCreada: () => void;
}) {
  const [q, setQ] = useState('');
  const [resultados, setResultados] = useState<{ id: string; nombre: string; telefono: string | null }[]>([]);
  const [empresa, setEmpresa] = useState<{ id: string; nombre: string } | null>(null);
  const [titulo, setTitulo] = useState('');
  const [detalle, setDetalle] = useState('');
  const [responsable, setResponsable] = useState('sin');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    if (!open) { setQ(''); setResultados([]); setEmpresa(null); setTitulo(''); setDetalle(''); setResponsable('sin'); }
  }, [open]);

  useEffect(() => {
    if (empresa || q.trim().length < 2) { setResultados([]); return; }
    const h = setTimeout(async () => {
      const { data, error } = await rpc('fn_crm_buscar_empresas', { p_q: q });
      if (error) { toast.error(error.message); return; }
      setResultados((data as typeof resultados) ?? []);
    }, 300);
    return () => clearTimeout(h);
  }, [q, empresa]);

  const crear = async () => {
    if (!empresa || !titulo.trim()) return;
    setGuardando(true);
    const { error } = await rpc('fn_crm_tarea_crear', {
      p_empresa_id: empresa.id, p_titulo: titulo, p_detalle: detalle || null,
      p_vence_at: null, p_prioridad: 60, p_responsable_id: responsable === 'sin' ? null : responsable,
    });
    setGuardando(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Tarea creada');
    onCreada();
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nueva tarea</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {empresa ? (
            <div className="flex items-center justify-between rounded-lg border p-2 text-sm">
              <b>{empresa.nombre}</b>
              <Button size="sm" variant="ghost" onClick={() => setEmpresa(null)}>Cambiar</Button>
            </div>
          ) : (
            <div>
              <Label>Empresa</Label>
              <Input placeholder="Nombre, correo o teléfono" value={q} onChange={e => setQ(e.target.value)} />
              {resultados.length > 0 && (
                <div className="mt-1 max-h-48 overflow-y-auto rounded-lg border">
                  {resultados.map(r => (
                    <button key={r.id} className="w-full px-3 py-2 text-left text-sm hover:bg-muted" onClick={() => setEmpresa(r)}>
                      {r.nombre} <span className="text-xs text-muted-foreground">{r.telefono}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div><Label>Qué hay que hacer</Label><Input value={titulo} onChange={e => setTitulo(e.target.value)} placeholder="Ej. Llamar para cargar lista de precios" /></div>
          <div><Label>Detalle</Label><Textarea rows={3} value={detalle} onChange={e => setDetalle(e.target.value)} /></div>
          <div>
            <Label>Responsable</Label>
            <Select value={responsable} onValueChange={setResponsable}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="sin">Sin asignar</SelectItem>
                {responsables.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button disabled={!empresa || !titulo.trim() || guardando} onClick={crear}>{guardando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Crear</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AccionDialog({ accion, onClose, onHecho }: { accion: Accion | null; onClose: () => void; onHecho: () => void }) {
  const [resultado, setResultado] = useState('');
  const [nota, setNota] = useState('');
  const [canal, setCanal] = useState<CanalContacto | 'ninguno'>('llamada');
  const [cuando, setCuando] = useState('');
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    setResultado(''); setNota(''); setCuando('');
    setCanal(accion?.canal ?? (accion?.tipo === 'cancelar' ? 'ninguno' : 'llamada'));
  }, [accion]);

  if (!accion) return null;
  const { tipo, tarea } = accion;
  const titulos = { hecha: 'Marcar como hecha', contacto: 'Registrar intento', reprogramar: 'Reprogramar', cancelar: 'Cancelar tarea' };
  const opciones: readonly string[] = tipo === 'hecha' ? [...RESULTADOS_CIERRE, NO_CONTESTO] : RESULTADOS_CONTACTO;

  const guardar = async (venceAt?: Date) => {
    // «No contestó» no cierra: la tarea vuelve mañana a las 9:00.
    const noContesto = tipo === 'hecha' && resultado === NO_CONTESTO;
    const fecha = venceAt ?? (noContesto ? fechaReprogramar('manana') : cuando ? new Date(cuando) : null);
    if (tipo === 'reprogramar' && !fecha) { toast.error('Elige cuándo'); return; }
    setGuardando(true);
    // La fila junta las tareas de la empresa: la acción aplica a todas (el contacto solo cuenta en la principal).
    const ids = tipo === 'contacto' ? [tarea.id] : [tarea.id, ...(accion.extras ?? []).map(t => t.id)];
    let error: { message: string } | null = null;
    for (const [i, id] of ids.entries()) {
      ({ error } = await rpc('fn_crm_tarea_registrar', {
        p_tarea_id: id,
        p_accion: noContesto ? 'reprogramar' : tipo,
        p_canal: i === 0 && canal !== 'ninguno' ? canal : null,
        p_resultado: resultado || null,
        p_nota: nota || null,
        p_vence_at: fecha ? fecha.toISOString() : null,
      }));
      if (error) break;
    }
    setGuardando(false);
    if (error) { toast.error(error.message); onHecho(); return; }
    toast.success(noContesto ? 'Se movió a mañana 9:00' : tipo === 'hecha' ? 'Hecha: se quitó de la lista' : 'Guardado');
    onHecho();
    onClose();
  };

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{titulos[tipo]} · {tarea.empresa_nombre}</DialogTitle></DialogHeader>
        {tipo === 'hecha' && <p className="-mt-2 text-xs text-muted-foreground">Elige qué pasó. La fila se quita de la lista. «No contestó» la mueve a mañana 9:00.</p>}
        <div className="space-y-3">
          {(tipo === 'contacto' || tipo === 'reprogramar') && (
            <div>
              <Label>¿Hubo contacto?</Label>
              <Select value={canal} onValueChange={v => setCanal(v as CanalContacto | 'ninguno')}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="llamada">Llamada</SelectItem>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="correo">Correo</SelectItem>
                  {tipo !== 'contacto' && <SelectItem value="ninguno">Sin contacto</SelectItem>}
                </SelectContent>
              </Select>
            </div>
          )}
          {tipo !== 'cancelar' && (
            <div>
              <Label>Resultado{tipo === 'hecha' && ' *'}</Label>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {opciones.map(o => (
                  <button key={o} onClick={() => setResultado(o)}
                    className={cn('rounded-full border px-2.5 py-1 text-xs', resultado === o ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted')}>
                    {o}
                  </button>
                ))}
              </div>
              <Input className="mt-2" placeholder="Otro resultado" value={resultado} onChange={e => setResultado(e.target.value)} />
            </div>
          )}
          <div>
            <Label>{tipo === 'cancelar' ? 'Motivo *' : 'Nota'}</Label>
            <Textarea rows={3} value={nota} onChange={e => setNota(e.target.value)} />
          </div>
          {tipo === 'reprogramar' && (
            <div>
              <Label>¿Cuándo?</Label>
              <div className="mt-1 flex flex-wrap gap-1.5">
                {([['1h', 'En 1 h'], ['3h', 'En 3 h'], ['manana', 'Mañana 9:00'], ['3d', 'En 3 días']] as const).map(([k, l]) => (
                  <Button key={k} size="sm" variant="outline" disabled={guardando} onClick={() => guardar(fechaReprogramar(k))}>{l}</Button>
                ))}
              </div>
              <Input className="mt-2" type="datetime-local" value={cuando} onChange={e => setCuando(e.target.value)} />
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cerrar</Button>
          <Button
            disabled={guardando || (tipo === 'hecha' && !resultado.trim()) || (tipo === 'cancelar' && !nota.trim()) || (tipo === 'reprogramar' && !cuando)}
            onClick={() => guardar()}>
            {guardando && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function AdminTareasTab() {
  const { user } = useAuth();
  const [vista, setVista] = useState<Vista>('nuevas');
  const [panel, setPanel] = useState<PanelTareas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [generando, setGenerando] = useState(false);
  const [rapido, setRapido] = useState<FiltroRapido>('todas');
  const [texto, setTexto] = useState('');
  const [accion, setAccion] = useState<Accion | null>(null);
  const [nueva, setNueva] = useState(false);
  const cerradas = vista === 'hechas';

  // Solo vale la última respuesta: al cambiar rápido entre pendientes y hechas no se mezclan.
  const ultimaConsulta = useRef(0);
  const cargar = useCallback(async () => {
    const n = ++ultimaConsulta.current;
    setCargando(true);
    const { data, error } = await rpc('fn_crm_tareas_panel', { p_estado: cerradas ? 'cerradas' : 'pendiente', p_limit: 1000 });
    if (n !== ultimaConsulta.current) return;
    setCargando(false);
    if (error) { toast.error(`No se pudieron cargar las tareas: ${error.message}`); return; }
    setPanel(data as PanelTareas);
  }, [cerradas]);

  useEffect(() => { void cargar(); }, [cargar]);

  const generar = async () => {
    setGenerando(true);
    const { data, error } = await rpc('fn_crm_tareas_generar');
    setGenerando(false);
    if (error) { toast.error(error.message); return; }
    const r = data as { creadas: number; resueltas_auto: number };
    toast.success(`${r.creadas} tarea(s) nuevas · ${r.resueltas_auto} se resolvieron solas`);
    void cargar();
  };

  const asignar = async (ts: TareaCrm[], id: string | null) => {
    for (const t of ts) {
      const { error } = await rpc('fn_crm_tarea_asignar', { p_tarea_id: t.id, p_responsable_id: id });
      if (error) { toast.error(error.message); break; }
    }
    void cargar();
  };

  // Llamar / WhatsApp / correo: se registra el intento sin cerrar la tarea.
  const contactoDirecto = async (t: TareaCrm, canal: CanalContacto) => {
    const { error } = await rpc('fn_crm_tarea_registrar', {
      p_tarea_id: t.id, p_accion: 'contacto', p_canal: canal, p_resultado: 'Contacto iniciado', p_nota: null, p_vence_at: null,
    });
    if (error) toast.error(`No se registró el intento: ${error.message}`);
  };

  const miResponsableId = useMemo(() => {
    const email = user?.email?.toLowerCase();
    return (panel?.responsables ?? []).find(r => email && r.email === email)?.id ?? null;
  }, [panel, user]);

  const reglasPorClave = useMemo(() => new Map((panel?.reglas ?? []).map(r => [r.clave, r])), [panel]);
  const tareas = useMemo(
    () => (panel?.tareas ?? []).filter(t => (cerradas ? t.estado !== 'pendiente' : t.estado === 'pendiente')),
    [panel, cerradas],
  );
  const porGrupo = useMemo(() => {
    const m: Record<GrupoTarea, TareaCrm[]> = { nuevas: [], sin_usar: [], por_cobrar: [], pagaron: [], rechazado: [], riesgo: [], otras: [] };
    if (!cerradas) tareas.forEach(t => m[grupoTarea(t)].push(t));
    return m;
  }, [tareas, cerradas]);
  const delGrupo = useMemo(() => (cerradas ? tareas : vista === 'reglas' ? [] : porGrupo[vista]), [cerradas, tareas, vista, porGrupo]);
  const buscadas = useMemo(() => filtrarTareas(delGrupo, { responsable: 'todos', regla: 'todas', texto }), [delGrupo, texto]);
  const visibles = useMemo(() => buscadas.filter(t => cumpleFiltroRapido(t, rapido, miResponsableId)), [buscadas, rapido, miResponsableId]);
  const hechasHoy = panel?.metricas.hechas_hoy ?? 0;

  const elegir = (v: Vista) => { setVista(v); setRapido('todas'); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2"><ClipboardList className="h-5 w-5 text-primary" />Mi día</h2>
          <p className="text-xs text-muted-foreground">Cada grupo es una lista de llamadas. Al marcar «Hecho» la fila se quita y pasa a Hechas.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setNueva(true)}><Plus className="h-4 w-4 mr-1" />Nueva tarea</Button>
          <Button variant="outline" size="sm" onClick={generar} disabled={generando}>
            {generando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Zap className="h-4 w-4 mr-1" />}Generar ahora
          </Button>
          <Button variant={vista === 'reglas' ? 'default' : 'ghost'} size="sm" onClick={() => elegir('reglas')}><Settings2 className="h-4 w-4 mr-1" />Reglas</Button>
          <Button variant="ghost" size="icon" onClick={() => void cargar()} title="Actualizar"><RefreshCw className={cn('h-4 w-4', cargando && 'animate-spin')} /></Button>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {GRUPOS.filter(g => g.key !== 'otras' || porGrupo.otras.length > 0).map(g => (
          <GrupoCard key={g.key} label={g.label} ayuda={g.ayuda} tono={g.tono} n={cerradas ? 0 : empresas(porGrupo[g.key])}
            activo={vista === g.key} onClick={() => elegir(g.key)} />
        ))}
        <GrupoCard label="Hechas" ayuda={`${hechasHoy} hoy · últimos 30 días`} tono="slate" n={hechasHoy} activo={cerradas} onClick={() => elegir('hechas')} />
      </div>

      {vista === 'reglas' ? (
        <ReglasPanel reglas={panel?.reglas ?? []} onGuardado={() => void cargar()} />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[11px] font-bold text-muted-foreground">FILTRAR:</span>
            {FILTROS_RAPIDOS.map(f => (
              <button key={f.key} onClick={() => setRapido(f.key)}
                className={cn('rounded-full border px-3 py-1 text-xs font-medium', rapido === f.key ? 'border-primary bg-primary text-primary-foreground' : 'bg-card hover:bg-muted')}>
                {f.label} <b className="ml-0.5">{empresas(buscadas.filter(t => cumpleFiltroRapido(t, f.key, miResponsableId)))}</b>
              </button>
            ))}
            <div className="relative ml-auto">
              <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
              <Input className="h-9 w-60 pl-7" placeholder="Buscar empresa o teléfono" value={texto} onChange={e => setTexto(e.target.value)} />
            </div>
          </div>

          {cargando && !panel ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
          ) : visibles.length === 0 ? (
            <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
              {cerradas ? 'Sin tareas hechas en 30 días.' : 'Nada pendiente en este grupo. 🎉'}
            </CardContent></Card>
          ) : (
            <TablaTareas tareas={visibles} reglasPorClave={reglasPorClave} responsables={panel?.responsables ?? []}
              onAccion={setAccion} onAsignar={asignar} onContactoDirecto={contactoDirecto} />
          )}
        </>
      )}

      <AccionDialog accion={accion} onClose={() => setAccion(null)} onHecho={() => void cargar()} />
      <NuevaTareaDialog open={nueva} onClose={() => setNueva(false)} responsables={panel?.responsables ?? []} onCreada={() => void cargar()} />
    </div>
  );
}
