import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..', '..');
const sql = readFileSync(join(root, 'supabase/migrations/20261209010000_traspaso_guardar_atomico.sql'), 'utf8');
const page = readFileSync(join(root, 'src/pages/TraspasoFormPage.tsx'), 'utf8');

describe('Traspaso: guardado atómico (TRA-1828)', () => {
  it('la pantalla guarda con una sola llamada y ya no borra/inserta líneas sueltas', () => {
    expect(page).toMatch(/rpc\('guardar_traspaso'/);
    expect(page).not.toMatch(/from\('traspaso_lineas'\)\.delete\(\)/);
    expect(page).not.toMatch(/from\('traspaso_lineas'\)\.insert\(/);
  });
  it('confirmar guarda antes si hay cambios y las acciones se bloquean mientras hay algo en curso', () => {
    expect(page).toMatch(/if \(dirty\) await saveMut\.mutateAsync\(\);/);
    expect(page).toMatch(/const ocupado = saveMut\.isPending \|\| confirmarMut\.isPending \|\| cancelarMut\.isPending/);
  });
  it('guardar_traspaso bloquea el traspaso, exige borrador y valida empresa', () => {
    expect(sql).toMatch(/FROM public\.traspasos WHERE id = p_traspaso_id FOR UPDATE/);
    expect(sql).toMatch(/Solo se puede editar un traspaso en borrador/);
    expect(sql).toMatch(/Producto inválido para esta empresa/);
    expect(sql).toMatch(/Almacén inválido para esta empresa/);
  });
  it('conserva las líneas existentes (y sus lotes): actualiza en lugar de borrar todo', () => {
    expect(sql).toMatch(/UPDATE public\.traspaso_lineas tl\s+SET cantidad = l\.cantidad/);
  });
  it('confirmar rechaza sin productos y cancelar solo revierte lo que se movió', () => {
    expect(sql).toMatch(/El traspaso no tiene productos/);
    expect(sql).toMatch(/status = 'confirmado' AND EXISTS \(/);
  });
});
