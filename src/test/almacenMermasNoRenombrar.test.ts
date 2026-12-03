import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const sql = readFileSync(join(root, 'supabase/migrations/20261203030000_almacen_mermas_no_renombrar.sql'), 'utf8');
const page = readFileSync(join(root, 'src/pages/AlmacenesPage.tsx'), 'utf8');

describe('Almacén de Mermas no se renombra', () => {
  it('la BD bloquea el cambio de nombre con un trigger', () => {
    expect(sql).toMatch(/BEFORE UPDATE OF nombre ON public\.almacenes/);
    expect(sql).toMatch(/OLD\.es_merma/);
    expect(sql).toMatch(/El almacén de Mermas no se puede renombrar/);
  });
  it('normaliza los centrales renombrados a «Mermas» antes del bloqueo', () => {
    expect(sql.indexOf("SET nombre = 'Mermas'")).toBeLessThan(sql.indexOf('CREATE TRIGGER'));
  });
  it('la pantalla no ofrece renombrar el almacén de Mermas', () => {
    expect(page).toMatch(/esMerma \? \[\] : \[\{ key: 'renombrar'/);
    expect(page).toMatch(/es_merma \? \(/);
  });
});
