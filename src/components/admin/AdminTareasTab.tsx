import { useCallback, useEffect, useMemo, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  AlarmClock, CheckCircle2, ChevronDown, ClipboardList, Clock, Loader2, Mail, MessageCircle, Phone, Plus,
  RefreshCw, Search, UserX, XCircle, Zap,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  RESULTADOS_CIERRE, RESULTADOS_CONTACTO, enlaceWhatsApp, etiquetaVencimiento, fechaReprogramar, filtrarTareas,
  nivelPrioridad, rellenarPlantilla, telefonoInternacional,
  type CanalContacto, type PanelTareas, type ReglaCrm, type TareaCrm,
} from '@/lib/crmTareas';

/**
 * D-073 · «Mi día»: tareas comerciales automáticas y manuales del Panel Master.
 * Las reglas (crm_reglas) generan tareas cada 5 min (cron) o con «Generar ahora».
 * Toda escritura pasa por RPC que validan super admin en la BD.
 */

type RpcLibre = (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }>;
const rpc: RpcLibre = (fn, args) => (supabase.rpc as unknown as RpcLibre)(fn, args);

type Accion = { tipo: 'hecha' | 'contacto' | 'reprogramar' | 'cancelar'; tarea: TareaCrm; canal?: CanalContacto };

const ESTADO_LABEL: Record<string, string> = {
  hecha: 'Hecha', cancelada: 'Cancelada', resuelta_auto: 'Se resolvió sola', pendiente: 'Pendiente',
};

function Kpi({ label, value, tone, icon: Icon }: { label: string; value: number; tone?: 'red' | 'amber' | 'green'; icon: typeof Clock }) {
  return (
    <Card>
      <CardContent className="p-4 flex items-center gap-3">
        <div className={cn('h-9 w-9 rounded-lg flex items-center justify-center bg-muted',
          tone === 'red' && 'bg-red-500/10 text-red-600', tone === 'amber' && 'bg-amber-500/10 text-amber-600',
          tone === 'green' && 'bg-emerald-500/10 text-emerald-600')}>
          <Icon className="h-4 w-4" />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase text-muted-foreground">{label}</p>
          <p className="text-xl font-black leading-tight">{value}</p>
        </div>
      </CardContent>
    </Card>
  );
}

function TareaCard({
  tarea, regla, responsables, onAccion, onAsignar, onContactoDirecto,
}: {
  tarea: TareaCrm;
  regla: ReglaCrm | undefined;
  responsables: PanelTareas['responsables'];
  onAccion: (a: Accion) => void;
  onAsignar: (t: TareaCrm, id: string | null) => void;
  onContactoDirecto: (t: TareaCrm, canal: CanalContacto) => void;
}) {
  const [abierta, setAbierta] = useState(false);
  const pendiente = tarea.estado === 'pendiente';
  const venc = etiquetaVencimiento(tarea.vence_at);
  const nivel = nivelPrioridad(tarea.prioridad);
  const datos = { empresa: tarea.empresa_nombre, asesor: tarea.responsable_nombre };
  const mensajeWa = rellenarPlantilla(regla?.mensaje_whatsapp ?? null, datos);
  const wa = enlaceWhatsApp(tarea.telefono, tarea.lada, mensajeWa);
  const tel = telefonoInternacional(tarea.telefono, tarea.lada);
  const guion = rellenarPlantilla(regla?.guion ?? null, datos);

  return (
    <Card className={cn('border-l-4', !pendiente ? 'border-l-slate-300 opacity-80'
      : venc.vencida ? 'border-l-red-500' : nivel === 'urgente' ? 'border-l-amber-500' : 'border-l-primary/40')}>
      <CardContent className="p-3 sm:p-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
          <button className="flex-1 min-w-0 text-left" onClick={() => setAbierta(v => !v)}>
            <div className="flex flex-wrap items-center gap-2">
              <span className={cn('h-2 w-2 rounded-full shrink-0',
                nivel === 'urgente' ? 'bg-red-500' : nivel === 'alta' ? 'bg-amber-500' : 'bg-slate-300')} />
              <span className="font-bold truncate">{tarea.empresa_nombre}</span>
              <Badge variant="outline" className="text-[10px]">{regla?.nombre ?? (tarea.origen === 'manual' ? 'Manual' : tarea.regla_clave)}</Badge>
              {tarea.intentos > 0 && <span className="text-[10px] text-muted-foreground">{tarea.intentos} intento(s)</span>}
              <ChevronDown className={cn('h-3.5 w-3.5 text-muted-foreground transition-transform', abierta && 'rotate-180')} />
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground truncate">
              {tarea.telefono || 'Sin teléfono'} · {tarea.email || 'sin correo'}
              {tarea.ultima_actividad && ` · Último: ${tarea.ultima_actividad.resultado || tarea.ultima_actividad.tipo}`}
            </p>
          </button>

          <div className="flex flex-wrap items-center gap-2">
            {pendiente ? (
              <span className={cn('text-xs font-semibold whitespace-nowrap', venc.vencida ? 'text-red-600' : 'text-muted-foreground')}>
                <Clock className="inline h-3 w-3 mr-1" />{venc.texto}
              </span>
            ) : (
              <Badge variant="secondary" className="text-[10px]">{ESTADO_LABEL[tarea.estado]}{tarea.resultado ? ` · ${tarea.resultado}` : ''}</Badge>
            )}
            {pendiente && (
              <Select value={tarea.responsable_id ?? 'sin'} onValueChange={v => onAsignar(tarea, v === 'sin' ? null : v)}>
                <SelectTrigger className={cn('h-8 w-[140px] text-xs', !tarea.responsable_id && 'text-red-600 font-semibold')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="sin">Sin asignar</SelectItem>
                  {responsables.map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
            )}
            {pendiente && tel && (
              <Button asChild size="sm" variant="outline" className="h-8">
                <a href={`tel:+${tel}`} onClick={() => onContactoDirecto(tarea, 'llamada')}><Phone className="h-3.5 w-3.5 mr-1" />Llamar</a>
              </Button>
            )}
            {pendiente && wa && (
              <Button asChild size="sm" variant="outline" className="h-8 text-emerald-700">
                <a href={wa} target="_blank" rel="noreferrer" onClick={() => onContactoDirecto(tarea, 'whatsapp')}><MessageCircle className="h-3.5 w-3.5 mr-1" />WhatsApp</a>
              </Button>
            )}
            {pendiente && (
              <>
                <Button size="sm" className="h-8" onClick={() => onAccion({ tipo: 'hecha', tarea })}><CheckCircle2 className="h-3.5 w-3.5 mr-1" />Hecho</Button>
                <Button size="sm" variant="ghost" className="h-8" title="Reprogramar" onClick={() => onAccion({ tipo: 'reprogramar', tarea })}><AlarmClock className="h-4 w-4" /></Button>
                <Button size="sm" variant="ghost" className="h-8 text-muted-foreground" title="Cancelar" onClick={() => onAccion({ tipo: 'cancelar', tarea })}><XCircle className="h-4 w-4" /></Button>
              </>
            )}
          </div>
        </div>

        {abierta && (
          <div className="mt-3 grid gap-3 border-t border-border pt-3 md:grid-cols-2">
            <div>
              <p className="text-[10px] font-bold uppercase text-muted-foreground">Guion</p>
              <p className="mt-1 whitespace-pre-line text-sm">{guion || tarea.detalle || 'Sin guion'}</p>
              {tarea.detalle && guion && <p className="mt-2 text-xs text-muted-foreground">{tarea.detalle}</p>}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase text-muted-foreground">Mensaje de WhatsApp</p>
              <p className="mt-1 whitespace-pre-line text-sm">{mensajeWa || '—'}</p>
              {pendiente && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" className="h-7 text-xs" onClick={() => onAccion({ tipo: 'contacto', tarea, canal: 'llamada' })}>
                    <Phone className="h-3 w-3 mr-1" />Registrar intento
                  </Button>
                  {tarea.email && (
                    <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                      <a href={`mailto:${tarea.email}`} onClick={() => onContactoDirecto(tarea, 'correo')}><Mail className="h-3 w-3 mr-1" />Correo</a>
                    </Button>
                  )}
                </div>
              )}
              {!pendiente && tarea.nota_cierre && <p className="mt-2 text-xs text-muted-foreground">Nota: {tarea.nota_cierre}</p>}
            </div>
          </div>
        )}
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
  const opciones = tipo === 'hecha' ? RESULTADOS_CIERRE : RESULTADOS_CONTACTO;

  const guardar = async (venceAt?: Date) => {
    const fecha = venceAt ?? (cuando ? new Date(cuando) : null);
    if (tipo === 'reprogramar' && !fecha) { toast.error('Elige cuándo'); return; }
    setGuardando(true);
    const { error } = await rpc('fn_crm_tarea_registrar', {
      p_tarea_id: tarea.id,
      p_accion: tipo,
      p_canal: canal === 'ninguno' ? null : canal,
      p_resultado: resultado || null,
      p_nota: nota || null,
      p_vence_at: fecha ? fecha.toISOString() : null,
    });
    setGuardando(false);
    if (error) { toast.error(error.message); return; }
    toast.success('Guardado');
    onHecho();
    onClose();
  };

  return (
    <Dialog open onOpenChange={o => !o && onClose()}>
      <DialogContent>
        <DialogHeader><DialogTitle>{titulos[tipo]} · {tarea.empresa_nombre}</DialogTitle></DialogHeader>
        <div className="space-y-3">
          {tipo !== 'cancelar' && (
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
  const [vista, setVista] = useState<'pendiente' | 'cerradas' | 'reglas'>('pendiente');
  const [panel, setPanel] = useState<PanelTareas | null>(null);
  const [cargando, setCargando] = useState(true);
  const [generando, setGenerando] = useState(false);
  const [filtro, setFiltro] = useState({ responsable: 'todos', regla: 'todas', texto: '' });
  const [accion, setAccion] = useState<Accion | null>(null);
  const [nueva, setNueva] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    const { data, error } = await rpc('fn_crm_tareas_panel', { p_estado: vista === 'cerradas' ? 'cerradas' : 'pendiente', p_limit: 400 });
    setCargando(false);
    if (error) { toast.error(`No se pudieron cargar las tareas: ${error.message}`); return; }
    setPanel(data as PanelTareas);
  }, [vista]);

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

  const asignar = async (t: TareaCrm, id: string | null) => {
    const { error } = await rpc('fn_crm_tarea_asignar', { p_tarea_id: t.id, p_responsable_id: id });
    if (error) { toast.error(error.message); return; }
    void cargar();
  };

  // Llamar / WhatsApp / correo: se registra el intento sin cerrar la tarea.
  const contactoDirecto = async (t: TareaCrm, canal: CanalContacto) => {
    const { error } = await rpc('fn_crm_tarea_registrar', {
      p_tarea_id: t.id, p_accion: 'contacto', p_canal: canal, p_resultado: 'Contacto iniciado', p_nota: null, p_vence_at: null,
    });
    if (error) toast.error(`No se registró el intento: ${error.message}`);
  };

  const reglasPorClave = useMemo(() => new Map((panel?.reglas ?? []).map(r => [r.clave, r])), [panel]);
  const visibles = useMemo(() => filtrarTareas(panel?.tareas ?? [], filtro), [panel, filtro]);
  const m = panel?.metricas;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-xl font-black flex items-center gap-2"><ClipboardList className="h-5 w-5 text-primary" />Mi día</h2>
          <p className="text-xs text-muted-foreground">A quién llamar primero. Las tareas se crean solas con cada demo, pago, rechazo o cancelación.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => setNueva(true)}><Plus className="h-4 w-4 mr-1" />Nueva tarea</Button>
          <Button variant="outline" size="sm" onClick={generar} disabled={generando}>
            {generando ? <Loader2 className="h-4 w-4 mr-1 animate-spin" /> : <Zap className="h-4 w-4 mr-1" />}Generar ahora
          </Button>
          <Button variant="ghost" size="icon" onClick={() => void cargar()} title="Actualizar"><RefreshCw className={cn('h-4 w-4', cargando && 'animate-spin')} /></Button>
        </div>
      </div>

      {m && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
          <Kpi label="Vencidas" value={m.vencidas} tone="red" icon={AlarmClock} />
          <Kpi label="Para hoy" value={m.para_hoy} tone="amber" icon={Clock} />
          <Kpi label="Pendientes" value={m.pendientes} icon={ClipboardList} />
          <Kpi label="Sin asignar" value={m.sin_asignar} tone={m.sin_asignar > 0 ? 'red' : undefined} icon={UserX} />
          <Kpi label="Hechas hoy" value={m.hechas_hoy} tone="green" icon={CheckCircle2} />
        </div>
      )}

      <Tabs value={vista} onValueChange={v => setVista(v as typeof vista)}>
        <TabsList>
          <TabsTrigger value="pendiente">Pendientes</TabsTrigger>
          <TabsTrigger value="cerradas">Cerradas (30 días)</TabsTrigger>
          <TabsTrigger value="reglas">Reglas automáticas</TabsTrigger>
        </TabsList>

        {(['pendiente', 'cerradas'] as const).map(v => (
          <TabsContent key={v} value={v} className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative">
                <Search className="absolute left-2 top-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <Input className="h-9 w-56 pl-7" placeholder="Buscar empresa o teléfono" value={filtro.texto} onChange={e => setFiltro(f => ({ ...f, texto: e.target.value }))} />
              </div>
              <Select value={filtro.responsable} onValueChange={r => setFiltro(f => ({ ...f, responsable: r }))}>
                <SelectTrigger className="h-9 w-44"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todos">Todos los responsables</SelectItem>
                  <SelectItem value="sin">Sin asignar</SelectItem>
                  {(panel?.responsables ?? []).map(r => <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
              <Select value={filtro.regla} onValueChange={r => setFiltro(f => ({ ...f, regla: r }))}>
                <SelectTrigger className="h-9 w-56"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="todas">Todos los tipos</SelectItem>
                  {(panel?.reglas ?? []).map(r => <SelectItem key={r.clave} value={r.clave}>{r.nombre}</SelectItem>)}
                  <SelectItem value="manual">Manuales</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {cargando && !panel ? (
              <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
            ) : visibles.length === 0 ? (
              <Card><CardContent className="py-10 text-center text-sm text-muted-foreground">
                {v === 'pendiente' ? 'Sin tareas pendientes. Usa «Generar ahora» para revisar las reglas.' : 'Sin tareas cerradas en 30 días.'}
              </CardContent></Card>
            ) : (
              <div className="space-y-2">
                {visibles.map(t => (
                  <TareaCard key={t.id} tarea={t} regla={t.regla_clave ? reglasPorClave.get(t.regla_clave) : undefined}
                    responsables={panel?.responsables ?? []} onAccion={setAccion} onAsignar={asignar} onContactoDirecto={contactoDirecto} />
                ))}
              </div>
            )}
          </TabsContent>
        ))}

        <TabsContent value="reglas">
          <ReglasPanel reglas={panel?.reglas ?? []} onGuardado={() => void cargar()} />
        </TabsContent>
      </Tabs>

      <AccionDialog accion={accion} onClose={() => setAccion(null)} onHecho={() => void cargar()} />
      <NuevaTareaDialog open={nueva} onClose={() => setNueva(false)} responsables={panel?.responsables ?? []} onCreada={() => void cargar()} />
    </div>
  );
}
