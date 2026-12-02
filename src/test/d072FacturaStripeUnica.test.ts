import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// D-072: una sola factura por cargo de Stripe (los dos avisos de pago duplicaban la fila).
describe('D-072: facturas con stripe_invoice_id único', () => {
  const sql = readFileSync('supabase/migrations/20261202010000_d072_facturas_stripe_unica.sql', 'utf8');
  it('respalda antes de borrar y crea el índice único', () => {
    const iResp = sql.indexOf('INSERT INTO public.facturas_duplicadas_respaldo');
    const iDel = sql.indexOf('DELETE FROM public.facturas');
    expect(iResp).toBeGreaterThan(-1);
    expect(iDel).toBeGreaterThan(iResp);
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS facturas_stripe_invoice_id_key ON public\.facturas \(stripe_invoice_id\)/);
  });
  it('el respaldo no es accesible para clientes', () => {
    expect(sql).toMatch(/REVOKE ALL ON public\.facturas_duplicadas_respaldo FROM PUBLIC, anon, authenticated/);
  });
});
