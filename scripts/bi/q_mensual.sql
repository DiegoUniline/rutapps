-- Serie mensual por empresa: ventas, días de uso, usuarios, cobros Stripe (avisos), y escrituras por módulo (SOLO LECTURA)
with e as (select e.id, lower(u.email) oe, lower(e.email) ee from empresas e left join auth.users u on u.id=e.owner_user_id),
m as (select generate_series('2026-03-01'::date, (date_trunc('month', now() at time zone 'America/Mexico_City') - interval '1 month')::date, '1 month')::date mes),
mod as (
  select empresa_id, date_trunc('month', created_at at time zone 'America/Mexico_City')::date mes, t, count(*) n from (
    select empresa_id, created_at, 'ventas' t from ventas where status<>'cancelado'
    union all select empresa_id, created_at, 'cobros' from cobros
    union all select empresa_id, created_at, 'visitas' from visitas
    union all select empresa_id, created_at, 'entregas' from entregas
    union all select empresa_id, created_at, 'devoluciones' from devoluciones
    union all select empresa_id, created_at, 'compras' from compras
    union all select empresa_id, created_at, 'traspasos' from traspasos
    union all select empresa_id, created_at, 'gastos' from gastos
    union all select empresa_id, created_at, 'cotizaciones' from cotizaciones
    union all select empresa_id, created_at, 'mermas' from mermas
    union all select empresa_id, created_at, 'liquidaciones' from descarga_ruta
    union all select empresa_id, created_at, 'jornadas' from ruta_sesiones
    union all select empresa_id, created_at, 'productos' from productos
    union all select empresa_id, created_at, 'clientes' from clientes
    union all select empresa_id, created_at, 'promociones' from promociones
    union all select empresa_id, created_at, 'caja_turnos' from caja_turnos
    union all select empresa_id, created_at, 'pedidos_traspaso' from solicitudes_traspaso
  ) x group by 1,2,3),
c as (select empresa_id, date_trunc('month', fecha)::date mes, count(distinct fecha) d, count(distinct user_id) u,
        count(distinct fecha) filter (where origen='ruta') dr, count(distinct fecha) filter (where origen='escritorio') de from consumo_datos group by 1,2),
b as (select e.id empresa_id, date_trunc('month', b.created_at at time zone 'America/Mexico_City')::date mes, count(*) filter (where b.tipo='cobro_exitoso') n,
        round(sum(monto_centavos) filter (where b.tipo='cobro_exitoso')/100.0) monto, count(*) filter (where b.tipo='cobro_fallido') nf
      from billing_notifications b join e on lower(b.customer_email) in (e.oe,e.ee) where b.tipo in ('cobro_exitoso','cobro_fallido') group by 1,2),
modagg as (select empresa_id, mes, string_agg(t||':'||n, ';' order by t) mods from mod group by 1,2)
select string_agg(concat_ws('|', left(e.id::text,8), m.mes, coalesce(c.d,0), coalesce(c.u,0), coalesce(c.dr,0), coalesce(c.de,0), coalesce(b.n,0), coalesce(b.monto,0), coalesce(b.nf,0), coalesce(ma.mods,'')), E'\n' order by e.id, m.mes) || E'\n#' || repeat('.', 20000) as datos
from e cross join m
left join c on c.empresa_id=e.id and c.mes=m.mes
left join b on b.empresa_id=e.id and b.mes=m.mes
left join modagg ma on ma.empresa_id=e.id and ma.mes=m.mes
where coalesce(c.d,0)+coalesce(b.n,0)+coalesce(b.nf,0)>0 or ma.mods is not null;
