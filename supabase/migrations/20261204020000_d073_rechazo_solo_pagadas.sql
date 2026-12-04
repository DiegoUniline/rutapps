-- D-073 · Corrección: «Pago rechazado» solo para empresas que ya pagaron alguna vez.
-- En producción 162 de 176 tareas eran demos vencidas nunca pagadas (status 'suspended').
-- Se cancelan esas tareas (no se borran) y la regla exige al menos una factura pagada.

CREATE OR REPLACE FUNCTION public.fn_crm_tareas_generar()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $$
DECLARE
  v_creadas integer := 0;
  v_resueltas integer := 0;
  v_n integer;
BEGIN
  -- Usuario: solo super admin. Cron (sin JWT) corre como postgres.
  IF auth.uid() IS NOT NULL AND NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  IF auth.uid() IS NULL AND current_user NOT IN ('postgres', 'supabase_admin', 'service_role') THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;

  CREATE TEMP TABLE IF NOT EXISTS _crm_hechos (
    empresa_id uuid PRIMARY KEY,
    nombre text,
    created_at timestamptz,
    sub_status text,
    trial_ends_at timestamptz,
    pagadas integer,
    primer_pago timestamptz,
    tiene_productos boolean,
    ultimo_acceso timestamptz,
    contactada boolean,
    responsable uuid
  ) ON COMMIT DROP;
  TRUNCATE _crm_hechos;

  INSERT INTO _crm_hechos
  SELECT e.id, e.nombre, e.created_at,
    COALESCE(sub.status, 'sin_suscripcion'),
    sub.trial_ends_at,
    COALESCE(f.pagadas, 0),
    f.primer_pago,
    EXISTS (SELECT 1 FROM public.productos p WHERE p.empresa_id = e.id),
    (SELECT MAX(u.last_sign_in_at) FROM public.profiles pr JOIN auth.users u ON u.id = pr.user_id WHERE pr.empresa_id = e.id),
    (l.last_contact_at IS NOT NULL OR COALESCE(l.contact_attempts, 0) > 0),
    l.assigned_to
  FROM public.empresas e
  LEFT JOIN LATERAL (
    SELECT s.status, s.trial_ends_at FROM public.subscriptions s
    WHERE s.empresa_id = e.id ORDER BY s.updated_at DESC, s.created_at DESC LIMIT 1
  ) sub ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::integer AS pagadas, MIN(COALESCE(x.fecha_pago, x.fecha_emision)) AS primer_pago
    FROM public.facturas x
    WHERE x.empresa_id = e.id AND lower(COALESCE(x.estado, '')) = 'pagada' AND COALESCE(x.total, 0) > 0
  ) f ON true
  LEFT JOIN public.admin_trial_crm_leads l ON l.empresa_id = e.id
  WHERE COALESCE(e.is_partner_sandbox, false) = false
    AND (
      e.created_at >= now() - interval '35 days'
      OR f.primer_pago >= now() - interval '40 days'
      OR sub.status IN ('active', 'past_due', 'pendiente_pago', 'suspended')
      OR EXISTS (SELECT 1 FROM public.cancellation_requests c WHERE c.empresa_id = e.id AND c.created_at >= now() - interval '30 days')
    );

  -- Demo = sin factura pagada y sin suscripción pagada.
  -- 1. Demo nueva sin contacto
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, 'unico', r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    h.created_at + make_interval(mins => r.plazo_minutos), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'demo_nueva' AND r.activa
  WHERE h.pagadas = 0 AND h.sub_status NOT IN ('active', 'past_due')
    AND h.created_at >= now() - interval '3 days' AND NOT h.contactada
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 2. Demo con 24 h y sin productos
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, 'unico', r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    GREATEST(now(), h.created_at + interval '24 hours') + make_interval(mins => r.plazo_minutos), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'demo_sin_productos' AND r.activa
  WHERE h.pagadas = 0 AND h.sub_status NOT IN ('active', 'past_due')
    AND h.created_at <= now() - interval '24 hours' AND h.created_at >= now() - interval '30 days'
    AND NOT h.tiene_productos
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 3. Demo sin uso (3–30 días, sin ventas válidas, sin entrar en 2 días)
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, 'unico', r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    now() + make_interval(mins => r.plazo_minutos), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'demo_rescate' AND r.activa
  WHERE h.pagadas = 0 AND h.sub_status NOT IN ('active', 'past_due')
    AND h.created_at <= now() - interval '3 days' AND h.created_at >= now() - interval '30 days'
    AND (h.ultimo_acceso IS NULL OR h.ultimo_acceso < now() - interval '2 days')
    AND NOT EXISTS (
      SELECT 1 FROM public.ventas v
      WHERE v.empresa_id = h.empresa_id AND COALESCE(v.es_saldo_inicial, false) = false
        AND v.status::text NOT IN ('borrador', 'cancelado')
    )
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 4. Demo por vencer (≤ 2 días)
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, to_char(h.trial_ends_at, 'YYYY-MM-DD'), r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    LEAST(h.trial_ends_at, now() + make_interval(mins => r.plazo_minutos)), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'demo_por_vencer' AND r.activa
  WHERE h.pagadas = 0 AND h.sub_status = 'trial'
    AND h.trial_ends_at > now() AND h.trial_ends_at <= now() + interval '2 days'
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 5. Primer pago: bienvenida (≤ 7 días), día 7 (7–10 días), día 30 (30–35 días)
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, 'unico', r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    CASE r.clave
      WHEN 'pago_bienvenida' THEN h.primer_pago
      WHEN 'pago_dia7' THEN h.primer_pago + interval '7 days'
      ELSE h.primer_pago + interval '30 days'
    END + make_interval(mins => r.plazo_minutos),
    h.responsable, 'regla', NULL
  FROM _crm_hechos h
  JOIN public.crm_reglas r ON r.activa AND r.clave IN ('pago_bienvenida', 'pago_dia7', 'pago_dia30')
  WHERE h.primer_pago IS NOT NULL
    AND (
      (r.clave = 'pago_bienvenida' AND h.primer_pago >= now() - interval '7 days')
      OR (r.clave = 'pago_dia7' AND h.primer_pago BETWEEN now() - interval '10 days' AND now() - interval '7 days')
      OR (r.clave = 'pago_dia30' AND h.primer_pago BETWEEN now() - interval '35 days' AND now() - interval '30 days')
    )
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 6. Pago rechazado / vencido (una por mes)
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, to_char(now() AT TIME ZONE 'America/Mexico_City', 'YYYY-MM'), r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    now() + make_interval(mins => r.plazo_minutos), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'tarjeta_rechazada' AND r.activa
  WHERE h.pagadas > 0 AND h.sub_status IN ('past_due', 'pendiente_pago', 'suspended')
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 7. Cliente activo sin ventas en 7 días (una por semana)
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, to_char(now() AT TIME ZONE 'America/Mexico_City', 'IYYY-IW'), r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    now() + make_interval(mins => r.plazo_minutos), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'cliente_riesgo' AND r.activa
  WHERE h.sub_status = 'active' AND h.pagadas > 0
    AND h.primer_pago < now() - interval '14 days'
    AND NOT EXISTS (
      SELECT 1 FROM public.ventas v
      WHERE v.empresa_id = h.empresa_id AND v.created_at >= now() - interval '7 days'
    )
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- 8. Solicitud de cancelación (una por solicitud)
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT c.empresa_id, r.clave, c.id::text, r.nombre || ' · ' || e.nombre,
    concat_ws(' · ', NULLIF(c.reason, ''), NULLIF(c.reason_detail, '')), r.prioridad,
    c.created_at + make_interval(mins => r.plazo_minutos), l.assigned_to, 'regla', NULL
  FROM public.cancellation_requests c
  JOIN public.empresas e ON e.id = c.empresa_id
  JOIN public.crm_reglas r ON r.clave = 'cancelacion' AND r.activa
  LEFT JOIN public.admin_trial_crm_leads l ON l.empresa_id = c.empresa_id
  WHERE c.created_at >= now() - interval '30 days' AND COALESCE(e.is_partner_sandbox, false) = false
  ON CONFLICT ON CONSTRAINT crm_tareas_regla_dedupe DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT; v_creadas := v_creadas + v_n;

  -- Cierre automático cuando la condición ya no aplica
  WITH cerradas AS (
    UPDATE public.crm_tareas t SET estado = 'resuelta_auto', cerrada_at = now(), updated_at = now(),
      resultado = CASE
        WHEN t.regla_clave = 'tarjeta_rechazada' THEN 'Suscripción activa de nuevo'
        WHEN h.pagadas > 0 THEN 'La demo ya pagó'
        ELSE 'Ya cargó productos'
      END
    FROM _crm_hechos h
    WHERE h.empresa_id = t.empresa_id AND t.estado = 'pendiente'
      AND (
        (t.regla_clave IN ('demo_nueva', 'demo_sin_productos', 'demo_rescate', 'demo_por_vencer') AND h.pagadas > 0)
        OR (t.regla_clave = 'demo_sin_productos' AND h.tiene_productos)
        OR (t.regla_clave = 'tarjeta_rechazada' AND h.sub_status = 'active')
      )
    RETURNING t.id, t.empresa_id, t.resultado
  )
  INSERT INTO public.crm_actividad (tarea_id, empresa_id, tipo, resultado, created_by)
  SELECT id, empresa_id, 'sistema', resultado, NULL FROM cerradas;
  GET DIAGNOSTICS v_resueltas = ROW_COUNT;

  RETURN jsonb_build_object('creadas', v_creadas, 'resueltas_auto', v_resueltas, 'at', now());
END;
$$;


UPDATE public.crm_tareas t
SET estado = 'cancelada', cerrada_at = now(), updated_at = now(),
    nota_cierre = 'Demo vencida sin pagos: no es pago rechazado (corrección D-073)'
WHERE t.regla_clave = 'tarjeta_rechazada' AND t.estado = 'pendiente'
  AND NOT EXISTS (
    SELECT 1 FROM public.facturas f
    WHERE f.empresa_id = t.empresa_id AND lower(COALESCE(f.estado, '')) = 'pagada' AND COALESCE(f.total, 0) > 0
  );
