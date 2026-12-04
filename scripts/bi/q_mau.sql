-- MAU por mes y WAU por semana (sin internas). SOLO LECTURA. Salida: k|periodo|usuarios|empresas
with c as (select c.* from consumo_datos c join empresas em on em.id=c.empresa_id
 where not (em.nombre ~* '(prueba|test|demo|uniline|ejemplo|sandbox)' or em.is_partner_sandbox or em.owner_user_id in (select user_id from super_admins union select user_id from platform_team_members)))
select string_agg(x, E'\n') from (
 select concat_ws('|','M',to_char(date_trunc('month',fecha),'YYYY-MM'),count(distinct user_id),count(distinct empresa_id)) x from c
  where fecha < date_trunc('month', now() at time zone 'America/Mexico_City') group by date_trunc('month',fecha)
 union all select concat_ws('|','W',to_char(date_trunc('week',fecha),'YYYY-MM-DD'),count(distinct user_id),count(distinct empresa_id)) from c
  where fecha >= date_trunc('month', now() at time zone 'America/Mexico_City') - interval '5 weeks' and fecha < date_trunc('week', now() at time zone 'America/Mexico_City') group by date_trunc('week',fecha)) t;
