import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 2026-12-02: surtir y asignar fallaba con «statement timeout» (límite 8 s) al mandar 25 pedidos por llamada.
describe('Surtir masivo: grupos chicos por llamada', () => {
  const src = readFileSync('src/pages/DemandaPage.tsx', 'utf8');
  it('manda a lo más 5 pedidos por llamada a surtir_pedidos_disponible', () => {
    const m = src.match(/const LOTE = (\d+);/);
    expect(m).not.toBeNull();
    expect(Number(m![1])).toBeLessThanOrEqual(5);
    expect(src).toMatch(/pedidos\.slice\(i, i \+ LOTE\)/);
  });
});
