import { describe, expect, it, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

const panel = {
  generated_at: '2026-12-04T15:00:00Z',
  metricas: { pendientes: 1, vencidas: 1, para_hoy: 1, hechas_hoy: 0, sin_asignar: 1 },
  responsables: [{ id: 'p1', name: 'Ana', email: 'ana@rutapp.mx' }],
  reglas: [{ clave: 'demo_nueva', nombre: 'Demo nueva', descripcion: null, activa: true, prioridad: 90, plazo_minutos: 120, guion: 'Hola {empresa}', mensaje_whatsapp: 'Hola {empresa}', orden: 1 }],
  tareas: [{
    id: 't0', empresa_id: 'e1', regla_clave: 'demo_sin_productos', titulo: 'x', detalle: null, prioridad: 80, estado: 'pendiente',
    vence_at: '2026-12-01T15:00:00Z', origen: 'regla', intentos: 0, resultado: null, nota_cierre: null, cerrada_at: null,
    created_at: '2026-12-01T15:00:00Z', responsable_id: null, responsable_nombre: null, empresa_nombre: 'Abarrotes Luna',
    telefono: '3312345678', lada: '52', email: 'a@b.mx', licencia: null, ultima_actividad: null,
    empresa_alta: new Date().toISOString(), suscripcion_estado: 'trial', demo_fin: null, periodo_fin: null,
    acceso_bloqueado: false, ultimo_acceso: null, usuarios: 1, productos: 0, clientes: 0, ventas_30d: 0, ultima_venta: null, pagos: 0,
  }, {
    id: 't1', empresa_id: 'e1', regla_clave: 'demo_nueva', titulo: 'x', detalle: null, prioridad: 90, estado: 'pendiente',
    vence_at: '2026-12-01T15:00:00Z', origen: 'regla', intentos: 0, resultado: null, nota_cierre: null, cerrada_at: null,
    created_at: '2026-12-01T15:00:00Z', responsable_id: null, responsable_nombre: null, empresa_nombre: 'Abarrotes Luna',
    telefono: '3312345678', lada: '52', email: 'a@b.mx', licencia: null, ultima_actividad: null,
    empresa_alta: '2026-11-28T15:00:00Z', suscripcion_estado: 'trial', demo_fin: '2026-12-05T15:00:00Z', periodo_fin: null,
    acceso_bloqueado: false, ultimo_acceso: null, usuarios: 1, productos: 0, clientes: 0, ventas_30d: 0, ultima_venta: null, pagos: 0,
  }],
};

vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: { email: 'ana@rutapp.mx' } }) }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn(async () => ({ data: panel, error: null })) },
}));

import AdminTareasTab from '@/components/admin/AdminTareasTab';

describe('AdminTareasTab (D-073 grupos)', () => {
  it('muestra una fila por tarea con datos de la empresa', async () => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    const div = document.createElement('div');
    document.body.appendChild(div);
    const root = createRoot(div);
    await act(async () => { root.render(<AdminTareasTab />); });
    await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    const texto = div.textContent ?? '';
    expect(texto).toContain('Abarrotes Luna');
    expect(texto).toContain('Demos nuevas');
    expect(texto).toContain('Por qué hay que llamar');
    expect(texto).toContain('nadie lo ha contactado');
    expect(texto).toContain('Nunca');
    expect(div.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(texto).toContain('cargarla nosotros');
    act(() => root.unmount());
  });
});
