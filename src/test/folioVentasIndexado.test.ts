import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 2026-12-02: el folio VTA/PED usa índices parciales por prefijo en vez de leer todas las ventas de la empresa.
describe('Folio de ventas/pedidos indexado', () => {
  const sql = readFileSync('supabase/migrations/20261203020000_folio_ventas_indexado.sql', 'utf8');
  for (const p of ['VTA', 'PED']) {
    it(`${p}: índice parcial y consulta con el mismo patrón literal`, () => {
      expect(sql).toContain(`WHERE folio ~ '^${p}-[0-9]+$';`);
      expect(sql).toContain(`AND folio ~ '^${p}-[0-9]+$';`);
    });
  }
  it('conserva seguridad, candado y CLI/PROD', () => {
    expect(sql).toMatch(/PERFORM public\.fn_assert_empresa\(p_empresa_id\);/);
    expect(sql).toMatch(/pg_advisory_xact_lock\(hashtext\('folio:' \|\| prefix\), hashtext\(p_empresa_id::text\)\)/);
    expect(sql).toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/prefix = 'CLI'/);
    expect(sql).toMatch(/prefix = 'PROD'/);
  });
});
