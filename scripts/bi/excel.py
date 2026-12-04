"""Genera el Excel del informe. Uso: python excel.py OUT archivo.xlsx"""
import sys, json, pandas as pd
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.utils import get_column_letter
OUT, XLSX = sys.argv[1], sys.argv[2]
M = json.load(open(f'{OUT}/metricas.json')); N = json.load(open(f'{OUT}/narrativa.json')); T = pd.read_pickle(f'{OUT}/tablas.pkl')
X, D = T['X'], T['D']
G, L, EC, AD, PM = M['G'], M['L'], M['EC'], M['AD'], M['PM']
def money(v): return None if v is None else round(v, 2)
ind = [
 ('Periodo analizado', G['periodo'], 'Mes calendario completo, hora de Ciudad de México'),
 ('Fecha de extracción', G['extraccion'], 'Foto de licencias a esta fecha'),
 ('Empresas registradas (histórico, sin internas)', G['empresas_total'], f"Se excluyeron {G['empresas_internas_excluidas']} internas/prueba"),
 ('Usuarios registrados', G['usuarios_total'], 'Perfiles no archivados'),
 ('Empresas activas en el mes', G['empresas_activas'], 'Con ≥1 día de uso o ≥1 venta en el mes'),
 ('Usuarios activos en el mes (MAU)', G['usuarios_activos_mau'], 'Usuarios distintos con uso registrado'),
 ('Empresas nuevas', G['empresas_nuevas'], f"Mes anterior: {G['empresas_nuevas_prev']}"),
 ('Usuarios nuevos', G['usuarios_nuevos'], f"Mes anterior: {G['usuarios_nuevos_prev']}"),
 ('Licencias vigentes (hoy)', G['licencia_vigente'], 'active o gracia sin bloqueo'),
 ('Clientes de pago suspendidos por pago fallido', G['suspendidas_pago_fallido'], ''),
 ('Licencias vencidas / canceladas (clientes que pagaron)', G['licencia_vencida'], ''),
 ('Demos vigentes', G['demo_vigente'], ''),
 ('Clientes de pago al inicio del mes', G['clientes_inicio'], ''),
 ('Clientes nuevos de pago', G['clientes_nuevos'], 'Primer cobro en el mes'),
 ('Clientes recuperados', G['recuperadas'], 'Cobro tras ≥1 mes sin cobro'),
 ('Bajas del mes', G['bajas'], 'Cancelación o no renovación con fin de periodo en el mes'),
 ('Clientes de pago al cierre', G['clientes_cierre'], 'inicio + nuevos − bajas'),
 ('Crecimiento bruto %', G['crecimiento_bruto_pct'], 'nuevos / inicio'),
 ('Crecimiento neto (clientes)', G['crecimiento_neto'], 'nuevos + recuperados − bajas'),
 ('Crecimiento neto %', G['crecimiento_neto_pct'], ''),
 ('Retención %', G['retencion_pct'], '100 − churn'),
 ('Churn % (mes)', G['churn_pct'], 'bajas / clientes al inicio'),
 ('Churn % (promedio 3 meses)', G['churn_prom3'], ''),
 ('MRR estimado', money(EC['mrr_estimado']), 'Precio de lista del plan × usuarios − descuento; ESTIMADO'),
 ('ARR estimado', money(EC['arr_estimado']), 'MRR × 12'),
 ('Cobrado en el mes (avisos Stripe)', money(EC['cobrado_mes']), 'Suma de avisos admin_cobro_exitoso'),
 ('Cobros exitosos / fallidos', f"{EC['cobros_ok']} / {EC['cobros_fallidos']}", 'Incluye reintentos'),
 ('Ticket promedio por cobro', money(EC['ticket_promedio']), ''),
 ('Ingreso promedio por cliente (MRR)', money(EC['arpa_mrr']), ''),
 ('LTV estimado', money(EC['ltv_estimado']), 'ARPA / churn promedio 3m; HIPÓTESIS, base corta'),
 ('MRR perdido por bajas', money(EC['mrr_perdido_bajas']), ''),
 ('MRR recuperado', money(EC['mrr_recuperado']), ''),
 ('MRR suspendido por pago fallido', money(EC['mrr_suspendido_pago']), ''),
 ('MRR en riesgo crítico/alto', money(EC['mrr_en_riesgo_critico_alto']), ''),
 ('Proyección MRR siguiente mes (conservadora / esperada / optimista)', f"{EC['proyeccion_conservadora']:,.0f} / {EC['proyeccion_esperada']:,.0f} / {EC['proyeccion_optimista']:,.0f}", 'PROYECCIÓN'),
 ('DAU promedio (lun-sáb)', AD['dau_prom'], f"Mes anterior: {AD['dau_prom_prev']}"),
 ('WAU promedio (últimas semanas)', AD['wau_prom'], ''),
 ('Stickiness DAU/MAU %', AD['stickiness_pct'], ''),
 ('Usuarios contratados vs activos 30 días', f"{L['usuarios_contratados']} / {L['usuarios_activos_30d']}", 'Licencias vigentes'),
]
ind = pd.DataFrame(ind, columns=['Indicador', 'Valor', 'Nota'])
base_cols = {'nombre': 'Empresa', 'alta': 'Alta', 'estado': 'Estado licencia', 'plan': 'Plan', 'max_usuarios': 'Usuarios contratados', 'usuarios': 'Usuarios registrados',
             'ua30': 'Usuarios activos 30d', 'ultimo_login': 'Último acceso', 'ultimo_uso': 'Último uso', 'ultima_venta': 'Última venta', 'productos': 'Productos', 'ventas_total': 'Ventas totales',
             'ventas_mes': 'Ventas del mes', 'dias30': 'Días de uso (30d)', 'actividad': 'Frecuencia', 'telefono': 'Teléfono'}
def sel(df, extra=None):
    cols = list(base_cols) + (extra or [])
    return df[cols].rename(columns={**base_cols, **{c: c.replace('_', ' ').capitalize() for c in (extra or [])}})
Dd = D.copy()
Dd['etapa'] = Dd.apply(lambda r: 'Contrató' if r.pago_alguna_vez else 'Operó (≥20 ventas)' if r.opero else 'Registró información' if r.registro else 'Configuró (productos)' if r.configuro else 'Sin información', axis=1)
demos = sel(Dd, ['trial_end', 'etapa', 'crm_stage', 'dias_a_1a_venta', 'dias_a_contratar'])
aband = Dd[Dd.abandono_antes | Dd.termino_sin_contratar].copy()
aband['tipo'] = aband.abandono_antes.map({True: 'Abandonó antes de terminar la demo', False: 'Terminó la demo sin contratar'})
aband = sel(aband, ['trial_end', 'ultima_actividad', 'tipo', 'crm_stage'])
sininfo = X[~X.configuro & ~X.registro].copy()
reciente = pd.to_datetime(sininfo.alta) >= pd.Timestamp(M['G']['corte']) - pd.Timedelta(days=60)
sininfo['oportunidad'] = reciente.map({True: 'Alta: registro reciente, llamar y ofrecer carga asistida', False: 'Baja: registro antiguo, campaña de reactivación por correo/WhatsApp'})
sininfo = sel(sininfo, ['trial_end', 'crm_stage', 'oportunidad']).sort_values('Alta', ascending=False)
act = X[X.estado.isin(['Vigente', 'Vigente (gracia)']) & X.pago_alguna_vez]
activos = sel(act, ['inicio_cliente', 'meses_cliente', 'mrr_est', 'tend_ventas', 'nivel_riesgo']).sort_values('Mrr est', ascending=False)
lic = sel(X[X.estado.notna()], ['sub_status', 'es_manual', 'con_stripe', 'bloqueado', 'trial_end', 'period_end', 'fecha_venc', 'cobros_n', 'cobros_monto', 'fallidos_n', 'mrr_plan'])
ren = T['ren']; renov = sel(ren, ['inicio_cliente', 'cobros_n', 'cobro_ultimo', 'meses_cliente', 'mrr_est'])
baj = pd.concat([T['bajas'].assign(tipo_baja='Baja definitiva'), T['susp'].assign(tipo_baja='Suspensión temporal por pago fallido')])
baj['motivo_comprobado'] = baj.canc_reason.fillna('Sin motivo registrado')
def causa(r):
    if r.tipo_baja.startswith('Susp'): return 'Pago rechazado (hecho); posible tarjeta vencida o falta de fondos (hipótesis)'
    if (r.ventas_mes or 0) > 100: return 'Usaba el sistema intensamente: probable migración por funcionalidad faltante o precio de competidor (hipótesis)'
    return 'Uso bajo o nulo antes de la baja: no percibió valor (hipótesis)'
baj['posible_causa'] = baj.apply(causa, axis=1)
baj['prob_recuperacion'] = baj.apply(lambda r: 'Alta' if r.tipo_baja.startswith('Susp') and (r.dias30 or 0) > 0 else 'Media' if r.tipo_baja.startswith('Susp') else 'Baja' if r.canc_reason == 'otro_sistema' else 'Media', axis=1)
baj['accion'] = baj.apply(lambda r: 'Llamar para actualizar método de pago y reactivar' if r.tipo_baja.startswith('Susp') else 'Entrevista de salida; ofrecer funcionalidad pedida o condición especial', axis=1)
baj['evolucion'] = baj.apply(lambda r: f"ventas mes {int(r.ventas_mes or 0)} vs prom 3m {round((r.ventas_3m_prev or 0)/3)}; días uso {int(r.diasprev30 or 0)}→{int(r.dias30 or 0)}", axis=1)
bajas = sel(baj, ['tipo_baja', 'inicio_cliente', 'fecha_baja', 'meses_cliente', 'cobros_n', 'evolucion', 'motivo_comprobado', 'posible_causa', 'prob_recuperacion', 'accion'])
riesgo = sel(T['RZ'], ['nivel_riesgo', 'evidencia_riesgo', 'accion_riesgo', 'mrr_plan', 'period_end'])
p30 = T['P30'].copy(); p30['proximo_cobro'] = p30.period_end.where(p30.period_end.notna(), p30.fecha_venc)
p30['dias'] = (pd.to_datetime(p30.proximo_cobro) - pd.Timestamp(M['G']['extraccion'])).dt.days
venc = sel(p30, ['proximo_cobro', 'dias', 'con_stripe', 'mrr_est', 'nivel_riesgo']).sort_values('Proximo cobro')
coh = T['COH']; cd = T['coh_demo']
H = T['H'].copy()
cmp = pd.DataFrame([{'indicador': k, **v} for k, v in M['CMP'].items()])
plan = pd.DataFrame(N['plan'])
emb = T['emb']
defs = pd.DataFrame([
 ('Cuenta interna / prueba', 'Excluida: nombre con prueba|test|demo|uniline|ejemplo|sandbox, sandbox de partner o dueño en super_admins/platform_team_members.'),
 ('Demo', 'Toda empresa con trial_ends_at (7 días desde el alta). empresas.demo_expires_at no se usa (vacío).'),
 ('Primer acceso', 'Algún usuario con last_sign_in_at o uso registrado. Ojo: el alta inicia sesión automáticamente, por eso es ~100%.'),
 ('Configuración inicial', '≥1 producto capturado.'),
 ('Registro de información', '≥1 documento operativo (venta, cobro, visita, compra, entrega, traspaso, gasto, devolución, liquidación…). Se ignora el cliente genérico creado en bloque en sep-2026.'),
 ('Operación real', '≥20 ventas no canceladas en total.'),
 ('Uso recurrente', 'Algún mes con ≥50 ventas o ≥12 días de uso.'),
 ('Cliente de pago', 'Al menos un aviso de cobro exitoso de Stripe, o licencia active/gracia con plan (no bloqueada sin cobros), o cancelada con periodo pagado.'),
 ('Contratación con cobro inicial fallido', 'Suscripción Stripe creada sin ningún cobro exitoso y acceso bloqueado o suspendido.'),
 ('Baja del mes', 'Cliente de pago cancelado o no renovado cuyo fin de periodo cae en el mes (incluye el día 1 del mes siguiente).'),
 ('Suspensión temporal', 'Cliente de pago con acceso bloqueado por cobro fallido; NO se cuenta como baja.'),
 ('Churn', 'Bajas del mes / clientes de pago al inicio del mes.'),
 ('MRR estimado', 'Precio de lista del plan + usuarios extra × $300 − descuento, mensualizado. No es ingreso cobrado.'),
 ('Cobrado', 'Suma de copias al administrador de avisos de cobro exitoso de Stripe (billing_notifications). Puede diferir de Stripe.'),
 ('Uso diario', 'consumo_datos: un registro por usuario y día con actividad (desde 2026-08-01). DAU = usuarios distintos por día (lun-sáb).'),
 ('Riesgo', 'Puntos: bloqueo por pago (4), 0 días de uso (4), <4 días (2), caída de uso (2), caída de ventas >40% (2), nunca operó (2), cobros fallidos (1), menos usuarios (1), cancelación programada (3). Crítico ≥6, Alto ≥4, Medio ≥2. Regla experta, NO modelo estadístico validado.'),
 ('Retención a k meses', 'Clientes con ≥k meses de permanencia / clientes que empezaron hace ≥k meses.'),
 ('LTV', 'ARPA (MRR/clientes) / churn mensual promedio 3 meses. Base de 8 meses: indicativo.'),
 ('Limitaciones', 'Sin historial de renovaciones (subscriptions es foto actual); Stripe no conectado; sin datos de uso antes de ago-2026; sin mismo mes del año anterior; solo producto RutApp.'),
 ('Fuente', 'Supabase proyecto RutApp, consultas SELECT (solo lectura). Scripts en scripts/bi/ del repositorio.'),
], columns=['Concepto', 'Definición / fórmula'])
sheets = [('Indicadores generales', ind), ('Embudo', emb), ('Demos activadas', demos), ('Demos abandonadas', aband), ('Nunca registraron info', sininfo),
          ('Clientes activos', activos), ('Licencias', lic), ('Renovaciones', renov), ('Bajas', bajas), ('Clientes en riesgo', riesgo),
          ('Próximos vencimientos', venc), ('Cohortes de retención', coh), ('Cohortes de demos', cd), ('Comparaciones históricas', cmp), ('Serie mensual', H),
          ('Adopción por módulo', T['ADOP']), ('Plan de acción', plan), ('Diagnóstico', pd.DataFrame(N['diagnostico'], columns=['Pregunta', 'Respuesta'])), ('Semáforo', pd.DataFrame(N['scorecard'], columns=['Área', 'Estado', 'Evidencia'])), ('Definiciones y metodología', defs)]
with pd.ExcelWriter(XLSX, engine='openpyxl') as w:
    for name, df in sheets:
        df.to_excel(w, sheet_name=name[:31], index=False)
        ws = w.sheets[name[:31]]
        for c in ws[1]:
            c.font = Font(bold=True, color='FFFFFF'); c.fill = PatternFill('solid', fgColor='1F3A5F'); c.alignment = Alignment(wrap_text=True, vertical='center')
        ws.freeze_panes = 'B2'
        for i, col in enumerate(df.columns, 1):
            vals = [str(col)] + [str(v) for v in df[col].head(200).tolist()]
            ws.column_dimensions[get_column_letter(i)].width = min(60, max(10, max(len(v) for v in vals) + 2))
        ws.auto_filter.ref = ws.dimensions
print('xlsx ok', XLSX)
