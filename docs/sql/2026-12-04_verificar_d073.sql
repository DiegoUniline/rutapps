-- D-073 · Verificación de tareas comerciales (R1). Termina en RAISE: no deja datos.
-- Correr como postgres contra una BD con la migración 20261204010000 aplicada.
DO $t$
DECLARE
  v_admin uuid := gen_random_uuid();
  v_otro uuid := gen_random_uuid();
  a uuid; b uuid; c uuid; d uuid; e uuid; f uuid; g uuid; h uuid; i uuid; j uuid;
  v_res jsonb; v_n integer; v_ok integer := 0; v_tarea uuid;
BEGIN
  -- Sin disparar el alta automática de perfil/empresa de auth.users
  PERFORM set_config('session_replication_role', 'replica', true);
  INSERT INTO auth.users (id, email) VALUES (v_admin, 'admin@t.test'), (v_otro, 'otro@t.test');
  PERFORM set_config('session_replication_role', 'origin', true);
  INSERT INTO public.super_admins (user_id, email) VALUES (v_admin, 'admin@t.test');

  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-A nueva', '9990000001', 'a@t', now() - interval '1 hour') RETURNING id INTO a;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-B sin prod', '9990000002', 'b@t', now() - interval '2 days') RETURNING id INTO b;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-C rescate', '9990000003', 'c@t', now() - interval '5 days') RETURNING id INTO c;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-D vence', '9990000004', 'd@t', now() - interval '13 days') RETURNING id INTO d;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-E pagó', '9990000005', 'e@t', now() - interval '10 days') RETURNING id INTO e;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-F rechazo', '9990000006', 'f@t', now() - interval '200 days') RETURNING id INTO f;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-G riesgo', '9990000007', 'g@t', now() - interval '200 days') RETURNING id INTO g;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-H cancela', '9990000008', 'h@t', now() - interval '200 days') RETURNING id INTO h;

  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-I vencida', '9990000009', 'i@t', now() - interval '40 days') RETURNING id INTO i;
  INSERT INTO public.empresas (nombre, telefono, email, created_at) VALUES ('T-J suspendida sin pago', '9990000010', 'j@t', now() - interval '40 days') RETURNING id INTO j;
  -- El alta de empresa crea su suscripción trial: se ajusta esa misma.
  UPDATE public.subscriptions SET trial_ends_at = now() + interval '1 day' WHERE empresa_id = d;
  UPDATE public.subscriptions SET status = 'active' WHERE empresa_id IN (e, g);
  UPDATE public.subscriptions SET status = 'past_due' WHERE empresa_id = f;
  UPDATE public.subscriptions SET status = 'suspended', trial_ends_at = now() - interval '20 days' WHERE empresa_id IN (i, j);
  INSERT INTO public.facturas (empresa_id, periodo_inicio, periodo_fin, total, estado, fecha_pago)
  VALUES (e, current_date, current_date + 30, 500, 'pagada', now() - interval '2 days'),
         (g, current_date - 60, current_date - 30, 500, 'pagada', now() - interval '60 days'),
         (f, current_date - 60, current_date - 30, 500, 'pagada', now() - interval '60 days');
  INSERT INTO public.cancellation_requests (empresa_id, user_id, reason) VALUES (h, v_otro, 'precio');

  PERFORM set_config('request.jwt.claim.sub', '', true);
  v_res := public.fn_crm_tareas_generar();

  -- 1..8 reglas
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = a AND regla_clave = 'demo_nueva' AND vence_at <= now()) THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 1 demo_nueva'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = b AND regla_clave = 'demo_sin_productos') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 2 sin_productos'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = c AND regla_clave = 'demo_rescate') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 3 rescate'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = d AND regla_clave = 'demo_por_vencer') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 4 por_vencer'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = e AND regla_clave = 'pago_bienvenida')
     AND NOT EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = e AND regla_clave LIKE 'demo_%') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 5 bienvenida'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = f AND regla_clave = 'tarjeta_rechazada') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 6 tarjeta'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = g AND regla_clave = 'cliente_riesgo') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 7 riesgo'; END IF;
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = h AND regla_clave = 'cancelacion') THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 8 cancelacion'; END IF;

  -- 15 demo vencida sin ventas → «Por cobrar»; suspendida sin pagos NO es «Pago rechazado»
  IF EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = i AND regla_clave = 'demo_por_cobrar')
     AND NOT EXISTS (SELECT 1 FROM crm_tareas WHERE empresa_id = j AND regla_clave = 'tarjeta_rechazada')
  THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 15 por cobrar / rechazo'; END IF;

  -- 9 sin duplicados al repetir
  SELECT COUNT(*) INTO v_n FROM crm_tareas;
  PERFORM public.fn_crm_tareas_generar();
  IF (SELECT COUNT(*) FROM crm_tareas) = v_n THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 9 duplicados'; END IF;

  -- 10 cierre automático: B carga productos, F vuelve a activa
  INSERT INTO public.productos (empresa_id, codigo, nombre) VALUES (b, 'T1', 'Prod prueba');
  UPDATE public.subscriptions SET status = 'active', updated_at = now() WHERE empresa_id = f;
  PERFORM public.fn_crm_tareas_generar();
  IF (SELECT estado FROM crm_tareas WHERE empresa_id = b AND regla_clave = 'demo_sin_productos') = 'resuelta_auto'
     AND (SELECT estado FROM crm_tareas WHERE empresa_id = f AND regla_clave = 'tarjeta_rechazada') = 'resuelta_auto'
  THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 10 cierre auto'; END IF;

  -- 11 no super admin: negado
  PERFORM set_config('request.jwt.claim.sub', v_otro::text, true);
  BEGIN
    PERFORM public.fn_crm_tareas_panel('pendiente', 50);
    RAISE WARNING 'FALLA 11 acceso';
  EXCEPTION WHEN insufficient_privilege THEN v_ok := v_ok + 1;
  END;

  -- 12 contacto → CRM demos; hecha sin resultado falla; hecha con resultado cierra
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  SELECT id INTO v_tarea FROM crm_tareas WHERE empresa_id = a AND regla_clave = 'demo_nueva';
  PERFORM public.fn_crm_tarea_registrar(v_tarea, 'contacto', 'llamada', 'No contestó', NULL, NULL);
  BEGIN
    PERFORM public.fn_crm_tarea_registrar(v_tarea, 'hecha', NULL, '', NULL, NULL);
    RAISE WARNING 'FALLA 12 hecha sin resultado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  PERFORM public.fn_crm_tarea_registrar(v_tarea, 'hecha', 'llamada', 'Interesado', 'Manda Excel', NULL);
  IF (SELECT estado FROM crm_tareas WHERE id = v_tarea) = 'hecha'
     AND (SELECT intentos FROM crm_tareas WHERE id = v_tarea) = 2
     AND (SELECT contact_attempts FROM admin_trial_crm_leads WHERE empresa_id = a) = 2
  THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 12 registrar'; END IF;

  -- 13 panel devuelve pendientes ordenadas y métricas
  v_res := public.fn_crm_tareas_panel('pendiente', 50);
  IF jsonb_array_length(v_res->'tareas') >= 6 AND (v_res->'metricas'->>'hechas_hoy')::int >= 1
     AND jsonb_array_length(v_res->'reglas') = 11
  THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 13 panel %', v_res->'metricas'; END IF;

  -- 14 reprogramar al pasado falla; manual se crea
  SELECT id INTO v_tarea FROM crm_tareas WHERE empresa_id = c AND regla_clave = 'demo_rescate';
  BEGIN
    PERFORM public.fn_crm_tarea_registrar(v_tarea, 'reprogramar', NULL, NULL, NULL, now() - interval '1 hour');
    RAISE WARNING 'FALLA 14 reprogramar pasado';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  v_res := public.fn_crm_tarea_crear(g, 'Llamar para referidos', NULL, NULL, 70, NULL);
  IF (v_res->>'ok')::boolean THEN v_ok := v_ok + 1; ELSE RAISE WARNING 'FALLA 14 manual'; END IF;

  RAISE EXCEPTION 'D-073 verificación: % de 15 OK (rollback intencional)', v_ok;
END
$t$;
