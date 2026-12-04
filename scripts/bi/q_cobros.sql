-- Cobros Stripe por mes según copias al administrador (admin_cobro_exitoso / admin_cobro_fallido). SOLO LECTURA.
select string_agg(concat_ws('|', mes, ok, round(monto_ok,2), fail, round(monto_fail,2)), E'\n' order by mes) from (
 select to_char(created_at at time zone 'America/Mexico_City','YYYY-MM') mes,
  count(*) filter (where tipo='admin_cobro_exitoso') ok, coalesce(sum(monto_centavos) filter (where tipo='admin_cobro_exitoso'),0)/100.0 monto_ok,
  count(*) filter (where tipo='admin_cobro_fallido') fail, coalesce(sum(monto_centavos) filter (where tipo='admin_cobro_fallido'),0)/100.0 monto_fail
 from billing_notifications where tipo in ('admin_cobro_exitoso','admin_cobro_fallido')
   and created_at < date_trunc('month', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
 group by 1) x;
