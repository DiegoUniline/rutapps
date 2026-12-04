-- D-073 · «Mi día» por grupos (mockup aprobado 2026-12-04):
-- regla nueva «Por cobrar» (demo vencida en los últimos 60 días, sin pagos ni ventas);
-- el panel devuelve el correo del responsable para el filtro «Mías».

INSERT INTO public.crm_reglas (clave, nombre, descripcion, prioridad, plazo_minutos, orden, guion, mensaje_whatsapp) VALUES
('demo_por_cobrar', 'Demo vencida: ¿quiere contratar?',
 'La demo venció en los últimos 60 días, nunca vendió ni pagó.', 70, 1440, 45,
 E'1. Pregunta si pudo probar y qué le faltó.\n2. Ofrece cargar sus productos y reactivar la demo unos días.\n3. Si le interesa, ofrece cupón de primer mes.',
 'Hola {empresa}, tu demo de RutApp terminó. Si no tuviste tiempo de probarla, nosotros cargamos tus productos y te la reactivamos unos días. ¿Te interesa?')
ON CONFLICT (clave) DO NOTHING;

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
      OR sub.trial_ends_at >= now() - interval '60 days'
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

  -- 4b. Demo vencida (≤ 60 días) que nunca vendió ni pagó: llamar para ver si contrata
  INSERT INTO public.crm_tareas (empresa_id, regla_clave, dedupe_key, titulo, detalle, prioridad, vence_at, responsable_id, origen, created_by)
  SELECT h.empresa_id, r.clave, to_char(h.trial_ends_at, 'YYYY-MM-DD'), r.nombre || ' · ' || h.nombre, r.descripcion, r.prioridad,
    now() + make_interval(mins => r.plazo_minutos), h.responsable, 'regla', NULL
  FROM _crm_hechos h JOIN public.crm_reglas r ON r.clave = 'demo_por_cobrar' AND r.activa
  WHERE h.pagadas = 0 AND h.trial_ends_at < now() AND h.trial_ends_at >= now() - interval '60 days'
    AND h.sub_status IN ('trial', 'suspended', 'cancelled')
    AND NOT EXISTS (
      SELECT 1 FROM public.ventas v
      WHERE v.empresa_id = h.empresa_id AND COALESCE(v.es_saldo_inicial, false) = false
        AND v.status::text NOT IN ('borrador', 'cancelado')
    )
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
        (t.regla_clave IN ('demo_nueva', 'demo_sin_productos', 'demo_rescate', 'demo_por_vencer', 'demo_por_cobrar') AND h.pagadas > 0)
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

CREATE OR REPLACE FUNCTION public.fn_crm_tareas_panel(
  p_estado text DEFAULT 'pendiente',
  p_limit integer DEFAULT 400
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public', 'auth'
AS $$
DECLARE
  v_inicio_dia timestamptz := date_trunc('day', now() AT TIME ZONE 'America/Mexico_City') AT TIME ZONE 'America/Mexico_City';
  v_limit integer := LEAST(GREATEST(COALESCE(p_limit, 400), 1), 1000);
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'generated_at', now(),
    'metricas', jsonb_build_object(
      'pendientes', (SELECT COUNT(*) FROM public.crm_tareas WHERE estado = 'pendiente'),
      'vencidas', (SELECT COUNT(*) FROM public.crm_tareas WHERE estado = 'pendiente' AND vence_at < now()),
      'para_hoy', (SELECT COUNT(*) FROM public.crm_tareas WHERE estado = 'pendiente' AND vence_at < v_inicio_dia + interval '1 day'),
      'hechas_hoy', (SELECT COUNT(*) FROM public.crm_tareas WHERE estado = 'hecha' AND cerrada_at >= v_inicio_dia),
      'sin_asignar', (SELECT COUNT(*) FROM public.crm_tareas WHERE estado = 'pendiente' AND responsable_id IS NULL)
    ),
    'responsables', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'email', lower(p.email)) ORDER BY p.name)
      FROM public.commission_people p WHERE p.is_active AND p.person_type = 'internal'
    ), '[]'::jsonb),
    'reglas', COALESCE((
      SELECT jsonb_agg(to_jsonb(r) ORDER BY r.orden, r.clave) FROM public.crm_reglas r
    ), '[]'::jsonb),
    'tareas', COALESCE((
      SELECT jsonb_agg(x.j ORDER BY x.vencida DESC, x.prioridad DESC, x.vence_at)
      FROM (
        SELECT
          (t.estado = 'pendiente' AND t.vence_at < now()) AS vencida,
          t.prioridad, t.vence_at,
          jsonb_build_object(
            'id', t.id, 'empresa_id', t.empresa_id, 'regla_clave', t.regla_clave,
            'titulo', t.titulo, 'detalle', t.detalle, 'prioridad', t.prioridad,
            'estado', t.estado, 'vence_at', t.vence_at, 'origen', t.origen,
            'intentos', t.intentos, 'resultado', t.resultado, 'nota_cierre', t.nota_cierre,
            'cerrada_at', t.cerrada_at, 'created_at', t.created_at,
            'responsable_id', t.responsable_id, 'responsable_nombre', p.name,
            'empresa_nombre', e.nombre, 'telefono', e.telefono, 'lada', e.lada, 'email', e.email,
            'licencia', e.licencia,
            'empresa_alta', e.created_at,
            'suscripcion_estado', COALESCE(s.status, 'sin_suscripcion'),
            'demo_fin', s.trial_ends_at,
            'periodo_fin', COALESCE(s.fecha_vencimiento::timestamptz, s.current_period_end::timestamptz),
            'acceso_bloqueado', COALESCE(s.acceso_bloqueado, false),
            'ultimo_acceso', (SELECT MAX(u.last_sign_in_at) FROM public.profiles pr JOIN auth.users u ON u.id = pr.user_id WHERE pr.empresa_id = e.id),
            'usuarios', (SELECT COUNT(*) FROM public.profiles pr WHERE pr.empresa_id = e.id),
            'productos', (SELECT COUNT(*) FROM public.productos p2 WHERE p2.empresa_id = e.id),
            'clientes', (SELECT COUNT(*) FROM public.clientes c2 WHERE c2.empresa_id = e.id),
            'ventas_30d', (SELECT COUNT(*) FROM public.ventas v WHERE v.empresa_id = e.id AND v.created_at >= now() - interval '30 days'
                             AND COALESCE(v.es_saldo_inicial, false) = false AND v.status::text NOT IN ('borrador', 'cancelado')),
            'ultima_venta', (SELECT MAX(v.created_at) FROM public.ventas v WHERE v.empresa_id = e.id),
            'pagos', (SELECT COUNT(*) FROM public.facturas f WHERE f.empresa_id = e.id AND lower(COALESCE(f.estado, '')) = 'pagada' AND COALESCE(f.total, 0) > 0),
            'ultima_actividad', (
              SELECT jsonb_build_object('tipo', a.tipo, 'resultado', a.resultado, 'nota', a.nota, 'created_at', a.created_at)
              FROM public.crm_actividad a WHERE a.tarea_id = t.id ORDER BY a.created_at DESC LIMIT 1
            )
          ) AS j
        FROM public.crm_tareas t
        JOIN public.empresas e ON e.id = t.empresa_id
        LEFT JOIN public.commission_people p ON p.id = t.responsable_id
        LEFT JOIN LATERAL (
          SELECT s1.status, s1.trial_ends_at, s1.fecha_vencimiento, s1.current_period_end, s1.acceso_bloqueado
          FROM public.subscriptions s1 WHERE s1.empresa_id = e.id
          ORDER BY s1.updated_at DESC, s1.created_at DESC LIMIT 1
        ) s ON true
        WHERE (p_estado = 'pendiente' AND t.estado = 'pendiente')
           OR (p_estado = 'cerradas' AND t.estado <> 'pendiente' AND t.cerrada_at >= now() - interval '30 days')
        ORDER BY (t.estado = 'pendiente' AND t.vence_at < now()) DESC, t.prioridad DESC, t.vence_at, COALESCE(t.cerrada_at, t.created_at) DESC
        LIMIT v_limit
      ) x
    ), '[]'::jsonb)
  );
END;
$$;
