-- Traspasos: guardar encabezado + productos en UNA sola operación (como entregas),
-- y blindar confirmar/cancelar.
--
-- Caso Tampico TRA-1828 (2026-12-08): la pantalla guardaba en pasos sueltos
-- (actualizar encabezado → borrar productos → volver a insertarlos). «Confirmar»
-- se ejecutó entre el borrado y la reinserción: confirmó sin productos (no movió
-- stock) y al cancelarlo después sí regresó 45 + 60 piezas que nunca salieron.
--
-- 1) guardar_traspaso: valida y guarda todo en una transacción con el traspaso
--    bloqueado; conserva las líneas existentes (y sus lotes) en lugar de borrarlas.
-- 2) confirmar_traspaso: rechaza un traspaso sin productos.
-- 3) cancelar_traspaso: solo revierte stock si la confirmación de verdad lo movió.

CREATE OR REPLACE FUNCTION public.guardar_traspaso(p_traspaso_id uuid, p_traspaso jsonb, p_lineas jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_t public.traspasos%ROWTYPE;
  v_empresa_id uuid;
  v_tipo public.tipo_traspaso;
  v_alm_origen uuid;
  v_alm_destino uuid;
  v_vend_origen uuid;
  v_vend_destino uuid;
  v_notas text;
  v_n int;
  v_malos int;
BEGIN
  IF v_actor IS NULL THEN
    RAISE EXCEPTION 'Debes iniciar sesión para guardar el traspaso';
  END IF;
  IF p_traspaso IS NULL OR jsonb_typeof(p_traspaso) <> 'object' THEN
    RAISE EXCEPTION 'Los datos del traspaso no son válidos';
  END IF;
  IF p_lineas IS NULL OR jsonb_typeof(p_lineas) <> 'array' OR jsonb_array_length(p_lineas) = 0 THEN
    RAISE EXCEPTION 'Agrega al menos un producto';
  END IF;

  -- Encabezado existente: bloqueado hasta terminar (confirmar/cancelar esperan).
  IF p_traspaso_id IS NOT NULL THEN
    SELECT * INTO v_t FROM public.traspasos WHERE id = p_traspaso_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Traspaso no encontrado'; END IF;
    v_empresa_id := v_t.empresa_id;
    IF NOT (v_empresa_id = public.get_my_empresa_id() OR public.is_super_admin(v_actor)) THEN
      RAISE EXCEPTION 'No tienes permiso para editar este traspaso';
    END IF;
    IF v_t.status <> 'borrador' THEN
      RAISE EXCEPTION 'Solo se puede editar un traspaso en borrador';
    END IF;
  ELSE
    v_empresa_id := NULLIF(p_traspaso->>'empresa_id', '')::uuid;
    IF v_empresa_id IS NULL THEN RAISE EXCEPTION 'La empresa del traspaso es obligatoria'; END IF;
    IF NOT (v_empresa_id = public.get_my_empresa_id() OR public.is_super_admin(v_actor)) THEN
      RAISE EXCEPTION 'No tienes permiso para crear traspasos en esta empresa';
    END IF;
  END IF;

  BEGIN
    v_tipo := COALESCE(NULLIF(p_traspaso->>'tipo', ''), 'almacen_almacen')::public.tipo_traspaso;
  EXCEPTION WHEN invalid_text_representation THEN
    RAISE EXCEPTION 'Tipo de traspaso inválido';
  END;
  v_alm_origen   := NULLIF(p_traspaso->>'almacen_origen_id', '')::uuid;
  v_alm_destino  := NULLIF(p_traspaso->>'almacen_destino_id', '')::uuid;
  v_vend_origen  := NULLIF(p_traspaso->>'vendedor_origen_id', '')::uuid;
  v_vend_destino := NULLIF(p_traspaso->>'vendedor_destino_id', '')::uuid;
  v_notas        := NULLIF(btrim(COALESCE(p_traspaso->>'notas', '')), '');

  -- Origen/destino según el tipo (los campos que no aplican se limpian).
  IF v_tipo = 'almacen_almacen' THEN
    v_vend_origen := NULL; v_vend_destino := NULL;
    IF v_alm_origen IS NULL OR v_alm_destino IS NULL THEN RAISE EXCEPTION 'Selecciona ambos almacenes'; END IF;
    IF v_alm_origen = v_alm_destino THEN RAISE EXCEPTION 'Los almacenes deben ser diferentes'; END IF;
  ELSIF v_tipo = 'almacen_ruta' THEN
    v_alm_destino := NULL; v_vend_origen := NULL;
    IF v_alm_origen IS NULL OR v_vend_destino IS NULL THEN RAISE EXCEPTION 'Selecciona almacén y ruta destino'; END IF;
  ELSE
    v_alm_origen := NULL; v_vend_destino := NULL;
    IF v_vend_origen IS NULL OR v_alm_destino IS NULL THEN RAISE EXCEPTION 'Selecciona ruta origen y almacén destino'; END IF;
  END IF;

  -- Multiempresa: todo debe ser de la misma empresa.
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[v_alm_origen, v_alm_destino]) x(id)
    WHERE x.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.almacenes a WHERE a.id = x.id AND a.empresa_id = v_empresa_id)
  ) THEN
    RAISE EXCEPTION 'Almacén inválido para esta empresa';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(ARRAY[v_vend_origen, v_vend_destino]) x(id)
    WHERE x.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = x.id AND p.empresa_id = v_empresa_id)
  ) THEN
    RAISE EXCEPTION 'Ruta (vendedor) inválida para esta empresa';
  END IF;

  -- Productos: forma, cantidades > 0, sin repetidos y de la empresa.
  CREATE TEMP TABLE IF NOT EXISTS _tra_lineas (producto_id uuid, cantidad numeric) ON COMMIT DROP;
  TRUNCATE _tra_lineas;
  BEGIN
    INSERT INTO _tra_lineas (producto_id, cantidad)
    SELECT NULLIF(e->>'producto_id', '')::uuid, (e->>'cantidad')::numeric
    FROM jsonb_array_elements(p_lineas) e;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'Hay un producto o cantidad inválidos';
  END;
  IF EXISTS (SELECT 1 FROM _tra_lineas WHERE producto_id IS NULL OR cantidad IS NULL OR cantidad <= 0) THEN
    RAISE EXCEPTION 'Cada producto debe tener una cantidad mayor a cero';
  END IF;
  IF (SELECT count(*) FROM _tra_lineas) <> (SELECT count(DISTINCT producto_id) FROM _tra_lineas) THEN
    RAISE EXCEPTION 'Hay productos repetidos en el traspaso';
  END IF;
  SELECT count(*) INTO v_malos FROM _tra_lineas l
  WHERE NOT EXISTS (SELECT 1 FROM public.productos p WHERE p.id = l.producto_id AND p.empresa_id = v_empresa_id);
  IF v_malos > 0 THEN RAISE EXCEPTION 'Producto inválido para esta empresa'; END IF;

  -- Encabezado.
  IF p_traspaso_id IS NULL THEN
    INSERT INTO public.traspasos (empresa_id, tipo, user_id, almacen_origen_id, almacen_destino_id,
                                  vendedor_origen_id, vendedor_destino_id, notas)
    VALUES (v_empresa_id, v_tipo, v_actor, v_alm_origen, v_alm_destino, v_vend_origen, v_vend_destino, v_notas)
    RETURNING * INTO v_t;
  ELSE
    UPDATE public.traspasos
       SET tipo = v_tipo, almacen_origen_id = v_alm_origen, almacen_destino_id = v_alm_destino,
           vendedor_origen_id = v_vend_origen, vendedor_destino_id = v_vend_destino, notas = v_notas
     WHERE id = v_t.id
    RETURNING * INTO v_t;
  END IF;

  -- Líneas: se conservan las que siguen (y sus lotes), se ajusta la cantidad,
  -- se agregan las nuevas y se quitan las que ya no están.
  DELETE FROM public.traspaso_lineas tl
   WHERE tl.traspaso_id = v_t.id
     AND NOT EXISTS (SELECT 1 FROM _tra_lineas l WHERE l.producto_id = tl.producto_id);
  UPDATE public.traspaso_lineas tl
     SET cantidad = l.cantidad
    FROM _tra_lineas l
   WHERE tl.traspaso_id = v_t.id AND tl.producto_id = l.producto_id AND tl.cantidad IS DISTINCT FROM l.cantidad;
  INSERT INTO public.traspaso_lineas (traspaso_id, producto_id, cantidad)
  SELECT v_t.id, l.producto_id, l.cantidad FROM _tra_lineas l
   WHERE NOT EXISTS (SELECT 1 FROM public.traspaso_lineas tl WHERE tl.traspaso_id = v_t.id AND tl.producto_id = l.producto_id);

  SELECT count(*) INTO v_n FROM public.traspaso_lineas WHERE traspaso_id = v_t.id;
  RETURN jsonb_build_object('id', v_t.id, 'folio', v_t.folio, 'lineas', v_n);
END;
$function$;

REVOKE ALL ON FUNCTION public.guardar_traspaso(uuid, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guardar_traspaso(uuid, jsonb, jsonb) TO authenticated, service_role;

-- 2) y 3): parches puntuales sobre las funciones vigentes (falla si no encuentra el punto).
DO $mig$
DECLARE v_def text; v_new text;
BEGIN
  v_def := pg_get_functiondef('public.confirmar_traspaso(uuid, uuid)'::regprocedure);
  v_new := replace(v_def,
    $a$  v_folio := COALESCE(v_traspaso.folio, '');$a$,
    $b$  v_folio := COALESCE(v_traspaso.folio, '');

  -- Un traspaso sin productos no se confirma (TRA-1828: se marcaba confirmado sin mover stock).
  IF NOT EXISTS (SELECT 1 FROM public.traspaso_lineas WHERE traspaso_id = p_traspaso_id AND cantidad > 0) THEN
    RAISE EXCEPTION 'El traspaso no tiene productos. Guárdalo con al menos un producto antes de confirmar.';
  END IF;$b$);
  IF v_new = v_def THEN RAISE EXCEPTION 'confirmar_traspaso: no se encontró el punto a parchar'; END IF;
  EXECUTE v_new;

  v_def := pg_get_functiondef('public.cancelar_traspaso(uuid, uuid)'::regprocedure);
  v_new := replace(v_def,
    $a$  IF v_traspaso.status = 'confirmado' THEN$a$,
    $b$  -- Solo se revierte lo que la confirmación de verdad movió (TRA-1828).
  IF v_traspaso.status = 'confirmado' AND EXISTS (
       SELECT 1 FROM movimientos_inventario
        WHERE referencia_tipo = 'traspaso' AND referencia_id = p_traspaso_id) THEN$b$);
  IF v_new = v_def THEN RAISE EXCEPTION 'cancelar_traspaso: no se encontró el punto a parchar'; END IF;
  EXECUTE v_new;
END
$mig$;
