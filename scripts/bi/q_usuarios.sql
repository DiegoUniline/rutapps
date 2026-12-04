-- Usuarios nuevos por mes (perfiles), sin internas. SOLO LECTURA. Salida: mes|nuevos|archivados
select string_agg(concat_ws('|', mes, n, a), E'\n' order by mes) from (
 select to_char(date_trunc('month', p.created_at at time zone 'America/Mexico_City'),'YYYY-MM') mes, count(*) n, count(p.archivado_en) a
 from profiles p join empresas em on em.id=p.empresa_id
 where not (em.nombre ~* '(prueba|test|demo|uniline|ejemplo|sandbox)' or em.is_partner_sandbox or em.owner_user_id in (select user_id from super_admins union select user_id from platform_team_members))
   and p.created_at < date_trunc('month', now() at time zone 'America/Mexico_City') at time zone 'America/Mexico_City'
 group by 1) x;
