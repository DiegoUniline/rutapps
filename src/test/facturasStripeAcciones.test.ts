import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// Panel Master: Cancelar/Eliminar/WhatsApp mandan `action` en el cuerpo (supabase.functions.invoke).
describe('admin-billing acepta la acción en la URL o en el cuerpo', () => {
  const src = readFileSync('supabase/functions/admin-billing/index.ts', 'utf8');
  it('lee el cuerpo antes de decidir la acción y usa body.action como respaldo', () => {
    const iBody = src.indexOf('body = await req.json()');
    const iAction = src.indexOf('const action = url.searchParams.get("action") || (typeof body?.action === "string" ? body.action : null)');
    expect(iBody).toBeGreaterThan(-1);
    expect(iAction).toBeGreaterThan(iBody);
  });
  it('la pantalla sigue mandando estas acciones en el cuerpo', () => {
    const ui = readFileSync('src/components/admin/AdminEmpresaDetail.tsx', 'utf8');
    for (const a of ['cancel_invoice_safely', 'delete_invoice_safely', 'send_invoice_notification']) {
      expect(ui).toContain(`action: '${a}'`);
      expect(src).toContain(`action === "${a}"`);
    }
  });
});

// Factura anulada en Stripe → cancelada en RutApp (nunca una pagada).
describe('stripe-webhook procesa invoice.voided', () => {
  const src = readFileSync('supabase/functions/stripe-webhook/index.ts', 'utf8');
  const bloque = src.slice(src.indexOf('event.type === "invoice.voided"'), src.indexOf('event.type === "customer.subscription.deleted"'));
  it('cancela la factura local por stripe_invoice_id sin tocar pagadas', () => {
    expect(bloque).toContain('estado: "cancelada"');
    expect(bloque).toContain('.eq("stripe_invoice_id", invoice.id)');
    expect(bloque).toContain('.not("estado", "in", "(pagada,cancelada)")');
  });
  it('detiene los reintentos de cobro pendientes', () => {
    expect(bloque).toContain('.from("cobro_reintentos")');
    expect(bloque).toContain('.eq("estado", "pendiente")');
  });
});
