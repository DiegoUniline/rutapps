-- 2026-12-02: el folio de cada venta/pedido nuevo (next_folio 'VTA'/'PED', llamado por auto_folio_venta) sacaba
-- MAX() leyendo todas las ventas de la empresa con ese prefijo (Tampico 24k). Mismo resultado (máximo + 1),
-- ahora con un índice parcial por prefijo: lee una sola fila del índice. CLI y PROD no cambian.
-- En producción los índices se crearon antes con CREATE INDEX CONCURRENTLY (sin bloquear ventas); aquí quedan
-- con IF NOT EXISTS para entornos nuevos.

CREATE INDEX IF NOT EXISTS idx_ventas_folio_vta_num
  ON public.ventas (empresa_id, (CAST(SUBSTRING(folio FROM 5) AS BIGINT)))
  WHERE folio ~ '^VTA-[0-9]+$';
CREATE INDEX IF NOT EXISTS idx_ventas_folio_ped_num
  ON public.ventas (empresa_id, (CAST(SUBSTRING(folio FROM 5) AS BIGINT)))
  WHERE folio ~ '^PED-[0-9]+$';

CREATE OR REPLACE FUNCTION public.next_folio(prefix text, p_empresa_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  next_num BIGINT;
  pattern TEXT := '^' || prefix || '-[0-9]+$';
BEGIN
  -- (b) Seguridad fase 1
  PERFORM public.fn_assert_empresa(p_empresa_id);

  PERFORM pg_advisory_xact_lock(hashtext('folio:' || prefix), hashtext(p_empresa_id::text));
  -- VTA/PED: patrón escrito literal para que se usen idx_ventas_folio_vta_num / idx_ventas_folio_ped_num.
  IF prefix = 'VTA' THEN
    SELECT COALESCE(MAX(CAST(SUBSTRING(folio FROM 5) AS BIGINT)), 0) + 1
    INTO next_num FROM public.ventas WHERE empresa_id = p_empresa_id AND folio ~ '^VTA-[0-9]+$';
  ELSIF prefix = 'PED' THEN
    SELECT COALESCE(MAX(CAST(SUBSTRING(folio FROM 5) AS BIGINT)), 0) + 1
    INTO next_num FROM public.ventas WHERE empresa_id = p_empresa_id AND folio ~ '^PED-[0-9]+$';
  ELSIF prefix = 'CLI' THEN
    SELECT COALESCE(MAX(CASE WHEN codigo ~ pattern THEN CAST(SUBSTRING(codigo FROM LENGTH(prefix) + 2) AS BIGINT) ELSE 0 END), 0) + 1
    INTO next_num FROM public.clientes WHERE empresa_id = p_empresa_id;
  ELSIF prefix = 'PROD' THEN
    SELECT COALESCE(MAX(CASE WHEN codigo ~ pattern THEN CAST(SUBSTRING(codigo FROM LENGTH(prefix) + 2) AS BIGINT) ELSE 0 END), 0) + 1
    INTO next_num FROM public.productos WHERE empresa_id = p_empresa_id;
  ELSE
    next_num := 1;
  END IF;
  RETURN prefix || '-' || public.folio_num(next_num);
END;
$function$;
