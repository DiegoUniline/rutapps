-- El almacén de Mermas no se puede renombrar: el central siempre se llama «Mermas»
-- y el de cada camión conserva el nombre que le pone el sistema («Merma · <camión>»).
-- Caso: Holkan renombró su «Mermas» a «ALMACEN SAN JOSE» y lo usó como almacén normal.

-- 1) Normalizar los almacenes de Mermas centrales que fueron renombrados.
UPDATE public.almacenes
   SET nombre = 'Mermas'
 WHERE es_merma = true
   AND merma_de_almacen_id IS NULL
   AND nombre IS DISTINCT FROM 'Mermas';

-- 2) Bloquear el cambio de nombre (solo se permite volver a «Mermas» en el central).
CREATE OR REPLACE FUNCTION public.fn_almacen_mermas_no_renombrar()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $function$
BEGIN
  IF OLD.es_merma
     AND NEW.nombre IS DISTINCT FROM OLD.nombre
     AND NOT (OLD.merma_de_almacen_id IS NULL AND NEW.nombre = 'Mermas') THEN
    RAISE EXCEPTION 'El almacén de Mermas no se puede renombrar' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_almacen_mermas_no_renombrar ON public.almacenes;
CREATE TRIGGER trg_almacen_mermas_no_renombrar
  BEFORE UPDATE OF nombre ON public.almacenes
  FOR EACH ROW EXECUTE FUNCTION public.fn_almacen_mermas_no_renombrar();
