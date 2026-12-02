-- 2026-12-02: el folio de cada entrega nueva (auto_folio_entrega) sacaba MAX() leyendo TODAS las entregas de la
-- empresa (Tampico 13,471 ≈128 ms por entrega, y crece). Mismo resultado (máximo ENT-n + 1), ahora con un índice
-- por empresa sobre el número del folio: lee una sola fila del índice.

CREATE INDEX IF NOT EXISTS idx_entregas_folio_num
  ON public.entregas (empresa_id, (CASE WHEN folio ~ '^ENT-[0-9]+$' THEN CAST(SUBSTRING(folio FROM 5) AS BIGINT) END));

CREATE OR REPLACE FUNCTION public.auto_folio_entrega()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('folio:ENT'), hashtext(NEW.empresa_id::text));
  -- Misma expresión que idx_entregas_folio_num (los folios que no son ENT-n quedan en NULL y no cuentan, igual que antes).
  SELECT 'ENT-' || public.folio_lpad((COALESCE(MAX(CASE WHEN folio ~ '^ENT-[0-9]+$' THEN CAST(SUBSTRING(folio FROM 5) AS BIGINT) END), 0) + 1)::TEXT, 4, '0')
    INTO NEW.folio FROM public.entregas WHERE empresa_id = NEW.empresa_id;
  RETURN NEW;
END;
$function$;
