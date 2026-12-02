import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 2026-12-02: el folio de entrega usa un índice por empresa en vez de leer todas las entregas.
describe('Folio de entrega indexado', () => {
  const sql = readFileSync('supabase/migrations/20261203010000_folio_entrega_indexado.sql', 'utf8');
  const expr = "CASE WHEN folio ~ '^ENT-[0-9]+$' THEN CAST(SUBSTRING(folio FROM 5) AS BIGINT) END";
  it('índice y función usan la misma expresión (si no, el índice no se usa)', () => {
    expect(sql).toContain(`(empresa_id, (${expr}))`);
    expect(sql).toContain(`MAX(${expr})`);
  });
  it('conserva candado, SECURITY DEFINER y filtro por empresa', () => {
    expect(sql).toMatch(/pg_advisory_xact_lock\(hashtext\('folio:ENT'\), hashtext\(NEW\.empresa_id::text\)\)/);
    expect(sql).toMatch(/SECURITY DEFINER/);
    expect(sql).toMatch(/WHERE empresa_id = NEW\.empresa_id/);
  });
});
