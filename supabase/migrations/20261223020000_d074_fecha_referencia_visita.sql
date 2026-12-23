-- D-074: «Fecha de referencia para comenzar a contar» (última visita realizada) para las
-- frecuencias cada 2 / 3 semanas. Columna opcional: ningún cliente actual cambia.
ALTER TABLE public.clientes ADD COLUMN IF NOT EXISTS fecha_referencia_visita date;

COMMENT ON COLUMN public.clientes.fecha_referencia_visita IS
  'D-074: última visita realizada; desde ella se cuentan las visitas cada 14 o 21 días. Obligatoria solo para cada_2_semanas / cada_3_semanas.';

ALTER TABLE public.clientes DROP CONSTRAINT IF EXISTS clientes_fecha_referencia_visita_req;
ALTER TABLE public.clientes ADD CONSTRAINT clientes_fecha_referencia_visita_req
  CHECK (frecuencia::text NOT IN ('cada_2_semanas', 'cada_3_semanas') OR fecha_referencia_visita IS NOT NULL);

-- Valida un solo día de visita y que la fecha caiga en él y no sea futura. Solo actúa con las
-- frecuencias nuevas y cuando cambia la frecuencia o la fecha: un guardado que solo cambia días
-- (app vieja o cola sin conexión) no se rechaza en bucle; el formulario pide la fecha de nuevo.
CREATE OR REPLACE FUNCTION public.fn_clientes_validar_fecha_referencia()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_dias text[];
  v_dia_ref text;
BEGIN
  IF NEW.frecuencia::text NOT IN ('cada_2_semanas', 'cada_3_semanas') THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW.frecuencia IS NOT DISTINCT FROM OLD.frecuencia
     AND NEW.fecha_referencia_visita IS NOT DISTINCT FROM OLD.fecha_referencia_visita THEN
    RETURN NEW;
  END IF;

  SELECT array_agg(DISTINCT translate(lower(trim(d)), 'áéíóúü', 'aeiouu'))
    INTO v_dias
    FROM unnest(COALESCE(NEW.dia_visita, '{}')) d
   WHERE trim(d) <> '';

  IF COALESCE(array_length(v_dias, 1), 0) <> 1 THEN
    RAISE EXCEPTION 'Con frecuencia cada 2 o cada 3 semanas se visita un solo día: deja marcado solo uno.'
      USING ERRCODE = '23514';
  END IF;

  -- Tolerancia de 1 día para empresas en zonas adelantadas a CDMX; el formulario valida exacto.
  IF NEW.fecha_referencia_visita > (now() AT TIME ZONE 'America/Mexico_City')::date + 1 THEN
    RAISE EXCEPTION 'La fecha de referencia no puede ser futura: es la última visita realizada.'
      USING ERRCODE = '23514';
  END IF;

  v_dia_ref := (ARRAY['domingo','lunes','martes','miercoles','jueves','viernes','sabado'])
               [extract(dow FROM NEW.fecha_referencia_visita)::int + 1];
  IF v_dias[1] <> v_dia_ref THEN
    RAISE EXCEPTION 'La fecha de referencia debe caer en el día de visita seleccionado.'
      USING ERRCODE = '23514';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clientes_validar_fecha_referencia ON public.clientes;
CREATE TRIGGER trg_clientes_validar_fecha_referencia
  BEFORE INSERT OR UPDATE ON public.clientes
  FOR EACH ROW EXECUTE FUNCTION public.fn_clientes_validar_fecha_referencia();
