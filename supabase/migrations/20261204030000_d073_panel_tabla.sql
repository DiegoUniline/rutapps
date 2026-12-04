-- D-073 · «Mi día» en tabla: el panel trae datos de cada empresa (alta, demo, licencia,
-- último acceso, usuarios, productos, clientes, ventas 30 d, última venta, pagos). Solo lectura.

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
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) ORDER BY p.name)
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
