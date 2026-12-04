-- Usuarios y empresas activas por día (consumo_datos), sin cuentas internas. SOLO LECTURA. (relleno final para que el resultado se guarde en archivo)
select string_agg(concat_ws('|', fecha, u, e, ur, ue), E'\n' order by fecha) || E'\n#' || repeat('.', 52000) datos from (
 select c.fecha, count(distinct c.user_id) u, count(distinct c.empresa_id) e,
   count(distinct c.user_id) filter (where origen='ruta') ur, count(distinct c.user_id) filter (where origen='escritorio') ue
 from consumo_datos c join empresas em on em.id=c.empresa_id
 where not (em.nombre ~* '(prueba|test|demo|uniline|ejemplo|sandbox)' or em.is_partner_sandbox or em.owner_user_id in (select user_id from super_admins union select user_id from platform_team_members))
 group by 1) x;
