-- PostgREST 14.x reintenta sin fin toda transacción que falla con SQLSTATE 40001
-- (serialization_failure; corregido hasta PostgREST 16.0, #3673). editar_venta,
-- ajustar_entrega y _entrega_cargada_validar usaban 40001 para «cambió en otro
-- dispositivo» → una edición con versión vieja quedaba en bucle en el servidor
-- (~413 rollbacks/s, CPU saturado). Se cambia a P0001 (el front ya lo trata como
-- error definitivo: src/lib/syncErrorClassify.ts:89). Solo cambia el código de error.
DO $$
DECLARE
  r record;
  v_def text;
BEGIN
  FOR r IN
    SELECT p.oid
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('editar_venta', 'ajustar_entrega', '_entrega_cargada_validar')
      AND p.prosrc LIKE '%ERRCODE = ''40001''%'
  LOOP
    v_def := replace(pg_get_functiondef(r.oid), 'ERRCODE = ''40001''', 'ERRCODE = ''P0001''');
    EXECUTE v_def;
  END LOOP;

  IF EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.prosrc LIKE '%''40001''%'
  ) THEN
    RAISE EXCEPTION 'Quedó alguna función pública con ERRCODE 40001';
  END IF;
END
$$;
