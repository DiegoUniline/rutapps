import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fmtDateDDMMYYYY } from '@/lib/exportUtils';

// Reportes Generales: el periodo exportado (PDF/Excel) debe ser el mismo que se eligió.
// Antes, «2026-12-01» se leía como medianoche UTC y en México salía «30/11/2026».
describe('Periodo de reportes exportados', () => {
  it('una fecha sin hora se muestra tal cual, sin recorrerse un día', () => {
    expect(fmtDateDDMMYYYY('2026-12-01')).toBe('01/12/2026');
    expect(fmtDateDDMMYYYY('2026-12-31')).toBe('31/12/2026');
    expect(fmtDateDDMMYYYY('2027-01-01')).toBe('01/01/2027');
  });
  it('fechas con hora se siguen mostrando con hora local', () => {
    expect(fmtDateDDMMYYYY('2026-12-01T10:05:00')).toBe('01/12/2026 10:05');
  });
  it('el periodo inicial de la pantalla se arma en hora local, no UTC', () => {
    const src = readFileSync('src/pages/ReportesPage.tsx', 'utf8');
    expect(src).not.toContain("now.toISOString().slice(0, 7)");
    expect(src).not.toMatch(/getMonth\(\) \+ 1, 0\)\.toISOString\(\)/);
  });
});
