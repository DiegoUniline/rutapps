import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Reporte de surtido: filtros propios de fecha (levantamiento/entrega + rango) y estado del pedido.
const fetchMock = vi.fn(async () => ({ orders: [], deliveries: [], saleLines: [], deliveryLines: [] }));
vi.mock('@/lib/concentradoReportData', () => ({ fetchConcentradoReport: (f: unknown) => fetchMock(f) }));

import ConcentradoReportDialog from '@/components/logistica/ConcentradoReportDialog';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let cont: HTMLDivElement;
let root: Root;
beforeEach(() => {
  fetchMock.mockClear();
  cont = document.createElement('div');
  document.body.appendChild(cont);
  root = createRoot(cont);
});
afterEach(() => {
  act(() => root.unmount());
  cont.remove();
});

const base = { empresaId: 'e1', desde: '2026-12-01', hasta: '2026-12-07', fechaField: 'fecha' as const, statuses: ['confirmado'], tipo: 'pedido' as const };
const boton = (texto: string) => Array.from(document.body.querySelectorAll('button')).find(b => b.textContent?.trim() === texto)!;
const ultimoFiltro = () => fetchMock.mock.calls.at(-1)?.[0] as typeof base;
const esperar = () => act(async () => { await new Promise(r => setTimeout(r, 30)); });

async function montar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => root.render(
    <QueryClientProvider client={qc}>
      <ConcentradoReportDialog filters={base} empresa={{ nombre: 'X' }} initialSellerIds={[]} onClose={() => {}} />
    </QueryClientProvider>,
  ));
  await esperar();
}

describe('Reporte de surtido · filtros', () => {
  it('arranca con los filtros de la pantalla', async () => {
    await montar();
    expect(ultimoFiltro()).toMatchObject({ fechaField: 'fecha', desde: '2026-12-01', hasta: '2026-12-07', statuses: ['confirmado'] });
  });

  it('cambia a fecha de entrega y vuelve a consultar', async () => {
    await montar();
    act(() => boton('Fecha de entrega').click());
    await esperar();
    expect(ultimoFiltro().fechaField).toBe('fecha_entrega');
  });

  it('ofrece los 5 estados y filtra por los marcados', async () => {
    await montar();
    for (const e of ['Borrador', 'Confirmado / Por surtir', 'Surtido / Entregado', 'Facturado', 'Cancelado']) expect(boton(e)).toBeTruthy();
    act(() => boton('Cancelado').click());
    await esperar();
    expect(ultimoFiltro().statuses).toEqual(['confirmado', 'cancelado']);
    act(() => boton('Confirmado / Por surtir').click());
    await esperar();
    act(() => boton('Cancelado').click());
    await esperar();
    expect(ultimoFiltro().statuses).toEqual(['confirmado', 'entregado', 'facturado']);
  });
});
