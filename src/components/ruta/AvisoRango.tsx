import type { EstadoRango } from '@/lib/resumenRango';

/** D-075: estado de la consulta del rango fuera de lo guardado en el teléfono. */
export default function AvisoRango({ estado, aviso }: { estado: EstadoRango; aviso: string | null }) {
  if (estado === 'cargando') return <p className="text-[11px] text-muted-foreground">Consultando registros del rango…</p>;
  if (!aviso) return null;
  return <p className="text-[11px] font-medium text-amber-700 dark:text-amber-400 bg-amber-500/10 rounded-lg px-2.5 py-1.5">{aviso}</p>;
}
