"""Calcula indicadores (metricas.json) y genera el Excel. Uso: python metricas.py RAW OUT YYYY-MM-DD(hoy)"""
import sys, json, datetime as dt, numpy as np, pandas as pd
sys.path.insert(0, __file__.rsplit('/', 1)[0])
import analisis as A

RAW, OUT, HOY = sys.argv[1], sys.argv[2], dt.date.fromisoformat(sys.argv[3])
A.HOY = HOY; A.CORTE = HOY.replace(day=1); A.INI = (A.CORTE - dt.timedelta(days=1)).replace(day=1); A.RAW = RAW
CORTE, INI = A.CORTE, A.INI
MES_TXT = f"{A.MESES_ES[INI.month-1].capitalize()} {INI.year}"
e, m, dia, mau = A.load()
e = A.clasificar(e, m)
e[['nivel_riesgo','evidencia_riesgo','accion_riesgo']] = e.apply(lambda r: pd.Series(A.riesgo(r)), axis=1)
X = e[e.interna == 0].copy()
ids_ext = set(X.id)
m = m[m.id.isin(ids_ext)]
cob = pd.DataFrame([l.split('|') for l in open(f'{RAW}/cobros.txt').read().split('\n') if l.strip()], columns=['mes','n_ok','monto_ok','n_fail','monto_fail'])
for c in ['n_ok','n_fail']: cob[c] = cob[c].astype(int)
for c in ['monto_ok','monto_fail']: cob[c] = cob[c].astype(float)
usu = pd.DataFrame([l.split('|') for l in open(f'{RAW}/usuarios.txt').read().split('\n') if l.strip()], columns=['mes','nuevos','archivados']).astype({'nuevos': int, 'archivados': int})

def ym(d): return f"{d.year}-{d.month:02d}"
def pct(a, b): return None if not b else round(100.0 * a / b, 1)
def var(a, b): return None if not b else round(100.0 * (a - b) / b, 1)
P = ym(INI); PREV = ym((INI - dt.timedelta(days=1)).replace(day=1))
meses = sorted(set(m.mes.map(ym)) | set(X.alta.map(ym)))
meses = [x for x in meses if x <= P]
in_mes = lambda s: s.notna() & (pd.to_datetime(s) >= pd.Timestamp(INI)) & (pd.to_datetime(s) < pd.Timestamp(CORTE))
ini_ts = pd.Timestamp(INI); corte_ts = pd.Timestamp(CORTE)

# ---------- Serie histórica mensual ----------
hist = []
for mes in meses:
    d0 = pd.Timestamp(mes + '-01'); d1 = d0 + pd.offsets.MonthBegin(1)
    mm = m[m.mes.map(ym) == mes]
    activas = mm[(mm.dias > 0) | (mm.get('m_ventas', 0) > 0)].id.nunique()
    nuevas = int(((pd.to_datetime(X.alta) >= d0) & (pd.to_datetime(X.alta) < d1)).sum())
    nuevos_pago = int(((pd.to_datetime(X.inicio_cliente) >= d0) & (pd.to_datetime(X.inicio_cliente) < d1)).sum())
    bajas = int((X.pago_alguna_vez & X.estado.isin(['Cancelada (voluntaria)','Vencida / no renovada']) & (pd.to_datetime(X.fecha_baja) >= d0) & (pd.to_datetime(X.fecha_baja) <= d1)).sum())
    base = int((X.pago_alguna_vez & (pd.to_datetime(X.inicio_cliente) < d0) & (X.fecha_baja.isna() | (pd.to_datetime(X.fecha_baja) >= d0))).sum())
    r = dict(mes=mes, empresas_nuevas=nuevas, usuarios_nuevos=int(usu[usu.mes == mes].nuevos.sum()), empresas_activas=int(activas),
             ventas_registradas=int(mm.get('m_ventas', pd.Series(dtype=float)).sum()), mau=None, clientes_inicio=base,
             clientes_nuevos=nuevos_pago, bajas=bajas, cobrado=float(cob[cob.mes == mes].monto_ok.sum()) if mes in set(cob.mes) else None,
             cobros_ok=int(cob[cob.mes == mes].n_ok.sum()), cobros_fallidos=int(cob[cob.mes == mes].n_fail.sum()))
    mrow = mau[(mau.k == 'M') & (mau.p == mes)]
    if len(mrow): r['mau'] = int(mrow.u.iloc[0])
    hist.append(r)
H = pd.DataFrame(hist)
H['clientes_cierre'] = H.clientes_inicio + H.clientes_nuevos - H.bajas
cur = H[H.mes == P].iloc[0].to_dict(); prv = H[H.mes == PREV].iloc[0].to_dict() if (H.mes == PREV).any() else {}
def avg(col, n):
    s = H[H.mes < P].tail(n)[col].dropna(); return None if s.empty else round(float(s.mean()), 1)

# ---------- Indicadores generales ----------
vig = X[X.estado.isin(['Vigente','Vigente (gracia)'])]
vig_pago = vig[vig.pago_alguna_vez]
bajas_mes = X[X.pago_alguna_vez & X.estado.isin(['Cancelada (voluntaria)','Vencida / no renovada']) & (pd.to_datetime(X.fecha_baja) >= ini_ts) & (pd.to_datetime(X.fecha_baja) <= corte_ts)]
susp = X[X.estado == 'Suspendida por pago fallido']
mm_p = m[m.mes.map(ym) == P]
activas_ids = set(mm_p[(mm_p.dias > 0) | (mm_p.get('m_ventas', 0) > 0)].id)
# recuperadas: cobro en el mes tras >=1 mes sin cobro, y ya habían pagado antes
rec = []
for i, g in m[m.cobros_ok > 0].groupby('id'):
    ms = sorted(g.mes.map(ym))
    if P in ms:
        prev_ms = [x for x in ms if x < P]
        if prev_ms and prev_ms[-1] < PREV and ym(dt.date.fromisoformat(prev_ms[-1] + '-01')) < PREV:
            # hueco de al menos un mes sin cobro
            last = dt.date.fromisoformat(prev_ms[-1] + '-01'); gap = (INI.year - last.year) * 12 + INI.month - last.month
            if gap >= 2: rec.append(i)
recuperadas = X[X.id.isin(rec)]
G = dict(
    periodo=MES_TXT, corte=str(CORTE), extraccion=str(HOY),
    empresas_total=int(len(X)), empresas_internas_excluidas=int(e.interna.sum()), usuarios_total=int(X.usuarios.sum()),
    empresas_activas=len(activas_ids & ids_ext), empresas_activas_prev=int(prv.get('empresas_activas') or 0),
    usuarios_activos_mau=cur.get('mau'), usuarios_activos_mau_prev=prv.get('mau'),
    empresas_nuevas=int(cur['empresas_nuevas']), empresas_nuevas_prev=int(prv.get('empresas_nuevas') or 0), empresas_nuevas_prom3=avg('empresas_nuevas', 3),
    usuarios_nuevos=int(cur['usuarios_nuevos']), usuarios_nuevos_prev=int(prv.get('usuarios_nuevos') or 0),
    licencia_vigente=int(len(vig)), licencia_vigente_pagada=int(len(vig_pago)), suspendidas_pago_fallido=int(len(susp)),
    licencia_vencida=int((X.estado.isin(['Vencida / no renovada','Cancelada (voluntaria)'])).sum()),
    demo_vigente=int((X.estado == 'Demo vigente').sum()),
    clientes_inicio=int(cur['clientes_inicio']), clientes_nuevos=int(cur['clientes_nuevos']), bajas=int(len(bajas_mes)), recuperadas=int(len(recuperadas)),
)
G['clientes_cierre'] = G['clientes_inicio'] + G['clientes_nuevos'] - G['bajas']
G['crecimiento_bruto_pct'] = pct(G['clientes_nuevos'], G['clientes_inicio'])
G['crecimiento_neto'] = G['clientes_nuevos'] + G['recuperadas'] - G['bajas']
G['crecimiento_neto_pct'] = pct(G['crecimiento_neto'], G['clientes_inicio'])
G['churn_pct'] = pct(G['bajas'], G['clientes_inicio'])
G['retencion_pct'] = None if G['churn_pct'] is None else round(100 - G['churn_pct'], 1)
G['churn_prom3'] = round(float((H[H.mes <= P].tail(3).bajas.sum()) / max(1, H[H.mes <= P].tail(3).clientes_inicio.sum()) * 100), 1)
G['activas_sin_licencia_vigente'] = int(len(X[X.id.isin(activas_ids) & ~X.estado.isin(['Vigente','Vigente (gracia)','Demo vigente'])]))
G['vigentes_sin_uso_30d'] = int(((vig_pago.dias30.fillna(0) == 0)).sum())

# ---------- Demos ----------
D = X[X.trial_end.notna()].copy()
fin_demo = pd.to_datetime(D.trial_end)
D['demo_terminada'] = fin_demo < pd.Timestamp(HOY)
ult = pd.concat([pd.to_datetime(D.ultimo_uso), pd.to_datetime(D.ultima_venta)], axis=1).max(axis=1)
D['ultima_actividad'] = ult.dt.date
D['con_dato_uso'] = pd.to_datetime(D.alta) >= pd.Timestamp('2026-08-01')   # consumo_datos existe desde 2026-08-01
D['abandono_antes'] = D.con_dato_uso & D.demo_terminada & ~D.pago_alguna_vez & (ult.isna() | (ult < fin_demo - pd.Timedelta(days=1)))
D['termino_sin_contratar'] = D.con_dato_uso & D.demo_terminada & ~D.pago_alguna_vez & ~D.abandono_antes
D['convirtio_despues'] = D.pago_alguna_vez & pd.to_datetime(D.inicio_cliente).notna() & (pd.to_datetime(D.inicio_cliente) > fin_demo + pd.Timedelta(days=7))
D['dias_a_1a_venta'] = (pd.to_datetime(D.primera_venta) - pd.to_datetime(D.alta)).dt.days
D['dias_a_contratar'] = (pd.to_datetime(D.inicio_cliente) - pd.to_datetime(D.alta)).dt.days
cerradas = D[D.demo_terminada]
Dm = dict(
    activadas=int(len(D)), activadas_mes=int(in_mes(D.alta).sum()), activadas_prev=int(prv.get('empresas_nuevas') or 0),
    nunca_acceso=int((~D.acceso).sum()),
    acceso_sin_registro=int((D.acceso & ~D.configuro & ~D.registro).sum()),
    configuraron=int((D.configuro).sum()), configuraron_sin_operar=int((D.configuro & ~D.opero).sum()),
    operaron=int(D.opero.sum()), demos_con_dato_uso=int((D.con_dato_uso & D.demo_terminada).sum()), abandonaron_antes=int(D.abandono_antes.sum()), terminaron_sin_contratar=int(D.termino_sin_contratar.sum()),
    contrataron=int(D.pago_alguna_vez.sum()), vigentes=int((~D.demo_terminada & ~D.pago_alguna_vez).sum()), convirtieron_despues=int(D.convirtio_despues.sum()),
    dias_1a_venta_mediana=None if D.dias_a_1a_venta.dropna().empty else float(D.dias_a_1a_venta.dropna().clip(lower=0).median()),
    dias_1a_venta_prom=None if D.dias_a_1a_venta.dropna().empty else round(float(D.dias_a_1a_venta.dropna().clip(lower=0).mean()), 1),
    dias_contratar_mediana=None if D.dias_a_contratar.dropna().empty else float(D.dias_a_contratar.dropna().clip(lower=0).median()),
    dias_contratar_prom=None if D.dias_a_contratar.dropna().empty else round(float(D.dias_a_contratar.dropna().clip(lower=0).mean()), 1),
    conversion_pct=pct(int(cerradas.pago_alguna_vez.sum()), len(cerradas)),
    conversion_si_opera_pct=pct(int((cerradas.opero & cerradas.pago_alguna_vez).sum()), int(cerradas.opero.sum())),
    conversion_no_opera_pct=pct(int((~cerradas.opero & cerradas.pago_alguna_vez).sum()), int((~cerradas.opero).sum())),
    conversion_mes_pct=pct(int(in_mes(D.alta).sum() and D[in_mes(D.alta)].pago_alguna_vez.sum()), int(in_mes(D.alta).sum())),
    sin_info_pct=pct(int((~D.configuro & ~D.registro).sum()), len(D)),
)
coh_demo = D.groupby(D.alta.map(ym)).agg(demos=('id','size'), configuraron=('configuro','sum'), registraron=('registro','sum'), operaron=('opero','sum'),
    contrataron=('pago_alguna_vez','sum'), siguen=('permanece','sum')).reset_index().rename(columns={'alta':'cohorte'})
coh_demo['conversion_%'] = (coh_demo.contrataron / coh_demo.demos * 100).round(1)

# ---------- Embudo (cohortes con al menos 30 días de antigüedad) ----------
F = X[pd.to_datetime(X.alta) < ini_ts]
etapas = [('Empresas registradas', pd.Series(True, index=F.index)), ('Demo activada', F.trial_end.notna() | F.sub_status.notna()),
          ('Primer acceso', F.acceso), ('Configuración inicial (productos)', F.configuro), ('Primer registro de información', F.registro),
          ('Primera operación real (≥20 ventas)', F.opero), ('Uso recurrente', F.recurrente), ('Contratación de licencia', F.pago_alguna_vez),
          ('Primera renovación', F.renovo), ('Permanece como cliente', F.permanece)]
emb = []; acc = pd.Series(True, index=F.index)
for n, s in etapas:
    acc = acc & s.fillna(False); emb.append(dict(etapa=n, empresas=int(acc.sum())))
for i, r in enumerate(emb):
    r['conv_vs_anterior_%'] = None if i == 0 else pct(r['empresas'], emb[i-1]['empresas'])
    r['perdida_vs_anterior'] = None if i == 0 else emb[i-1]['empresas'] - r['empresas']
    r['conv_vs_registro_%'] = pct(r['empresas'], emb[0]['empresas'])
pagan_sin_operar = int((F.pago_alguna_vez & ~F.opero).sum())

# ---------- Licencias ----------
renov_mes = m[(m.mes.map(ym) == P) & (m.cobros_ok > 0)].id
ren = X[X.id.isin(renov_mes) & (pd.to_datetime(X.inicio_cliente) < ini_ts)]
L = dict(activas_inicio=G['clientes_inicio'], nuevas=G['clientes_nuevos'], renovadas=int(len(ren)), no_renovadas=int(((bajas_mes.estado == 'Vencida / no renovada')).sum()),
         canceladas=int((bajas_mes.estado == 'Cancelada (voluntaria)').sum()), reactivadas=G['recuperadas'],
         suspendidas_pago=int(len(susp)), activas_cierre=G['clientes_cierre'], vigentes_hoy=int(len(vig)))
L['tasa_renovacion_pct'] = pct(L['renovadas'], L['renovadas'] + L['no_renovadas'] + L['canceladas'])
def prox(dias):
    f = pd.to_datetime(vig.period_end.where(vig.period_end.notna(), vig.fecha_venc))
    return vig[(f >= pd.Timestamp(HOY)) & (f <= pd.Timestamp(HOY) + pd.Timedelta(days=dias))]
P7, P15, P30 = prox(7), prox(15), prox(30)
L.update(vence_7=int(len(P7)), vence_15=int(len(P15)), vence_30=int(len(P30)))
plan_dist = vig.groupby(vig.plan.fillna('Sin plan')).agg(empresas=('id','size'), usuarios_contratados=('max_usuarios','sum'), usuarios_activos_30d=('ua30','sum'), mrr_estimado=('mrr_est','sum')).reset_index()
plan_dist['uso_%'] = (plan_dist.usuarios_activos_30d / plan_dist.usuarios_contratados * 100).round(1)
L['usuarios_contratados'] = int(vig.max_usuarios.sum()); L['usuarios_activos_30d'] = int(vig.ua30.sum())

# ---------- Permanencia ----------
bins = [-0.01, 1, 3, 6, 12, 24, 36, 1e9]; labels = ['<1 mes','1-3 meses','3-6 meses','6-12 meses','1-2 años','2-3 años','>3 años']
cl = X[X.pago_alguna_vez].copy()
cl['grupo'] = np.where(cl.estado.isin(['Vigente','Vigente (gracia)']), 'Activo', np.where(cl.estado == 'Suspendida por pago fallido', 'Suspendido (pago)', 'Perdido'))
cl['rango'] = pd.cut(cl.meses_cliente, bins=bins, labels=labels)
perm = cl.pivot_table(index='rango', columns='grupo', values='id', aggfunc='count', observed=False).fillna(0).astype(int).reset_index()
act_ = cl[cl.grupo == 'Activo'].meses_cliente; per_ = cl[cl.grupo == 'Perdido'].meses_cliente
PM = dict(antig_prom_activos=round(float(act_.mean()), 1) if len(act_) else None, antig_med_activos=float(act_.median()) if len(act_) else None,
          perm_prom_perdidos=round(float(per_.mean()), 1) if len(per_) else None, perm_med_perdidos=float(per_.median()) if len(per_) else None)
lost = cl[cl.grupo != 'Activo']
PM['etapa_mayor_abandono'] = str(lost.rango.value_counts().idxmax()) if len(lost) else None
def ret_k(k):
    elig = cl[pd.to_datetime(cl.inicio_cliente) <= pd.Timestamp(CORTE) - pd.DateOffset(months=k)]
    return (pct(int((elig.meses_cliente >= k).sum()), len(elig)), int(len(elig)))
PM['ret'] = {k: ret_k(k) for k in [1, 2, 3, 6, 12, 24]}
r2 = cl[cl.renovo]; PM['ret_tras_1a_renov_pct'] = pct(int((r2.grupo == 'Activo').sum()), len(r2))
# Cohortes por mes de inicio como cliente
cl['cohorte'] = pd.to_datetime(cl.inicio_cliente).dt.strftime('%Y-%m')
coh = []
for c, g in cl[cl.cohorte <= P].groupby('cohorte'):
    row = {'cohorte': c, 'clientes': len(g)}
    for k in range(0, 9):
        elig = g[pd.to_datetime(g.inicio_cliente) + pd.DateOffset(months=k) <= pd.Timestamp(CORTE)]
        if k == 0: row['M0'] = 100.0; continue
        prev = row.get(f'M{k-1}')
        row[f'M{k}'] = None if (len(elig) < max(1, len(g) / 2) or prev is None) else min(prev, round(100 * (elig.meses_cliente >= k).mean(), 0))
    coh.append(row)
COH = pd.DataFrame(coh)

# ---------- Adopción ----------
mods = [c for c in m.columns if c.startswith('m_')]
mp = m[m.mes.map(ym) == P]; mprev = m[m.mes.map(ym) == PREV]
vp_ids = set(vig_pago.id)
adop = []
for c in mods:
    adop.append(dict(modulo=c[2:], registros_mes=int(mp[c].sum()), registros_mes_ant=int(mprev[c].sum()),
                     clientes_que_lo_usan=int(mp[mp.id.isin(vp_ids) & (mp[c] > 0)].id.nunique()),
                     pct_clientes=pct(int(mp[mp.id.isin(vp_ids) & (mp[c] > 0)].id.nunique()), len(vp_ids))))
ADOP = pd.DataFrame(adop).sort_values('registros_mes', ascending=False)
ADOP['variacion_%'] = [var(a, b) for a, b in zip(ADOP.registros_mes, ADOP.registros_mes_ant)]
dia_p = dia[(pd.to_datetime(dia.fecha) >= ini_ts) & (pd.to_datetime(dia.fecha) < corte_ts)]
lab = dia_p[pd.to_datetime(dia_p.fecha).dt.dayofweek < 6]
wk = mau[mau.k == 'W']
AD = dict(dau_prom=round(float(lab.usuarios.mean()), 1) if len(lab) else None, dau_prom_prev=None,
          wau_prom=round(float(wk.u.astype(int).mean()), 1) if len(wk) else None, mau=cur.get('mau'),
          stickiness_pct=None, actividad=vig_pago.actividad.value_counts().to_dict(),
          nunca_registraron=int((~X.configuro & ~X.registro).sum()), configuraron_sin_usar=int((X.configuro & ~X.registro).sum()))
dia_pp = dia[(pd.to_datetime(dia.fecha) >= pd.Timestamp(PREV + '-01')) & (pd.to_datetime(dia.fecha) < ini_ts)]
dia_pp = dia_pp[pd.to_datetime(dia_pp.fecha).dt.dayofweek < 6]
AD['dau_prom_prev'] = round(float(dia_pp.usuarios.mean()), 1) if len(dia_pp) else None
if AD['dau_prom'] and AD['mau']: AD['stickiness_pct'] = round(100 * AD['dau_prom'] / AD['mau'], 1)

# ---------- Riesgo ----------
RZ = X[X.nivel_riesgo.notna()].copy()
orden = {'Crítico': 0, 'Alto': 1, 'Medio': 2, 'Bajo': 3}
RZ = RZ.sort_values(by=['nivel_riesgo', 'mrr_plan'], key=lambda s: s.map(orden) if s.name == 'nivel_riesgo' else -s)
RK = RZ.nivel_riesgo.value_counts().reindex(['Crítico','Alto','Medio','Bajo']).fillna(0).astype(int).to_dict()

# ---------- Económico ----------
mm_ok = m[(m.mes.map(ym) == P)]
nuevos_ids = set(X[in_mes(X.inicio_cliente)].id)
EC = dict(cobrado_mes=cur.get('cobrado'), cobrado_prev=prv.get('cobrado'), cobros_ok=int(cur['cobros_ok']), cobros_fallidos=int(cur['cobros_fallidos']),
          mrr_estimado=round(float(vig_pago.mrr_est.sum()), 2))
EC['arr_estimado'] = EC['mrr_estimado'] * 12
EC['ingresos_nuevos_avisos'] = round(float(mm_ok[mm_ok.id.isin(nuevos_ids)].monto_ok.sum()), 2)
EC['ingresos_renovacion_avisos'] = round(float(mm_ok[~mm_ok.id.isin(nuevos_ids)].monto_ok.sum()), 2)
EC['mrr_perdido_bajas'] = round(float(bajas_mes.mrr_plan.sum()), 2)
EC['mrr_recuperado'] = round(float(recuperadas.mrr_plan.sum()), 2)
EC['mrr_suspendido_pago'] = round(float(susp.mrr_plan.sum()), 2)
EC['mrr_en_riesgo_critico_alto'] = round(float(RZ[RZ.nivel_riesgo.isin(['Crítico','Alto'])].mrr_plan.sum()), 2)
EC['ticket_promedio'] = round(EC['cobrado_mes'] / EC['cobros_ok'], 2) if EC['cobrado_mes'] and EC['cobros_ok'] else None
EC['arpa_mrr'] = round(EC['mrr_estimado'] / max(1, len(vig_pago)), 2)
ch = G['churn_prom3'] / 100 if G['churn_prom3'] else None
EC['ltv_estimado'] = round(EC['arpa_mrr'] / ch, 0) if ch else None
EC['proyeccion_conservadora'] = round(EC['mrr_estimado'] - float(RZ[RZ.nivel_riesgo.isin(['Crítico','Alto']) & RZ.estado.isin(['Vigente','Vigente (gracia)'])].mrr_est.sum()), 0)
EC['proyeccion_esperada'] = round(EC['mrr_estimado'] - 0.5 * float(RZ[RZ.nivel_riesgo.isin(['Crítico','Alto']) & RZ.estado.isin(['Vigente','Vigente (gracia)'])].mrr_est.sum()) + 0.5 * EC['mrr_suspendido_pago'], 0)
EC['proyeccion_optimista'] = round(EC['mrr_estimado'] + EC['mrr_suspendido_pago'], 0)

# ---------- Comparaciones ----------
def cmp(col):
    v = cur.get(col); return dict(actual=v, mes_anterior=prv.get(col), var_mes_ant_pct=var(v, prv.get(col)) if v is not None and prv.get(col) else None,
        prom_3m=avg(col, 3), prom_6m=avg(col, 6), prom_12m=avg(col, 12) if len(H[H.mes < P]) >= 12 else None, mismo_mes_anio_ant=None)
CMP = {c: cmp(c) for c in ['empresas_nuevas','usuarios_nuevos','empresas_activas','ventas_registradas','mau','clientes_nuevos','bajas','cobrado','cobros_fallidos']}

M = dict(G=G, D=Dm, L=L, PM=PM, AD=AD, EC=EC, RK=RK, CMP=CMP, pagan_sin_operar=pagan_sin_operar, embudo=emb,
         motivos_cancelacion=X[X.canc_reason.notna()].canc_reason.value_counts().to_dict(),
         motivos_cancelacion_clientes=X[X.canc_reason.notna() & X.pago_alguna_vez].canc_reason.value_counts().to_dict())
import os; os.makedirs(OUT, exist_ok=True)
json.dump(M, open(f'{OUT}/metricas.json', 'w'), ensure_ascii=False, indent=1, default=lambda o: None if (isinstance(o, float) and np.isnan(o)) else (o.item() if hasattr(o, 'item') else str(o)))
# Tablas para pptx
pd.to_pickle(dict(X=X, H=H, D=D, coh_demo=coh_demo, emb=pd.DataFrame(emb), plan_dist=plan_dist, perm=perm, COH=COH, ADOP=ADOP, RZ=RZ, P30=P30,
                  bajas=bajas_mes, susp=susp, recuperadas=recuperadas, cl=cl, dia=dia, ren=ren), f'{OUT}/tablas.pkl')
print(json.dumps(M, ensure_ascii=False, default=str)[:6000])
