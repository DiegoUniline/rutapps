-- Informe BI mensual · foto por empresa (SOLO LECTURA). Corte = :corte (primer día del mes siguiente, hora CDMX)
with p as (select (date_trunc('month', now() at time zone 'America/Mexico_City') )::timestamp at time zone 'America/Mexico_City' as corte),
emp as (
  select e.id, e.nombre, e.created_at, e.telefono, e.email, e.is_partner_sandbox, e.owner_user_id,
    (e.nombre ~* '(prueba|test|demo|uniline|ejemplo|sandbox)' or e.is_partner_sandbox
      or e.owner_user_id in (select user_id from super_admins union select user_id from platform_team_members)) as interna
  from empresas e)
select string_agg(array_to_string(array[(left(id::text,8))::text,(regexp_replace(nombre,'[|\n\r]',' ','g'))::text,(alta)::text,(sub_status)::text,(plan)::text,(max_usuarios)::text,(usuarios)::text,((ultimo_login at time zone 'America/Mexico_City')::date)::text,(productos)::text,(clientes)::text,(ventas_total)::text,((primera_venta at time zone 'America/Mexico_City')::date)::text,((ultima_venta at time zone 'America/Mexico_City')::date)::text,(primer_uso)::text,(ultimo_uso)::text,(dias_activos_30)::text,(dias_activos_prev30)::text,(usuarios_activos_30)::text,(usuarios_activos_prev30)::text,(ventas_mes)::text,(ventas_mes_ant)::text,(ventas_3m_previos)::text,(trial_end)::text,(period_end)::text,(fecha_vencimiento)::text,(es_manual::int)::text,(con_stripe::int)::text,(acceso_bloqueado::int)::text,(cancel_at_period_end::int)::text,(canc_reason)::text,(canc_fecha)::text,(left(canc_cancelled,1))::text,(crm_stage)::text,(cobros_n)::text,(round(cobros_monto))::text,(cobro_primero)::text,(cobro_ultimo)::text,(fallidos_n)::text,(fallido_ultimo)::text,((sub_updated at time zone 'America/Mexico_City')::date)::text,(precio_base)::text,(usuarios_incluidos)::text,(precio_extra_usuario)::text,(meses)::text,(descuento_porcentaje)::text,(telefono)::text,(interna::int)::text],'|',''), E'\n' order by alta) || E'\n#' || repeat('.', 2000) as datos from (select q.*, created_at::date alta, trial_ends_at::date trial_end, current_period_end period_end, sub_updated::date sub_upd2, (cancelacion->>'reason') canc_reason, (cancelacion->>'fecha')::date canc_fecha, (cancelacion->>'cancelled') canc_cancelled, (cobros_ok->>'n')::int cobros_n, (cobros_ok->>'monto')::numeric cobros_monto, (cobros_ok->>'primero')::date cobro_primero, (cobros_ok->>'ultimo')::date cobro_ultimo, (cobros_fallidos->>'n')::int fallidos_n, (cobros_fallidos->>'ultimo')::date fallido_ultimo from (
select emp.*, ou.email owner_email,
  s.status sub_status, s.es_manual, s.stripe_subscription_id is not null as con_stripe, s.acceso_bloqueado, s.cancel_at_period_end,
  s.trial_ends_at, s.current_period_start, s.current_period_end, s.fecha_vencimiento, s.max_usuarios, s.descuento_porcentaje,
  s.created_at sub_created, s.updated_at sub_updated, s.legacy_pricing,
  sp.nombre plan, sp.periodo, sp.meses, sp.precio_base, sp.usuarios_incluidos, sp.precio_extra_usuario,
  (select count(*) from profiles pr where pr.empresa_id=emp.id and pr.archivado_en is null) usuarios,
  (select max(u.last_sign_in_at) from profiles pr join auth.users u on u.id=pr.user_id where pr.empresa_id=emp.id) ultimo_login,
  (select count(*) from productos x where x.empresa_id=emp.id) productos,
  (select count(*) from clientes x where x.empresa_id=emp.id) clientes,
  (select count(*) from ventas v where v.empresa_id=emp.id and v.status<>'cancelado') ventas_total,
  (select min(v.created_at) from ventas v where v.empresa_id=emp.id and v.status<>'cancelado') primera_venta,
  (select max(v.created_at) from ventas v where v.empresa_id=emp.id and v.status<>'cancelado') ultima_venta,
  (select min(x.created_at) from productos x where x.empresa_id=emp.id) primer_producto,
  (select min(c.fecha) from consumo_datos c where c.empresa_id=emp.id) primer_uso,
  (select max(c.fecha) from consumo_datos c where c.empresa_id=emp.id) ultimo_uso,
  (select count(distinct c.fecha) from consumo_datos c, p where c.empresa_id=emp.id and c.fecha >= (p.corte - interval '30 days')::date and c.fecha < p.corte::date) dias_activos_30,
  (select count(distinct c.fecha) from consumo_datos c, p where c.empresa_id=emp.id and c.fecha >= (p.corte - interval '60 days')::date and c.fecha < (p.corte - interval '30 days')::date) dias_activos_prev30,
  (select count(distinct c.user_id) from consumo_datos c, p where c.empresa_id=emp.id and c.fecha >= (p.corte - interval '30 days')::date and c.fecha < p.corte::date) usuarios_activos_30,
  (select count(distinct c.user_id) from consumo_datos c, p where c.empresa_id=emp.id and c.fecha >= (p.corte - interval '60 days')::date and c.fecha < (p.corte - interval '30 days')::date) usuarios_activos_prev30,
  (select count(*) from ventas v, p where v.empresa_id=emp.id and v.status<>'cancelado' and v.created_at >= p.corte - interval '1 month' and v.created_at < p.corte) ventas_mes,
  (select count(*) from ventas v, p where v.empresa_id=emp.id and v.status<>'cancelado' and v.created_at >= p.corte - interval '2 month' and v.created_at < p.corte - interval '1 month') ventas_mes_ant,
  (select count(*) from ventas v, p where v.empresa_id=emp.id and v.status<>'cancelado' and v.created_at >= p.corte - interval '4 month' and v.created_at < p.corte - interval '1 month') ventas_3m_previos,
  (select json_build_object('reason',cr.reason,'detalle',left(cr.reason_detail,200),'cancelled',cr.cancelled,'fecha',cr.created_at,'descuento_ofrecido',cr.offered_discount,'descuento_aceptado',cr.discount_accepted)
     from cancellation_requests cr where cr.empresa_id=emp.id order by cr.created_at desc limit 1) cancelacion,
  l.stage crm_stage, l.lost_reason crm_lost_reason, l.last_contact_at crm_ultimo_contacto, l.contact_attempts crm_intentos, l.converted_at crm_convertido,
  (select json_build_object('n',count(*),'monto',sum(b.monto_centavos)/100.0,'primero',min(b.created_at),'ultimo',max(b.created_at))
     from billing_notifications b where b.tipo='cobro_exitoso' and lower(b.customer_email) in (lower(ou.email), lower(emp.email))) cobros_ok,
  (select json_build_object('n',count(*),'ultimo',max(b.created_at))
     from billing_notifications b where b.tipo='cobro_fallido' and lower(b.customer_email) in (lower(ou.email), lower(emp.email))) cobros_fallidos
from emp
left join auth.users ou on ou.id=emp.owner_user_id
left join subscriptions s on s.empresa_id=emp.id
left join subscription_plans sp on sp.id=s.plan_id
left join admin_trial_crm_leads l on l.empresa_id=emp.id
) q) t;
