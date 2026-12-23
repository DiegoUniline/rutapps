import { describe, it, expect } from 'vitest';
import {
  tocaVisitaCalendario, proximaVisitaCalendario, tocaVisitaCliente, tocaVisitaPorFrecuencia,
  validarProgramacionVisita, etiquetaFrecuencia, nombreFrecuencia, esFrecuenciaCalendario, exigeUnDiaDeVisita,
} from '@/lib/frecuenciaVisita';
import { nextVisitDate } from '@/lib/nextVisitDate';

// 2026-12-21 es lunes.
describe('D-074 calendario fijo cada 2 / 3 semanas', () => {
  it('cada 2 semanas toca cada 14 días desde la referencia', () => {
    const f = 'cada_2_semanas';
    expect(tocaVisitaCalendario(f, '2026-12-21', '2026-12-21')).toBe(false); // ya visitado
    expect(tocaVisitaCalendario(f, '2026-12-21', '2026-12-28')).toBe(false);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-01-04')).toBe(true);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-01-11')).toBe(false);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-01-18')).toBe(true);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2026-12-07')).toBe(false); // antes de la referencia
  });

  it('cada 3 semanas toca cada 21 días y cruza mes y año', () => {
    const f = 'cada_3_semanas';
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-01-04')).toBe(false);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-01-11')).toBe(true);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-02-01')).toBe(true);
    expect(tocaVisitaCalendario(f, '2026-12-21', '2027-01-25')).toBe(false);
  });

  it('cruza el cambio de horario sin desfase (fechas al mediodía)', () => {
    // 2027-03-14 (cambio de horario en EE.UU.) entre referencia y visita.
    expect(tocaVisitaCalendario('cada_2_semanas', '2027-03-08', '2027-03-22')).toBe(true);
  });

  it('próxima visita', () => {
    expect(proximaVisitaCalendario('cada_2_semanas', '2026-12-21', '2026-12-23')).toBe('2027-01-04');
    expect(proximaVisitaCalendario('cada_2_semanas', '2026-12-21', '2027-01-04')).toBe('2027-01-04');
    expect(proximaVisitaCalendario('cada_2_semanas', '2026-12-21', '2027-01-05')).toBe('2027-01-18');
    expect(proximaVisitaCalendario('cada_3_semanas', '2026-12-21', '2026-12-21')).toBe('2027-01-11');
    expect(proximaVisitaCalendario('semanal', '2026-12-21', '2026-12-23')).toBeNull();
  });

  it('no visitado: espera a la siguiente fecha (calendario fijo, sin importar la última visita)', () => {
    const c = { frecuencia: 'cada_2_semanas', fecha_referencia_visita: '2026-12-21' };
    expect(tocaVisitaCliente(c, null, '2027-01-04')).toBe(true);
    expect(tocaVisitaCliente(c, null, '2027-01-11')).toBe(false);
    expect(tocaVisitaCliente(c, '2026-10-01', '2027-01-11')).toBe(false);
  });

  it('las 4 frecuencias actuales dan lo mismo que antes', () => {
    const casos: [string, string | null, string][] = [
      ['semanal', '2026-08-02', '2026-08-03'], ['diaria', null, '2026-08-03'],
      ['quincenal', '2026-07-27', '2026-08-03'], ['quincenal', '2026-07-26', '2026-08-03'],
      ['mensual', '2026-07-20', '2026-08-03'], ['mensual', '2026-07-01', '2026-08-03'],
      ['mensual', null, '2026-08-03'], ['', '2026-08-01', '2026-08-03'],
    ];
    for (const [f, u, h] of casos) {
      expect(tocaVisitaCliente({ frecuencia: f, fecha_referencia_visita: '2026-07-01' }, u, h))
        .toBe(tocaVisitaPorFrecuencia(f, u, h));
    }
  });

  it('etiquetas y clasificación', () => {
    expect(etiquetaFrecuencia('cada_2_semanas')).toBe('Cada 2 sem.');
    expect(etiquetaFrecuencia('cada_3_semanas')).toBe('Cada 3 sem.');
    expect(nombreFrecuencia('cada_3_semanas')).toBe('Cada 3 semanas');
    expect(nombreFrecuencia('semanal')).toBe('Semanal');
    expect(esFrecuenciaCalendario('quincenal')).toBe(false);
    expect(exigeUnDiaDeVisita('semanal')).toBe(true);
    expect(exigeUnDiaDeVisita('mensual')).toBe(true);
    expect(exigeUnDiaDeVisita('quincenal')).toBe(false);
    expect(exigeUnDiaDeVisita('diaria')).toBe(false);
  });
});

describe('D-074 validación al guardar', () => {
  const hoy = '2026-12-23';
  it('un solo día para semanal, mensual y las nuevas; quincenal y diaria sin cambio', () => {
    expect(validarProgramacionVisita({ frecuencia: 'semanal', dias: ['Lunes', 'Jueves'], hoy })).toMatch(/un solo día/);
    expect(validarProgramacionVisita({ frecuencia: 'mensual', dias: ['Lunes', 'Jueves'], hoy })).toMatch(/un solo día/);
    expect(validarProgramacionVisita({ frecuencia: 'semanal', dias: ['Lunes', 'lunes'], hoy })).toBeNull();
    expect(validarProgramacionVisita({ frecuencia: 'quincenal', dias: ['Lunes', 'Jueves'], hoy })).toBeNull();
    expect(validarProgramacionVisita({ frecuencia: 'diaria', dias: ['Lunes', 'Martes', 'Jueves'], hoy })).toBeNull();
    expect(validarProgramacionVisita({ frecuencia: 'semanal', dias: [], hoy })).toMatch(/al menos un día/);
  });

  it('fecha de referencia obligatoria, no futura y en el día de visita', () => {
    const f = 'cada_2_semanas';
    expect(validarProgramacionVisita({ frecuencia: f, dias: ['Lunes'], hoy })).toMatch(/Captura la fecha/);
    expect(validarProgramacionVisita({ frecuencia: f, dias: ['Lunes'], fechaReferencia: '2026-12-28', hoy })).toMatch(/futura/);
    expect(validarProgramacionVisita({ frecuencia: f, dias: ['Lunes'], fechaReferencia: '2026-12-22', hoy })).toMatch(/día de visita/);
    expect(validarProgramacionVisita({ frecuencia: f, dias: ['Lunes'], fechaReferencia: '2026-12-21', hoy })).toBeNull();
    expect(validarProgramacionVisita({ frecuencia: 'cada_3_semanas', dias: ['miércoles'], fechaReferencia: '2026-12-23', hoy })).toBeNull();
    expect(validarProgramacionVisita({ frecuencia: 'cada_3_semanas', dias: ['Domingo'], fechaReferencia: '2026-12-20', hoy })).toBeNull();
  });
});

describe('D-074 fecha de entrega sugerida', () => {
  it('sugiere la siguiente fecha del calendario fijo', () => {
    const from = new Date('2026-12-23T12:00:00');
    expect(nextVisitDate(['Lunes'], from, { frecuencia: 'cada_2_semanas', fecha_referencia_visita: '2026-12-21' })).toBe('2027-01-04');
    expect(nextVisitDate(['Lunes'], new Date('2027-01-04T12:00:00'), { frecuencia: 'cada_2_semanas', fecha_referencia_visita: '2026-12-21' })).toBe('2027-01-18');
  });
  it('sin cambio para las demás frecuencias', () => {
    const from = new Date('2026-12-23T12:00:00');
    expect(nextVisitDate(['Lunes'], from, { frecuencia: 'quincenal', fecha_referencia_visita: null })).toBe(nextVisitDate(['Lunes'], from));
    expect(nextVisitDate(['Lunes'], from)).toBe('2026-12-28');
  });
});

import { fechaProximaDelDia } from '@/lib/frecuenciaVisita';
import { CLIENTE_COLUMNS } from '@/lib/allowlist';
import * as fs from 'fs';

describe('D-074 día que se está viendo y columnas sin conexión', () => {
  it('fecha del próximo día de la semana (incluye hoy)', () => {
    expect(fechaProximaDelDia('miércoles', '2026-12-23')).toBe('2026-12-23');
    expect(fechaProximaDelDia('Lunes', '2026-12-23')).toBe('2026-12-28');
    expect(fechaProximaDelDia('sabado', '2026-12-30')).toBe('2027-01-02');
    expect(fechaProximaDelDia('', '2026-12-23')).toBe('2026-12-23');
  });

  it('la fecha de referencia se guarda y se baja al celular', () => {
    expect(CLIENTE_COLUMNS).toContain('fecha_referencia_visita');
    const sync = fs.readFileSync('src/lib/offlineSync.ts', 'utf8');
    expect(sync).toMatch(/clientes: '[^']*fecha_referencia_visita/);
    const prefetch = fs.readFileSync('src/hooks/useBootstrapPrefetch.ts', 'utf8');
    expect(prefetch).toMatch(/frecuencia, fecha_referencia_visita/);
  });
});
