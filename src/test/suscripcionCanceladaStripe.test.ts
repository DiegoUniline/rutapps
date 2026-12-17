import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  accionSuscripcionCanceladaEnStripe,
  filasACancelarPorStripe,
  stripeSubTerminada,
} from '../../supabase/functions/_shared/billing-safety';

describe('accionSuscripcionCanceladaEnStripe (cron diario)', () => {
  it('suscripción vigente en Stripe: no hace nada', () => {
    expect(accionSuscripcionCanceladaEnStripe({ ligadaId: 'sub_A', ligadaStatus: 'active', otrasDelCliente: [], esManual: false }))
      .toEqual({ accion: 'nada' });
    expect(stripeSubTerminada('past_due')).toBe(false);
  });

  it('cancelada y sin otra vigente (cliente normal): cancelar y bloquear', () => {
    expect(accionSuscripcionCanceladaEnStripe({
      ligadaId: 'sub_A', ligadaStatus: 'canceled',
      otrasDelCliente: [{ id: 'sub_A', status: 'canceled' }, { id: 'sub_V', status: 'canceled' }], esManual: false,
    })).toEqual({ accion: 'cancelar' });
    expect(stripeSubTerminada('incomplete_expired')).toBe(true);
  });

  it('caso DSMART: ligada a una cancelada pero el cliente tiene otra vigente → solo alerta', () => {
    const r = accionSuscripcionCanceladaEnStripe({
      ligadaId: 'sub_1UIBQ1', ligadaStatus: 'canceled',
      otrasDelCliente: [{ id: 'sub_1UIBQ1', status: 'canceled' }, { id: 'sub_NUEVA', status: 'active' }], esManual: false,
    });
    expect(r.accion).toBe('alertar');
    expect(r.accion === 'alertar' && r.motivo).toContain('sub_NUEVA');
  });

  it('caso Renee: pago manual cancelado en Stripe → alerta visible, no se cancela sola', () => {
    const r = accionSuscripcionCanceladaEnStripe({
      ligadaId: 'sub_1Tjx', ligadaStatus: 'canceled', otrasDelCliente: [{ id: 'sub_1Tjx', status: 'canceled' }], esManual: true,
    });
    expect(r.accion).toBe('alertar');
  });
});

describe('filasACancelarPorStripe (customer.subscription.deleted)', () => {
  const filas = [
    { id: 'r1', empresa_id: 'E1', stripe_subscription_id: 'sub_VIEJA' },
    { id: 'r2', empresa_id: 'E2', stripe_subscription_id: null },
    { id: 'r3', empresa_id: 'E3', stripe_subscription_id: 'sub_X' },
  ];

  it('cancela la fila ligada a esa suscripción aunque falte la metadata', () => {
    expect(filasACancelarPorStripe(filas, 'sub_X', null)).toEqual(['r3']);
  });

  it('no cancela una empresa ya ligada a OTRA suscripción (reemplazo D-017)', () => {
    expect(filasACancelarPorStripe(filas, 'sub_OTRA', 'E1')).toEqual([]);
  });

  it('empresa de la metadata sin suscripción ligada: sí se cancela', () => {
    expect(filasACancelarPorStripe(filas, 'sub_Z', 'E2')).toEqual(['r2']);
  });
});

describe('cableado en las funciones', () => {
  const webhook = readFileSync('supabase/functions/stripe-webhook/index.ts', 'utf8');
  const cycle = readFileSync('supabase/functions/billing-cycle/index.ts', 'utf8');
  it('el webhook cancela por las filas calculadas, no por toda la empresa', () => {
    const bloque = webhook.slice(webhook.indexOf('"customer.subscription.deleted"'));
    expect(bloque).toContain('filasACancelarPorStripe(');
    expect(bloque).toContain('.in("id", ids)');
  });
  it('el cron diario revisa la suscripción terminada antes de sincronizar usuarios', () => {
    const i = cycle.indexOf('stripeSubTerminada(stripeSub.status)');
    expect(i).toBeGreaterThan(0);
    expect(i).toBeLessThan(cycle.indexOf('let stripeWasUpdated = false;'));
    expect(cycle).toContain('es_manual');
  });
});
