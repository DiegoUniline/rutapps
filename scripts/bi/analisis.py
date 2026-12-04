"""Informe BI mensual RutApp — análisis a partir de las extracciones de solo lectura (raw/*.txt)."""
import sys, json, datetime as dt
import pandas as pd, numpy as np

RAW = sys.argv[1] if len(sys.argv) > 1 else '/tmp/bi/raw'
OUT = sys.argv[2] if len(sys.argv) > 2 else '/tmp/bi/out'
HOY = dt.date.fromisoformat(sys.argv[3]) if len(sys.argv) > 3 else dt.date.today()
CORTE = HOY.replace(day=1)                                   # 1er día del mes en curso
INI = (CORTE - dt.timedelta(days=1)).replace(day=1)          # mes analizado
MESES_ES = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre']
MES_TXT = f"{MESES_ES[INI.month-1].capitalize()} {INI.year}"

COLS = "id,nombre,alta,sub_status,plan,max_usuarios,usuarios,ultimo_login,productos,clientes,ventas_total,primera_venta,ultima_venta,primer_uso,ultimo_uso,dias30,diasprev30,ua30,uaprev30,ventas_mes,ventas_mes_ant,ventas_3m_prev,trial_end,period_end,fecha_venc,es_manual,con_stripe,bloqueado,cancel_at_end,canc_reason,canc_fecha,canc_cancelled,crm_stage,cobros_n,cobros_monto,cobro_primero,cobro_ultimo,fallidos_n,fallido_ultimo,sub_updated,precio_base,usuarios_incluidos,precio_extra,meses,descuento,telefono,interna".split(',')
DATES = ['alta','ultimo_login','primera_venta','ultima_venta','primer_uso','ultimo_uso','trial_end','period_end','fecha_venc','canc_fecha','cobro_primero','cobro_ultimo','fallido_ultimo','sub_updated']
NUMS = ['max_usuarios','usuarios','productos','clientes','ventas_total','dias30','diasprev30','ua30','uaprev30','ventas_mes','ventas_mes_ant','ventas_3m_prev','es_manual','con_stripe','bloqueado','cancel_at_end','cobros_n','cobros_monto','fallidos_n','precio_base','usuarios_incluidos','precio_extra','meses','descuento','interna']

def load():
    rows = [l.split('|') for l in open(f'{RAW}/empresas.txt').read().split('\n') if l.strip()]
    e = pd.DataFrame(rows, columns=COLS).replace('', np.nan)
    for c in DATES: e[c] = pd.to_datetime(e[c]).dt.date
    for c in NUMS: e[c] = pd.to_numeric(e[c])
    m = []
    for l in open(f'{RAW}/mensual.txt').read().split('\n'):
        if not l.strip(): continue
        p = l.split('|')
        d = dict(id=p[0], mes=dt.date.fromisoformat(p[1]), dias=int(p[2]), usuarios=int(p[3]), dias_ruta=int(p[4]), dias_esc=int(p[5]),
                 cobros_ok=int(p[6]), monto_ok=float(p[7]), cobros_fail=int(p[8]))
        for kv in (p[9].split(';') if len(p) > 9 and p[9] else []):
            k, v = kv.split(':'); d['m_'+k] = int(v)
        m.append(d)
    m = pd.DataFrame(m).fillna(0)
    dia = pd.DataFrame([l.split('|') for l in open(f'{RAW}/diario.txt').read().split('\n') if l.strip()], columns=['fecha','usuarios','empresas','u_ruta','u_esc'])
    dia['fecha'] = pd.to_datetime(dia.fecha).dt.date
    for c in ['usuarios','empresas','u_ruta','u_esc']: dia[c] = dia[c].astype(int)
    mau = pd.DataFrame([l.split('|') for l in open(f'{RAW}/mau.txt').read().split('\n') if l.strip()], columns=['k','p','u','e'])
    return e, m, dia, mau

def months_between(a, b):
    return (b.year - a.year) * 12 + (b.month - a.month) + (b.day - a.day) / 30.0

def addm(d, n):
    y, mth = divmod(d.month - 1 + int(n), 12)
    import calendar
    day = min(d.day, calendar.monthrange(d.year + y, mth + 1)[1])
    return dt.date(d.year + y, mth + 1, day)

def clasificar(e, m):
    e = e.copy()
    # Señales de configuración / operación (los "clientes:1" de sep-2026 son el cliente genérico creado en bloque; no cuentan)
    mm = m.copy()
    ops_cols = [c for c in mm.columns if c.startswith('m_') and c not in ('m_clientes','m_productos','m_promociones')]
    mm['ops'] = mm[ops_cols].sum(axis=1)
    g = mm.groupby('id')
    e = e.merge(g.agg(meses_con_ventas=('m_ventas', lambda s: int((s >= 20).sum())),
                      max_ventas_mes=('m_ventas', 'max'), max_dias_mes=('dias', 'max'),
                      ops_total=('ops', 'sum')).reset_index(), on='id', how='left')
    for c in ['meses_con_ventas','max_ventas_mes','max_dias_mes','ops_total']: e[c] = e[c].fillna(0)
    # Pago: avisos de cobro exitoso (Stripe) o licencia manual activa con plan
    pagado_stripe_cancelado = (e.con_stripe == 1) & (e.sub_status == 'cancelled') & e.period_end.notna() & e.trial_end.notna() & \
        (pd.to_datetime(e.period_end) > pd.to_datetime(e.trial_end) + pd.Timedelta(days=20))
    bloq_sin_pago = (e.bloqueado == 1) & (e.cobros_n.fillna(0) == 0)
    e['pago_alguna_vez'] = (e.cobros_n.fillna(0) > 0) | (e.sub_status.isin(['active','gracia']) & e.plan.notna() & ~bloq_sin_pago) | pagado_stripe_cancelado
    e['cobro_inicial_fallido'] = (~e.pago_alguna_vez) & (e.con_stripe == 1) & e.sub_status.isin(['suspended','gracia'])
    e['acceso'] = e.ultimo_login.notna() | e.primer_uso.notna()
    e['configuro'] = e.productos.fillna(0) >= 1
    e['registro'] = e.ops_total > 0
    e['opero'] = e.ventas_total.fillna(0) >= 20
    e['recurrente'] = (e.max_ventas_mes >= 50) | (e.max_dias_mes >= 12)
    e['renovo'] = e.cobros_n.fillna(0) >= 2
    e['vigente'] = (e.sub_status == 'active') | ((e.sub_status == 'gracia') & (e.bloqueado != 1))
    e['permanece'] = e.vigente & e.pago_alguna_vez
    # Estado de licencia (foto a la fecha de extracción)
    def estado(r):
        if r.cobro_inicial_fallido: return 'Contratación con cobro inicial fallido'
        if r.sub_status == 'active': return 'Vigente'
        if r.sub_status == 'gracia' and r.bloqueado != 1: return 'Vigente (gracia)'
        if r.sub_status == 'gracia' and r.bloqueado == 1: return 'Suspendida por pago fallido'
        if r.sub_status == 'trial' or (pd.notna(r.trial_end) and r.trial_end >= HOY and not r.pago_alguna_vez): return 'Demo vigente'
        if r.cobro_inicial_fallido: return 'Contratación con cobro inicial fallido'
        if (r.sub_status == 'cancelled' or r.canc_cancelled == 't') and r.pago_alguna_vez: return 'Cancelada (voluntaria)'
        if r.sub_status == 'cancelled': return 'Demo cancelada sin contratar'
        if r.pago_alguna_vez: return 'Vencida / no renovada'
        if pd.isna(r.sub_status): return 'Sin licencia registrada'
        return 'Demo vencida sin contratar'
    e['estado'] = e.apply(estado, axis=1)
    # Fecha estimada de baja (comprobada si hay solicitud de cancelación; si no, último cobro + periodo)
    def fbaja(r):
        if r.estado in ('Vigente','Vigente (gracia)','Demo vigente'): return pd.NaT
        if r.sub_status == 'cancelled' and pd.notna(r.period_end): return r.period_end
        if pd.notna(r.canc_fecha): return r.canc_fecha
        if pd.notna(r.cobro_ultimo): return addm(r.cobro_ultimo, r.meses if pd.notna(r.meses) else 1)
        if pd.notna(r.period_end) and r.period_end < HOY: return r.period_end
        return pd.NaT
    e['fecha_baja'] = e.apply(fbaja, axis=1)
    e['inicio_cliente'] = e.cobro_primero.where(e.cobro_primero.notna(), e.alta.where(e.pago_alguna_vez))
    def perm(r):
        if not r.pago_alguna_vez or pd.isna(r.inicio_cliente): return np.nan
        fin = r.fecha_baja if pd.notna(r.fecha_baja) else CORTE
        return round(max(0, months_between(r.inicio_cliente, fin)), 1)
    e['meses_cliente'] = e.apply(perm, axis=1)
    e['antig_meses'] = e.alta.apply(lambda d: round(months_between(d, CORTE), 1))
    # MRR estimado: precio del plan + usuarios extra, mensualizado, menos descuento
    def mrr(r, todas=False):
        if (not todas and not r.vigente) or pd.isna(r.plan) or not r.pago_alguna_vez: return 0.0
        base = (r.precio_base or 0) + max(0, (r.max_usuarios or 0) - (r.usuarios_incluidos or 0)) * (r.precio_extra or 0)
        if (r.precio_base or 0) == 0: base = (r.max_usuarios or 1) * (r.precio_extra or 300)   # planes legacy: precio por usuario al mes
        base = base * (1 - (r.descuento or 0) / 100)
        return round(base, 2)
    e['mrr_est'] = e.apply(mrr, axis=1)
    e['mrr_plan'] = e.apply(lambda r: mrr(r, True), axis=1)   # valor mensual del plan aunque no esté vigente (para ingresos perdidos/en riesgo)
    # Actividad
    def act(r):
        d = r.dias30 or 0
        if d >= 20: return 'Diaria'
        if d >= 4: return 'Semanal'
        if d >= 1: return 'Esporádica'
        return 'Sin actividad 30 días'
    e['actividad'] = e.apply(act, axis=1)
    def tendencia(r):
        a, b = r.ventas_mes or 0, (r.ventas_3m_prev or 0) / 3
        if b < 5 and a < 5: return 'sin base'
        if b == 0: return 'nuevo'
        ch = (a - b) / b
        return f"{ch*100:+.0f}%"
    e['tend_ventas'] = e.apply(tendencia, axis=1)
    return e

def riesgo(r):
    ev = []; pts = 0
    if r.estado not in ('Vigente','Vigente (gracia)','Suspendida por pago fallido'): return None, None, None
    if not r.pago_alguna_vez: return None, None, None
    if r.estado == 'Suspendida por pago fallido': pts += 4; ev.append('acceso bloqueado por pago fallido')
    if (r.dias30 or 0) == 0: pts += 4; ev.append('0 días de uso en 30 días')
    elif (r.dias30 or 0) < 4: pts += 2; ev.append(f'solo {int(r.dias30)} días de uso en 30')
    if (r.diasprev30 or 0) >= 8 and (r.dias30 or 0) < (r.diasprev30 or 0) * 0.6: pts += 2; ev.append(f'uso cayó de {int(r.diasprev30)} a {int(r.dias30)} días')
    base = (r.ventas_3m_prev or 0) / 3
    if base >= 30 and (r.ventas_mes or 0) < base * 0.6: pts += 2; ev.append(f'ventas -{(1-(r.ventas_mes or 0)/base)*100:.0f}% vs promedio 3m')
    if (r.ventas_total or 0) < 20: pts += 2; ev.append('nunca operó ventas reales (<20)')
    if (r.fallidos_n or 0) >= 2 and pd.notna(r.fallido_ultimo) and r.fallido_ultimo >= (CORTE - dt.timedelta(days=60)): pts += 1; ev.append(f'{int(r.fallidos_n)} cobros fallidos (último {r.fallido_ultimo})')
    if (r.uaprev30 or 0) >= 2 and (r.ua30 or 0) < (r.uaprev30 or 0): pts += 1; ev.append(f'usuarios activos {int(r.uaprev30)}→{int(r.ua30)}')
    if r.cancel_at_end == 1: pts += 3; ev.append('cancelación programada al fin del periodo')
    nivel = 'Crítico' if pts >= 6 else 'Alto' if pts >= 4 else 'Medio' if pts >= 2 else 'Bajo'
    if nivel == 'Crítico': acc = 'Llamada del responsable comercial en 48 h; revisar pago y bloqueo; sesión de reactivación'
    elif nivel == 'Alto': acc = 'Contacto esta semana; diagnóstico de uso y capacitación dirigida'
    elif nivel == 'Medio': acc = 'Seguimiento de éxito del cliente; enviar guía de módulos no usados'
    else: acc = 'Mantener; candidato a referidos o upsell de usuarios'
    return nivel, '; '.join(ev) if ev else 'uso estable', acc

if __name__ == '__main__':
    import os; os.makedirs(OUT, exist_ok=True)
    e, m, dia, mau = load()
    e = clasificar(e, m)
    e[['nivel_riesgo','evidencia_riesgo','accion_riesgo']] = e.apply(lambda r: pd.Series(riesgo(r)), axis=1)
    e.to_pickle(f'{OUT}/empresas.pkl'); m.to_pickle(f'{OUT}/mensual.pkl'); dia.to_pickle(f'{OUT}/diario.pkl'); mau.to_pickle(f'{OUT}/mau.pkl')
    ext = e[e.interna == 0]
    print('periodo', INI, CORTE, MES_TXT, 'externas', len(ext), 'internas', int(e.interna.sum()))
    print(ext.estado.value_counts())
    print(ext[['acceso','configuro','registro','opero','recurrente','pago_alguna_vez','renovo','permanece']].sum())
    print(ext.nivel_riesgo.value_counts())
    print('MRR est', ext.mrr_est.sum())
