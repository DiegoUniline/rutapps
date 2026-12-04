-- D-073 · Tareas comerciales R1 (Super Admin → «Mi día»)
-- Motor de tareas y seguimiento: reglas editables, tareas automáticas por disparador,
-- registro de actividad. Solo super admin (RPC SECURITY DEFINER validan is_super_admin).
-- Reaplicable: CREATE IF NOT EXISTS / CREATE OR REPLACE / ON CONFLICT.

-- ─────────────────────────── Tablas ───────────────────────────
CREATE TABLE IF NOT EXISTS public.crm_reglas (
  clave text PRIMARY KEY,
  nombre text NOT NULL,
  descripcion text,
  activa boolean NOT NULL DEFAULT true,
  prioridad integer NOT NULL DEFAULT 50 CHECK (prioridad BETWEEN 0 AND 100),
  plazo_minutos integer NOT NULL DEFAULT 60 CHECK (plazo_minutos BETWEEN 0 AND 43200),
  guion text,
  mensaje_whatsapp text,
  orden integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE TABLE IF NOT EXISTS public.crm_tareas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  regla_clave text REFERENCES public.crm_reglas(clave),
  dedupe_key text,
  titulo text NOT NULL CHECK (length(btrim(titulo)) > 0),
  detalle text,
  prioridad integer NOT NULL DEFAULT 50 CHECK (prioridad BETWEEN 0 AND 100),
  estado text NOT NULL DEFAULT 'pendiente'
    CHECK (estado IN ('pendiente', 'hecha', 'cancelada', 'resuelta_auto')),
  responsable_id uuid REFERENCES public.commission_people(id) ON DELETE SET NULL,
  vence_at timestamptz NOT NULL DEFAULT now(),
  origen text NOT NULL DEFAULT 'regla' CHECK (origen IN ('regla', 'manual', 'ai')),
  intentos integer NOT NULL DEFAULT 0 CHECK (intentos >= 0),
  resultado text,
  nota_cierre text,
  cerrada_at timestamptz,
  cerrada_por uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT crm_tareas_regla_dedupe UNIQUE (empresa_id, regla_clave, dedupe_key)
);
CREATE INDEX IF NOT EXISTS idx_crm_tareas_pendientes ON public.crm_tareas (vence_at) WHERE estado = 'pendiente';
CREATE INDEX IF NOT EXISTS idx_crm_tareas_empresa ON public.crm_tareas (empresa_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_tareas_cerradas ON public.crm_tareas (cerrada_at DESC) WHERE cerrada_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.crm_actividad (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tarea_id uuid REFERENCES public.crm_tareas(id) ON DELETE SET NULL,
  empresa_id uuid NOT NULL REFERENCES public.empresas(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('llamada', 'whatsapp', 'correo', 'nota', 'reprogramada', 'asignada', 'cerrada', 'cancelada', 'creada', 'sistema')),
  resultado text,
  nota text,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_crm_actividad_tarea ON public.crm_actividad (tarea_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_crm_actividad_empresa ON public.crm_actividad (empresa_id, created_at DESC);

ALTER TABLE public.crm_reglas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_tareas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.crm_actividad ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS crm_reglas_super_admin_select ON public.crm_reglas;
CREATE POLICY crm_reglas_super_admin_select ON public.crm_reglas FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS crm_tareas_super_admin_select ON public.crm_tareas;
CREATE POLICY crm_tareas_super_admin_select ON public.crm_tareas FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()));
DROP POLICY IF EXISTS crm_actividad_super_admin_select ON public.crm_actividad;
CREATE POLICY crm_actividad_super_admin_select ON public.crm_actividad FOR SELECT TO authenticated
  USING (public.is_super_admin(auth.uid()));

REVOKE ALL ON public.crm_reglas, public.crm_tareas, public.crm_actividad FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.crm_reglas, public.crm_tareas, public.crm_actividad FROM authenticated;
GRANT SELECT ON public.crm_reglas, public.crm_tareas, public.crm_actividad TO authenticated;
GRANT ALL ON public.crm_reglas, public.crm_tareas, public.crm_actividad TO service_role;

-- ─────────────────────────── Reglas iniciales ───────────────────────────
-- ON CONFLICT DO NOTHING: lo que el dueño edite en la pantalla no se pisa al reaplicar.
INSERT INTO public.crm_reglas (clave, nombre, descripcion, prioridad, plazo_minutos, orden, guion, mensaje_whatsapp) VALUES
('demo_nueva', 'Demo nueva: llamar ya',
 'Empresa creada en los últimos 3 días sin pago y sin contacto registrado.', 95, 15, 10,
 E'1. Preséntate: «Soy {asesor} de RutApp, vi que creaste tu demo».\n2. Pregunta cuántos vendedores y cuántos productos manejan.\n3. Ofrece: «No te preocupes por capturar, mándame tu lista de productos (Excel, foto o PDF) y nosotros la cargamos hoy».\n4. Agenda una demo de 20 min con sus datos ya cargados.',
 'Hola {empresa}, soy de RutApp. Vi que creaste tu demo. Si no tienes tiempo no te preocupes: mándame tu lista de productos (Excel, foto o PDF) y nosotros la cargamos por ti hoy mismo.'),
('demo_sin_productos', 'Demo sin productos: cargarlos por ellos',
 'Demo con más de 24 h y 0 productos. Se cierra sola cuando cargan productos.', 90, 120, 20,
 E'1. «Vi que aún no tienes productos, ¿te ayudo a cargarlos?»\n2. Pide la lista en cualquier formato (Excel, foto, PDF, lista de precios).\n3. Cárgala desde Super Admin y avísale cuando esté lista.',
 'Hola {empresa}, vi que tu demo de RutApp aún no tiene productos. Mándame tu lista o lista de precios (Excel, foto o PDF) y te la dejamos cargada hoy para que pruebes con tus datos reales.'),
('demo_rescate', 'Demo sin uso: llamada de rescate',
 'Demo de 3 a 30 días sin ventas y sin entrar en los últimos 2 días.', 75, 240, 30,
 E'1. Pregunta qué le impidió probar (tiempo, dudas, no le convenció).\n2. Ofrece una sesión de 20 min o cargar sus datos por él.\n3. Si no es momento, agenda fecha y márcalo en el resultado.',
 'Hola {empresa}, ¿pudiste probar RutApp? Si te falta tiempo, nosotros cargamos tus productos y clientes y te damos una demo de 20 minutos con tus datos.'),
('demo_por_vencer', 'Demo por vencer: ofrecer plan',
 'La prueba vence en los próximos 2 días y no ha pagado.', 85, 240, 40,
 E'1. Recuerda que la prueba vence pronto.\n2. Resume lo que ya configuró.\n3. Ofrece cupón de primer mes desde CRM recuperación → Oferta.',
 'Hola {empresa}, tu prueba de RutApp vence en 2 días. Te puedo dejar un descuento en tu primer mes para que no pierdas lo que ya configuraste. ¿Te lo activo?'),
('pago_bienvenida', 'Nuevo cliente: bienvenida y capacitación',
 'Primer pago registrado en los últimos 7 días.', 92, 1440, 50,
 E'1. Agradece y da la bienvenida.\n2. Agenda capacitación (oficina + vendedores en ruta).\n3. Confirma que productos, clientes y usuarios estén cargados; si no, cárgalos por ellos.',
 'Hola {empresa}, ¡bienvenido a RutApp! Quiero agendar tu capacitación y dejar todo listo para tus vendedores. ¿Qué día y hora te queda?'),
('pago_dia7', 'Cliente día 7: acompañamiento',
 'Han pasado 7 días del primer pago.', 70, 1440, 60,
 E'1. ¿Ya están vendiendo en ruta?\n2. Revisa dudas de inventario, cobranza y liquidación.\n3. Detecta usuarios que no usan la app.',
 'Hola {empresa}, ¿cómo va tu primera semana con RutApp? ¿Tus vendedores ya están vendiendo en ruta? Estoy para ayudarte.'),
('pago_dia30', 'Cliente día 30: revisión de uso',
 'Han pasado 30 días del primer pago.', 60, 2880, 70,
 E'1. Revisa uso (ventas, usuarios activos).\n2. Pregunta qué le falta.\n3. Pide recomendación o referido si está contento.',
 'Hola {empresa}, ya cumples un mes con RutApp. ¿Qué te ha funcionado y qué te falta? Me gustaría ayudarte a sacarle más provecho.'),
('tarjeta_rechazada', 'Pago rechazado: llamar hoy',
 'Suscripción con pago vencido o rechazado. Se cierra sola cuando vuelve a activa.', 98, 240, 80,
 E'1. Avisa que el cobro no pasó (sin culpar).\n2. Ofrece actualizar tarjeta o pagar por transferencia.\n3. Confirma la fecha de pago.',
 'Hola {empresa}, el cobro de tu suscripción de RutApp no se pudo realizar. Para que tus vendedores no se queden sin sistema, ¿te ayudo a actualizar la tarjeta o prefieres transferencia?'),
('cliente_riesgo', 'Cliente en riesgo: sin ventas 7 días',
 'Cliente que paga y no registró ventas en los últimos 7 días.', 80, 1440, 90,
 E'1. Pregunta si hubo algún problema con la app.\n2. Ofrece capacitación o soporte en vivo.\n3. Registra el motivo en el resultado.',
 'Hola {empresa}, vimos que esta semana no se registraron ventas en RutApp. ¿Todo bien? Si hay algo que no funciona como esperas, lo resolvemos hoy.'),
('cancelacion', 'Solicitud de cancelación: retención',
 'Solicitud de cancelación registrada en los últimos 30 días.', 97, 120, 100,
 E'1. Escucha el motivo sin discutir.\n2. Ofrece solución concreta (capacitación, descuento, pausa).\n3. Registra el resultado.',
 'Hola {empresa}, vi tu solicitud de cancelación en RutApp. Antes de cerrarla, ¿me das 5 minutos para entender qué pasó? Quizá lo podemos resolver.')
ON CONFLICT (clave) DO NOTHING;

-- ─────────────────────────── Motor ───────────────────────────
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
  WHERE h.sub_status IN ('past_due', 'pendiente_pago', 'suspended')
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

-- ─────────────────────────── Lectura ───────────────────────────
CREATE OR REPLACE FUNCTION public.fn_crm_tareas_panel(
  p_estado text DEFAULT 'pendiente',
  p_limit integer DEFAULT 400
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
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
            'ultima_actividad', (
              SELECT jsonb_build_object('tipo', a.tipo, 'resultado', a.resultado, 'nota', a.nota, 'created_at', a.created_at)
              FROM public.crm_actividad a WHERE a.tarea_id = t.id ORDER BY a.created_at DESC LIMIT 1
            )
          ) AS j
        FROM public.crm_tareas t
        JOIN public.empresas e ON e.id = t.empresa_id
        LEFT JOIN public.commission_people p ON p.id = t.responsable_id
        WHERE (p_estado = 'pendiente' AND t.estado = 'pendiente')
           OR (p_estado = 'cerradas' AND t.estado <> 'pendiente' AND t.cerrada_at >= now() - interval '30 days')
        ORDER BY (t.estado = 'pendiente' AND t.vence_at < now()) DESC, t.prioridad DESC, t.vence_at, COALESCE(t.cerrada_at, t.created_at) DESC
        LIMIT v_limit
      ) x
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_crm_tarea_historial(p_tarea_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', a.id, 'tipo', a.tipo, 'resultado', a.resultado, 'nota', a.nota,
      'created_at', a.created_at, 'autor', COALESCE(u.email, 'Sistema')) ORDER BY a.created_at DESC)
    FROM public.crm_actividad a
    JOIN public.crm_tareas t ON t.id = p_tarea_id
    LEFT JOIN auth.users u ON u.id = a.created_by
    WHERE a.empresa_id = t.empresa_id
  ), '[]'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_crm_buscar_empresas(p_q text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(COALESCE(p_q, ''))) < 2 THEN RETURN '[]'::jsonb; END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object('id', x.id, 'nombre', x.nombre, 'telefono', x.telefono, 'email', x.email))
    FROM (
      SELECT e.id, e.nombre, e.telefono, e.email FROM public.empresas e
      WHERE e.nombre ILIKE '%' || btrim(p_q) || '%' OR e.email ILIKE '%' || btrim(p_q) || '%' OR e.telefono ILIKE '%' || btrim(p_q) || '%'
      ORDER BY e.created_at DESC LIMIT 15
    ) x
  ), '[]'::jsonb);
END;
$$;

-- ─────────────────────────── Escritura ───────────────────────────
-- p_accion: contacto (llamada/whatsapp/correo sin cerrar) · nota · hecha · reprogramar · cancelar
CREATE OR REPLACE FUNCTION public.fn_crm_tarea_registrar(
  p_tarea_id uuid,
  p_accion text,
  p_canal text DEFAULT NULL,
  p_resultado text DEFAULT NULL,
  p_nota text DEFAULT NULL,
  p_vence_at timestamptz DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  t public.crm_tareas%ROWTYPE;
  v_tipo text;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.crm_tareas WHERE id = p_tarea_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tarea no encontrada' USING ERRCODE = 'P0002'; END IF;
  IF p_accion NOT IN ('contacto', 'nota', 'hecha', 'reprogramar', 'cancelar') THEN
    RAISE EXCEPTION 'Acción inválida' USING ERRCODE = '22023';
  END IF;
  IF t.estado <> 'pendiente' AND p_accion <> 'nota' THEN
    RAISE EXCEPTION 'La tarea ya está cerrada' USING ERRCODE = '22023';
  END IF;
  IF p_canal IS NOT NULL AND p_canal NOT IN ('llamada', 'whatsapp', 'correo') THEN
    RAISE EXCEPTION 'Canal inválido' USING ERRCODE = '22023';
  END IF;

  IF p_accion = 'contacto' THEN
    IF p_canal IS NULL THEN RAISE EXCEPTION 'Falta el canal' USING ERRCODE = '22023'; END IF;
    v_tipo := p_canal;
    UPDATE public.crm_tareas SET intentos = intentos + 1, updated_at = now() WHERE id = t.id;
  ELSIF p_accion = 'nota' THEN
    IF length(btrim(COALESCE(p_nota, ''))) = 0 THEN RAISE EXCEPTION 'Escribe la nota' USING ERRCODE = '22023'; END IF;
    v_tipo := 'nota';
  ELSIF p_accion = 'hecha' THEN
    IF length(btrim(COALESCE(p_resultado, ''))) = 0 THEN RAISE EXCEPTION 'Indica el resultado' USING ERRCODE = '22023'; END IF;
    v_tipo := 'cerrada';
    UPDATE public.crm_tareas SET estado = 'hecha', resultado = btrim(p_resultado), nota_cierre = NULLIF(btrim(COALESCE(p_nota, '')), ''),
      intentos = intentos + CASE WHEN p_canal IS NULL THEN 0 ELSE 1 END,
      cerrada_at = now(), cerrada_por = auth.uid(), updated_at = now()
    WHERE id = t.id;
  ELSIF p_accion = 'reprogramar' THEN
    IF p_vence_at IS NULL OR p_vence_at <= now() THEN RAISE EXCEPTION 'Elige una fecha futura' USING ERRCODE = '22023'; END IF;
    v_tipo := 'reprogramada';
    UPDATE public.crm_tareas SET vence_at = p_vence_at,
      intentos = intentos + CASE WHEN p_canal IS NULL THEN 0 ELSE 1 END, updated_at = now()
    WHERE id = t.id;
  ELSE
    IF length(btrim(COALESCE(p_nota, ''))) = 0 THEN RAISE EXCEPTION 'Indica el motivo' USING ERRCODE = '22023'; END IF;
    v_tipo := 'cancelada';
    UPDATE public.crm_tareas SET estado = 'cancelada', nota_cierre = btrim(p_nota),
      cerrada_at = now(), cerrada_por = auth.uid(), updated_at = now()
    WHERE id = t.id;
  END IF;

  INSERT INTO public.crm_actividad (tarea_id, empresa_id, tipo, resultado, nota)
  VALUES (t.id, t.empresa_id, v_tipo,
    CASE WHEN p_accion = 'reprogramar' THEN concat_ws(' · ', NULLIF(btrim(COALESCE(p_resultado, '')), ''), 'Para ' || to_char(p_vence_at AT TIME ZONE 'America/Mexico_City', 'DD/MM HH24:MI'))
         ELSE NULLIF(btrim(COALESCE(p_resultado, '')), '') END,
    NULLIF(btrim(COALESCE(p_nota, '')), ''));

  -- Contacto real → se refleja en el CRM de demos (último contacto e intentos)
  IF p_canal IS NOT NULL THEN
    INSERT INTO public.admin_trial_crm_leads (empresa_id, stage, last_contact_at, contact_attempts, created_by, updated_by)
    VALUES (t.empresa_id, 'por_contactar', now(), 1, auth.uid(), auth.uid())
    ON CONFLICT (empresa_id) DO UPDATE SET
      stage = CASE WHEN admin_trial_crm_leads.stage = 'sin_contactar' THEN 'por_contactar' ELSE admin_trial_crm_leads.stage END,
      last_contact_at = now(),
      contact_attempts = admin_trial_crm_leads.contact_attempts + 1,
      updated_by = auth.uid();
    INSERT INTO public.admin_trial_crm_activities (empresa_id, activity_type, outcome, note, created_by)
    VALUES (t.empresa_id, CASE p_canal WHEN 'llamada' THEN 'call' WHEN 'whatsapp' THEN 'whatsapp' ELSE 'email' END,
      COALESCE(NULLIF(btrim(COALESCE(p_resultado, '')), ''), 'Contacto desde Mi día'), NULLIF(btrim(COALESCE(p_nota, '')), ''), auth.uid());
  END IF;

  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_crm_tarea_asignar(p_tarea_id uuid, p_responsable_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_empresa uuid;
  v_nombre text;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  IF p_responsable_id IS NOT NULL THEN
    SELECT name INTO v_nombre FROM public.commission_people WHERE id = p_responsable_id AND is_active AND person_type = 'internal';
    IF NOT FOUND THEN RAISE EXCEPTION 'Responsable inválido' USING ERRCODE = '22023'; END IF;
  END IF;
  UPDATE public.crm_tareas SET responsable_id = p_responsable_id, updated_at = now()
  WHERE id = p_tarea_id AND estado = 'pendiente'
  RETURNING empresa_id INTO v_empresa;
  IF v_empresa IS NULL THEN RAISE EXCEPTION 'Tarea no encontrada o cerrada' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.crm_actividad (tarea_id, empresa_id, tipo, resultado)
  VALUES (p_tarea_id, v_empresa, 'asignada', COALESCE(v_nombre, 'Sin asignar'));
  RETURN jsonb_build_object('ok', true);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_crm_tarea_crear(
  p_empresa_id uuid,
  p_titulo text,
  p_detalle text DEFAULT NULL,
  p_vence_at timestamptz DEFAULT NULL,
  p_prioridad integer DEFAULT 60,
  p_responsable_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(COALESCE(p_titulo, ''))) = 0 THEN RAISE EXCEPTION 'Escribe el título' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.empresas WHERE id = p_empresa_id) THEN
    RAISE EXCEPTION 'Empresa no encontrada' USING ERRCODE = 'P0002';
  END IF;
  IF p_responsable_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.commission_people WHERE id = p_responsable_id AND is_active AND person_type = 'internal'
  ) THEN
    RAISE EXCEPTION 'Responsable inválido' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.crm_tareas (empresa_id, titulo, detalle, prioridad, vence_at, responsable_id, origen)
  VALUES (p_empresa_id, btrim(p_titulo), NULLIF(btrim(COALESCE(p_detalle, '')), ''),
    LEAST(GREATEST(COALESCE(p_prioridad, 60), 0), 100), COALESCE(p_vence_at, now()), p_responsable_id, 'manual')
  RETURNING id INTO v_id;
  INSERT INTO public.crm_actividad (tarea_id, empresa_id, tipo, resultado) VALUES (v_id, p_empresa_id, 'creada', 'Tarea manual');
  RETURN jsonb_build_object('ok', true, 'id', v_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_crm_regla_guardar(
  p_clave text,
  p_activa boolean,
  p_prioridad integer,
  p_plazo_minutos integer,
  p_guion text,
  p_mensaje_whatsapp text
)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $$
BEGIN
  IF NOT public.is_super_admin(auth.uid()) THEN
    RAISE EXCEPTION 'Acceso denegado' USING ERRCODE = '42501';
  END IF;
  UPDATE public.crm_reglas SET
    activa = COALESCE(p_activa, activa),
    prioridad = LEAST(GREATEST(COALESCE(p_prioridad, prioridad), 0), 100),
    plazo_minutos = LEAST(GREATEST(COALESCE(p_plazo_minutos, plazo_minutos), 0), 43200),
    guion = NULLIF(btrim(COALESCE(p_guion, '')), ''),
    mensaje_whatsapp = NULLIF(btrim(COALESCE(p_mensaje_whatsapp, '')), ''),
    updated_at = now(), updated_by = auth.uid()
  WHERE clave = p_clave;
  IF NOT FOUND THEN RAISE EXCEPTION 'Regla no encontrada' USING ERRCODE = 'P0002'; END IF;
  RETURN jsonb_build_object('ok', true);
END;
$$;

-- Permisos de funciones: solo usuarios autenticados (cada RPC valida super admin); generar también cron.
DO $grants$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.fn_crm_tareas_generar()',
    'public.fn_crm_tareas_panel(text, integer)',
    'public.fn_crm_tarea_historial(uuid)',
    'public.fn_crm_buscar_empresas(text)',
    'public.fn_crm_tarea_registrar(uuid, text, text, text, text, timestamptz)',
    'public.fn_crm_tarea_asignar(uuid, uuid)',
    'public.fn_crm_tarea_crear(uuid, text, text, timestamptz, integer, uuid)',
    'public.fn_crm_regla_guardar(text, boolean, integer, integer, text, text)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END
$grants$;

-- Cron cada 5 min (minuto no redondo). Sin pg_cron (local) se omite.
DO $cron$
BEGIN
  IF to_regprocedure('cron.schedule(text,text,text)') IS NULL THEN
    RAISE NOTICE 'D-073: pg_cron no disponible; cron omitido';
    RETURN;
  END IF;
  PERFORM cron.schedule('crm-tareas-generar', '2-59/5 * * * *', $cmd$select public.fn_crm_tareas_generar();$cmd$);
END
$cron$;
