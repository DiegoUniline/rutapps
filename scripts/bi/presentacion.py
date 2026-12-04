"""Genera la presentación ejecutiva (16:9) con gráficas nativas editables. Uso: python presentacion.py OUT archivo.pptx"""
import sys, json, pandas as pd, numpy as np
from pptx import Presentation
from pptx.util import Inches, Pt, Emu
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION

OUT, PPTX = sys.argv[1], sys.argv[2]
M = json.load(open(f'{OUT}/metricas.json')); N = json.load(open(f'{OUT}/narrativa.json')); T = pd.read_pickle(f'{OUT}/tablas.pkl')
G, Dm, L, EC, AD, PM, RK = M['G'], M['D'], M['L'], M['EC'], M['AD'], M['PM'], M['RK']
TT = N['titulos']
NAVY = RGBColor(0x14, 0x2B, 0x4C); INK = RGBColor(0x22, 0x2B, 0x36); GRAY = RGBColor(0x6B, 0x76, 0x84); LIGHT = RGBColor(0xEE, 0xF1, 0xF5)
TEAL = RGBColor(0x0E, 0x8C, 0x7F); RED = RGBColor(0xC8, 0x3E, 0x3E); AMBER = RGBColor(0xD9, 0x8E, 0x04); BLUE = RGBColor(0x2F, 0x6D, 0xB5); MUTED = RGBColor(0xA9, 0xB4, 0xC2)
FONT = 'Calibri'
prs = Presentation(); prs.slide_width = Inches(13.333); prs.slide_height = Inches(7.5)
BL = prs.slide_layouts[6]
W = prs.slide_width
num = [0]

def fmt(v, d=0, pre='', suf=''):
    if v is None or (isinstance(v, float) and np.isnan(v)): return 'N/D'
    return f"{pre}{v:,.{d}f}{suf}"

def tb(s, x, y, w, h, text, size=14, bold=False, color=INK, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP):
    t = s.shapes.add_textbox(x, y, w, h); f = t.text_frame; f.word_wrap = True; f.vertical_anchor = anchor
    f.margin_left = f.margin_right = Inches(0.05)
    lines = text if isinstance(text, list) else [text]
    for i, ln in enumerate(lines):
        p = f.paragraphs[0] if i == 0 else f.add_paragraph()
        r = p.add_run(); r.text = ln; r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = color; r.font.name = FONT; p.alignment = align
        p.space_after = Pt(6)
    return t

def slide(title, kicker=None, fuente=None):
    s = prs.slides.add_slide(BL); num[0] += 1
    bar = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(0.18), prs.slide_height); bar.fill.solid(); bar.fill.fore_color.rgb = NAVY; bar.line.fill.background()
    if kicker: tb(s, Inches(0.55), Inches(0.3), Inches(10), Inches(0.35), kicker.upper(), 11, True, TEAL)
    tb(s, Inches(0.55), Inches(0.6), Inches(12.2), Inches(1.0), title, 26, True, NAVY)
    tb(s, Inches(0.55), Inches(7.0), Inches(10), Inches(0.35), fuente or f"Fuente: base RutApp (solo lectura), corte {G['corte']}. Sin cuentas internas.", 9, False, GRAY)
    tb(s, Inches(12.2), Inches(7.0), Inches(0.8), Inches(0.35), str(num[0]), 9, False, GRAY, PP_ALIGN.RIGHT)
    return s

def card(s, x, y, w, h, value, label, delta=None, good=True, accent=NAVY):
    r = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, w, h); r.adjustments[0] = 0.08
    r.fill.solid(); r.fill.fore_color.rgb = LIGHT; r.line.fill.background(); r.shadow.inherit = False
    tb(s, x + Inches(0.15), y + Inches(0.12), w - Inches(0.3), Inches(0.7), value, 28, True, accent)
    tb(s, x + Inches(0.15), y + Inches(0.8), w - Inches(0.3), Inches(0.6), label, 12, False, INK)
    if delta: tb(s, x + Inches(0.15), y + h - Inches(0.45), w - Inches(0.3), Inches(0.35), delta, 11, True, TEAL if good else RED)

def style_chart(ch, legend=True, size=11):
    ch.font.size = Pt(size); ch.font.name = FONT; ch.font.color.rgb = INK
    ch.has_legend = legend
    if legend: ch.legend.position = XL_LEGEND_POSITION.BOTTOM; ch.legend.include_in_layout = False; ch.legend.font.size = Pt(size)
    try:
        ch.value_axis.has_major_gridlines = True; ch.value_axis.major_gridlines.format.line.color.rgb = RGBColor(0xE3, 0xE7, 0xEC)
        ch.value_axis.format.line.fill.background(); ch.value_axis.tick_labels.font.size = Pt(size); ch.category_axis.tick_labels.font.size = Pt(size)
        ch.category_axis.format.line.color.rgb = MUTED
    except Exception: pass

def chart(s, kind, cats, series, x, y, w, h, colors=None, labels=True, legend=None, numfmt='#,##0', gap=60, size=11):
    cd = CategoryChartData(); cd.categories = cats
    for n, vals in series: cd.add_series(n, [None if (v is None or (isinstance(v, float) and np.isnan(v))) else v for v in vals])
    gf = s.shapes.add_chart(kind, x, y, w, h, cd); ch = gf.chart
    style_chart(ch, legend if legend is not None else len(series) > 1, size)
    for i, ser in enumerate(ch.series):
        col = (colors or [NAVY, TEAL, AMBER, RED, BLUE])[i % len(colors or [1, 2, 3, 4, 5])]
        if kind in (XL_CHART_TYPE.LINE_MARKERS, XL_CHART_TYPE.LINE):
            ser.format.line.color.rgb = col; ser.format.line.width = Pt(2.5); ser.smooth = False
            try: ser.marker.format.fill.solid(); ser.marker.format.fill.fore_color.rgb = col; ser.marker.format.line.color.rgb = col
            except Exception: pass
        else:
            ser.format.fill.solid(); ser.format.fill.fore_color.rgb = col
    if kind in (XL_CHART_TYPE.COLUMN_CLUSTERED, XL_CHART_TYPE.BAR_CLUSTERED, XL_CHART_TYPE.COLUMN_STACKED, XL_CHART_TYPE.BAR_STACKED):
        ch.plots[0].gap_width = gap
        if kind in (XL_CHART_TYPE.COLUMN_CLUSTERED, XL_CHART_TYPE.BAR_CLUSTERED): ch.plots[0].overlap = -10
    if labels:
        pl = ch.plots[0]; pl.has_data_labels = True; dl = pl.data_labels; dl.number_format = numfmt; dl.number_format_is_linked = False; dl.font.size = Pt(size - 1); dl.font.color.rgb = INK
    return ch

def table(s, df, x, y, w, h=None, size=11, colw=None, header=NAVY, fills=None):
    rows, cols = df.shape[0] + 1, df.shape[1]
    gt = s.shapes.add_table(rows, cols, x, y, w, h or Inches(0.38) * rows).table
    for j, c in enumerate(df.columns):
        cell = gt.cell(0, j); cell.text = str(c); cell.fill.solid(); cell.fill.fore_color.rgb = header
        p = cell.text_frame.paragraphs[0]; p.runs[0].font.size = Pt(size); p.runs[0].font.bold = True; p.runs[0].font.color.rgb = RGBColor(255, 255, 255); p.runs[0].font.name = FONT
    for i in range(df.shape[0]):
        for j in range(cols):
            v = df.iat[i, j]; cell = gt.cell(i + 1, j)
            cell.text = '' if v is None or (isinstance(v, float) and np.isnan(v)) else (f"{v:,.0f}" if isinstance(v, (int, float, np.integer, np.floating)) and not isinstance(v, bool) else str(v))
            cell.fill.solid(); cell.fill.fore_color.rgb = RGBColor(255, 255, 255) if i % 2 == 0 else LIGHT
            if fills: 
                fc = fills(i, j, v)
                if fc is not None: cell.fill.fore_color.rgb = fc
            r = cell.text_frame.paragraphs[0].runs
            if r: r[0].font.size = Pt(size); r[0].font.color.rgb = INK; r[0].font.name = FONT
            cell.margin_top = cell.margin_bottom = Inches(0.03)
    if colw:
        for j, cw in enumerate(colw): gt.columns[j].width = Inches(cw)
    return gt

def bullets(s, x, y, w, h, items, size=15, color=INK, mark='•'):
    tb(s, x, y, w, h, [f"{mark} {t}" for t in items], size, False, color)

H = T['H']; mes_lbl = lambda m: ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'][int(m[5:7]) - 1] + ' ' + m[2:4]
cats = [mes_lbl(m) for m in H.mes]

# 1 Portada
s = prs.slides.add_slide(BL); num[0] += 1
bg = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, W, prs.slide_height); bg.fill.solid(); bg.fill.fore_color.rgb = NAVY; bg.line.fill.background()
ac = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, Inches(0.8), Inches(2.6), Inches(1.2), Inches(0.08)); ac.fill.solid(); ac.fill.fore_color.rgb = TEAL; ac.line.fill.background()
tb(s, Inches(0.8), Inches(1.4), Inches(11), Inches(1.0), 'UNILINE · RUTAPP', 16, True, RGBColor(0x9F, 0xD8, 0xD0))
tb(s, Inches(0.8), Inches(2.9), Inches(11.5), Inches(1.6), 'Informe Ejecutivo Mensual de Business Intelligence', 40, True, RGBColor(255, 255, 255))
tb(s, Inches(0.8), Inches(4.5), Inches(11), Inches(0.6), f"{G['periodo']} · Corte {G['corte']} · Datos extraídos el {G['extraccion']}", 18, False, RGBColor(0xD6, 0xDE, 0xE8))
tb(s, Inches(0.8), Inches(6.3), Inches(11.5), Inches(0.6), 'Confidencial. Uso interno de dirección. Hechos, hipótesis y proyecciones se identifican como tales.', 12, False, RGBColor(0xA9, 0xB4, 0xC2))

# 2 Resumen ejecutivo
s = slide('Resumen ejecutivo', 'Lo esencial del mes')
tb(s, Inches(0.55), Inches(1.55), Inches(12.2), Inches(1.1), N['estado_general'], 17, True, INK)
bullets(s, Inches(0.55), Inches(2.85), Inches(12.2), Inches(4), N['resumen'], 16)

# 3 Estado general
s = slide(TT['estado'], 'Estado general del negocio')
cw, chh = Inches(2.95), Inches(1.75); xs = [Inches(0.55) + i * (cw + Inches(0.15)) for i in range(4)]
card(s, xs[0], Inches(1.7), cw, chh, fmt(G['clientes_cierre']), 'Clientes de pago al cierre', f"+{G['crecimiento_neto']} netos ({fmt(G['crecimiento_neto_pct'],1,suf='%')})", True)
card(s, xs[1], Inches(1.7), cw, chh, fmt(EC['mrr_estimado'], pre='$'), 'MRR estimado (MXN)', f"ARR {fmt(EC['arr_estimado'], pre='$')}", True)
card(s, xs[2], Inches(1.7), cw, chh, fmt(G['churn_pct'], 1, suf='%'), 'Churn del mes', f"Promedio 3m: {fmt(G['churn_prom3'],1,suf='%')}", False, RED)
card(s, xs[3], Inches(1.7), cw, chh, fmt(G['empresas_activas']), 'Empresas con uso en el mes', f"de {G['empresas_total']} registradas", True)
card(s, xs[0], Inches(3.65), cw, chh, fmt(G['empresas_nuevas']), 'Empresas nuevas (demos)', f"Prom. 3m {fmt(G['empresas_nuevas_prom3'],1)}", G['empresas_nuevas'] >= (G['empresas_nuevas_prom3'] or 0))
card(s, xs[1], Inches(3.65), cw, chh, fmt(EC['cobrado_mes'], pre='$'), 'Cobrado (avisos Stripe)', f"{fmt(M['CMP']['cobrado']['var_mes_ant_pct'],1,suf='%')} vs mes anterior", True)
card(s, xs[2], Inches(3.65), cw, chh, f"{EC['cobros_ok']} / {EC['cobros_fallidos']}", 'Cobros exitosos / fallidos', 'Más fallidos que exitosos' if EC['cobros_fallidos'] > EC['cobros_ok'] else None, False, RED)
card(s, xs[3], Inches(3.65), cw, chh, fmt(RK.get('Crítico', 0) + RK.get('Alto', 0)), 'Clientes en riesgo crítico/alto', f"{fmt(EC['mrr_en_riesgo_critico_alto'], pre='$')} de MRR", False, RED)
tb(s, Inches(0.55), Inches(5.6), Inches(12.2), Inches(1.2), f"Licencias vigentes hoy: {G['licencia_vigente']}. Clientes de pago suspendidos por pago fallido: {G['suspendidas_pago_fallido']}. Demos vigentes: {G['demo_vigente']}. Vencidas o canceladas: {G['licencia_vencida']}. MRR = estimado con precio de lista; cobrado = avisos de Stripe.", 13, False, GRAY)

# 4 Indicadores principales (comparativo)
s = slide(TT['kpis'], 'Indicadores principales')
nm = {'empresas_nuevas': 'Empresas nuevas', 'usuarios_nuevos': 'Usuarios nuevos', 'empresas_activas': 'Empresas activas', 'ventas_registradas': 'Ventas registradas por clientes',
      'mau': 'Usuarios activos (MAU)', 'clientes_nuevos': 'Clientes nuevos de pago', 'bajas': 'Bajas', 'cobrado': 'Cobrado (MXN)', 'cobros_fallidos': 'Cobros fallidos'}
rows = []
for k, v in M['CMP'].items():
    vv = v['var_mes_ant_pct']; arrow = '' if vv is None else ('▲ ' if vv > 0 else '▼ ' if vv < 0 else '= ')
    rows.append([nm[k], fmt(v['actual']), fmt(v['mes_anterior']), '' if vv is None else f"{arrow}{vv:+.1f}%", fmt(v['prom_3m'], 1), fmt(v['prom_6m'], 1), 'N/D', 'N/D'])
df = pd.DataFrame(rows, columns=['Indicador', G['periodo'], 'Mes anterior', 'Var. %', 'Prom. 3m', 'Prom. 6m', 'Prom. 12m', 'Mismo mes año ant.'])
neg_good = {'Bajas', 'Cobros fallidos'}
def fill_var(i, j, v):
    if j != 3 or not v: return None
    up = v.startswith('▲'); bad = (rows[i][0] in neg_good) == up
    return RGBColor(0xFB, 0xE4, 0xE4) if bad and not v.startswith('=') else RGBColor(0xDF, 0xF3, 0xEF) if not v.startswith('=') else None
table(s, df, Inches(0.55), Inches(1.7), Inches(12.2), size=13, colw=[3.4, 1.4, 1.4, 1.3, 1.2, 1.2, 1.1, 1.2], fills=fill_var)
tb(s, Inches(0.55), Inches(6.1), Inches(12.2), Inches(0.8), 'Prom. 12m y mismo mes del año anterior: N/D, la operación inicia en marzo de 2026. MAU disponible desde agosto de 2026.', 12, False, GRAY)

# 5 Crecimiento
s = slide(TT['crecimiento'], 'Crecimiento de empresas y usuarios')
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, cats, [('Empresas nuevas', H.empresas_nuevas.tolist()), ('Usuarios nuevos', H.usuarios_nuevos.tolist())], Inches(0.55), Inches(1.6), Inches(7.2), Inches(5.2), [NAVY, MUTED])
chart(s, XL_CHART_TYPE.LINE_MARKERS, cats, [('Clientes de pago al cierre', H.clientes_cierre.tolist())], Inches(7.95), Inches(1.6), Inches(4.85), Inches(3.2), [TEAL], legend=True)
tb(s, Inches(7.95), Inches(5.0), Inches(4.85), Inches(1.8), [f"Clientes nuevos de pago en el mes: {G['clientes_nuevos']} (prom. 3m {fmt(M['CMP']['clientes_nuevos']['prom_3m'],1)}).", f"Usuarios registrados: {G['usuarios_total']}; activos en el mes: {fmt(G['usuarios_activos_mau'])}."], 13)

# 6 Demos
s = slide(TT['demos'], 'Demos activadas')
D = T['D']
cat6 = ['Sin información', 'Configuró sin operar', 'Operó (≥20 ventas)', 'Contrató']
v6 = [int((~D.configuro & ~D.registro).sum()), int((D.configuro & ~D.opero).sum()), int(D.opero.sum()), int(D.pago_alguna_vez.sum())]
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, cat6, [('Empresas', v6)], Inches(0.55), Inches(1.6), Inches(6.6), Inches(4.0), [NAVY], legend=False, gap=40, size=12)
ystats = [f"Demos activadas (histórico): {Dm['activadas']}; en el mes: {Dm['activadas_mes']}.", f"Nunca iniciaron sesión: {Dm['nunca_acceso']} (el alta inicia sesión sola: el acceso no prueba uso).",
          f"Iniciaron sesión sin registrar nada: {Dm['acceso_sin_registro']}.", f"Abandonaron antes de terminar la demo: {Dm['abandonaron_antes']} de {Dm['demos_con_dato_uso']} con dato de uso (desde ago).",
          f"Terminaron la demo sin contratar: {Dm['terminaron_sin_contratar']}. Demo vigente: {Dm['vigentes']}.", f"Contrataron: {Dm['contrataron']}; de ellas {Dm['convirtieron_despues']} después de vencer la demo.",
          f"Días a la primera venta: mediana {fmt(Dm['dias_1a_venta_mediana'])}, promedio {fmt(Dm['dias_1a_venta_prom'],1)}.", f"Días a contratar: mediana {fmt(Dm['dias_contratar_mediana'])}, promedio {fmt(Dm['dias_contratar_prom'],1)}."]
bullets(s, Inches(7.4), Inches(1.6), Inches(5.4), Inches(5.2), ystats, 13)
tb(s, Inches(0.55), Inches(5.8), Inches(6.6), Inches(1.0), f"Conversión demo → cliente: {fmt(Dm['conversion_pct'],1,suf='%')} (demos terminadas). Cohorte del mes: {fmt(Dm['conversion_mes_pct'],1,suf='%')}.", 15, True, NAVY)

# 7 Demos sin información
s = slide(TT['demos_sin_info'], 'Demos que nunca registraron información')
X = T['X']; si = X[~X.configuro & ~X.registro].copy(); si = si.sort_values('alta', ascending=False)
top = si.head(12)[['nombre', 'alta', 'ultimo_login', 'estado', 'crm_stage']].copy()
top['oportunidad'] = np.where(pd.to_datetime(top.alta) >= pd.Timestamp(G['corte']) - pd.Timedelta(days=60), 'Alta: llamar', 'Baja: campaña')
top.columns = ['Empresa', 'Activación', 'Última actividad', 'Estado', 'CRM', 'Seguimiento']
top['CRM'] = top['CRM'].fillna('sin registro')
table(s, top, Inches(0.55), Inches(1.6), Inches(12.2), size=11, colw=[3.8, 1.3, 1.5, 2.7, 1.4, 1.5])
tb(s, Inches(0.55), Inches(6.45), Inches(12.2), Inches(0.5), f"Total histórico sin información: {len(si)} empresas ({fmt(Dm['sin_info_pct'],1,suf='%')} de las demos). Lista completa con teléfono en el Excel, hoja «Nunca registraron info».", 12, True, NAVY)

# 8 Embudo
s = slide(TT['embudo'], 'Embudo de conversión (cohortes con ≥30 días)')
emb = T['emb']
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, emb.etapa.tolist()[::-1], [('Empresas', emb.empresas.tolist()[::-1])], Inches(0.55), Inches(1.55), Inches(7.6), Inches(5.35), [NAVY], legend=False, gap=25, size=11)
e2 = emb.iloc[1:].copy(); worst = e2.sort_values('perdida_vs_anterior', ascending=False).head(3)
lines = [f"{r.etapa}: pasa el {fmt(r['conv_vs_anterior_%'],1,suf='%')} (se pierden {int(r.perdida_vs_anterior)})" for _, r in worst.iterrows()]
tb(s, Inches(8.4), Inches(1.6), Inches(4.4), Inches(0.4), 'Mayores pérdidas', 15, True, NAVY)
bullets(s, Inches(8.4), Inches(2.1), Inches(4.4), Inches(2.6), lines, 13)
tb(s, Inches(8.4), Inches(4.6), Inches(4.4), Inches(2.2), [f"De cada 100 empresas registradas, {fmt(emb.iloc[-1]['conv_vs_registro_%'],1)} siguen como clientes.", f"{M['pagan_sin_operar']} empresas contrataron sin llegar a operar: el embudo anidado no las cuenta en las etapas finales.", 'Razones posibles (hipótesis): demo de 7 días corta, carga de catálogo manual, sin acompañamiento ni llamada comercial.'], 12, False, INK)

# 9 Conversión
s = slide(TT['conversion'], 'Conversión de demos a clientes')
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, ['Operó (≥20 ventas)', 'No operó'], [('Conversión %', [Dm['conversion_si_opera_pct'], Dm['conversion_no_opera_pct']])], Inches(0.55), Inches(1.6), Inches(4.6), Inches(5.0), [TEAL], legend=False, numfmt='0.0"%"', gap=50, size=12)
cdm = T['coh_demo']
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, [mes_lbl(c) for c in cdm.cohorte], [('Demos', cdm.demos.tolist()), ('Contrataron', cdm.contrataron.tolist())], Inches(5.4), Inches(1.6), Inches(7.4), Inches(3.6), [MUTED, TEAL])
tb(s, Inches(5.4), Inches(5.35), Inches(7.4), Inches(1.4), [f"Conversión global {fmt(Dm['conversion_pct'],1,suf='%')}; cohorte del mes {fmt(Dm['conversion_mes_pct'],1,suf='%')}.", 'Hecho: la operación real separa a quien compra de quien no. Hipótesis: el valor se percibe solo cuando el equipo de ruta usa la app con clientes reales.'], 13)

# 10 Adopción
s = slide(TT['adopcion'], 'Adopción y comportamiento del usuario')
ad = T['ADOP'][~T['ADOP'].modulo.isin(['productos', 'clientes'])].sort_values('pct_clientes')
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, ad.modulo.str.replace('_', ' ').str.capitalize().tolist(), [('% de clientes vigentes que lo usan', ad.pct_clientes.fillna(0).tolist())], Inches(0.55), Inches(1.55), Inches(6.2), Inches(5.35), [BLUE], legend=False, numfmt='0"%"', gap=30, size=10)
dia = T['dia']; dd = dia.tail(60)
chart(s, XL_CHART_TYPE.LINE, [str(d)[5:] for d in dd.fecha], [('Usuarios activos por día', dd.usuarios.tolist())], Inches(6.95), Inches(1.55), Inches(5.85), Inches(2.9), [NAVY], labels=False, legend=True, size=9)
act = AD['actividad']
tb(s, Inches(6.95), Inches(4.6), Inches(5.85), Inches(2.3), [f"DAU promedio {fmt(AD['dau_prom'],1)} (mes ant. {fmt(AD['dau_prom_prev'],1)}), WAU {fmt(AD['wau_prom'],1)}, MAU {fmt(AD['mau'])}. DAU/MAU {fmt(AD['stickiness_pct'],1,suf='%')}.",
    f"Clientes vigentes: diaria {act.get('Diaria',0)}, semanal {act.get('Semanal',0)}, esporádica {act.get('Esporádica',0)}, sin actividad {act.get('Sin actividad 30 días',0)}.",
    f"Menos usados: {', '.join(ad.head(4).modulo.str.replace('_',' '))}."], 12)

# 11 Licencias + renovaciones (cascada)
s = slide(TT['licencias'], 'Estado del licenciamiento y renovaciones')
ini, nu, rec, baj = L['activas_inicio'], L['nuevas'], L['reactivadas'], G['bajas']; fin = ini + nu + rec - baj
cats11 = ['Inicio de mes', 'Nuevas', 'Reactivadas', 'Bajas', 'Cierre']
base = [0, ini, ini + nu, ini + nu + rec - baj, 0]; up = [ini, nu, rec, 0, fin]; down = [0, 0, 0, baj, 0]
ch = chart(s, XL_CHART_TYPE.COLUMN_STACKED, cats11, [('base', base), ('Aumento', up), ('Disminución', down)], Inches(0.55), Inches(1.6), Inches(6.8), Inches(5.2), [RGBColor(255, 255, 255), TEAL, RED], labels=False, legend=False, gap=50, size=12)
ch.series[0].format.fill.background()
for i, ser in enumerate(list(ch.series)[1:], 1):
    for j, p in enumerate(ser.points):
        val = (up if i == 1 else down)[j]
        if val:
            p.data_label.has_text_frame = True; p.data_label.text_frame.text = str(val); p.data_label.position = XL_LABEL_POSITION.INSIDE_END
            p.data_label.text_frame.paragraphs[0].runs[0].font.color.rgb = RGBColor(255, 255, 255); p.data_label.text_frame.paragraphs[0].runs[0].font.bold = True
for j in (0, 4): ch.series[1].points[j].format.fill.solid(); ch.series[1].points[j].format.fill.fore_color.rgb = NAVY
card(s, Inches(7.6), Inches(1.6), Inches(2.55), Inches(1.6), str(L['renovadas']), 'Renovaciones cobradas', f"Tasa {fmt(L['tasa_renovacion_pct'],1,suf='%')}", True, TEAL)
card(s, Inches(10.25), Inches(1.6), Inches(2.55), Inches(1.6), f"{L['canceladas']} / {L['no_renovadas']}", 'Cancelaciones / no renovadas', None, False, RED)
card(s, Inches(7.6), Inches(3.35), Inches(2.55), Inches(1.6), str(L['suspendidas_pago']), 'Clientes suspendidos por pago (temporal)', None, False, AMBER)
card(s, Inches(10.25), Inches(3.35), Inches(2.55), Inches(1.6), str(int((X.estado == 'Contratación con cobro inicial fallido').sum())), 'Contrataciones con 1er cobro fallido', None, False, RED)
tb(s, Inches(7.6), Inches(5.15), Inches(5.2), Inches(1.7), ['Voluntaria = solicitud de cancelación; vencimiento/no renovación = fin de periodo sin cobro; suspensión temporal = bloqueo por pago fallido (no es baja).', f"Usuarios contratados {L['usuarios_contratados']} vs activos 30 días {L['usuarios_activos_30d']}."], 11, False, GRAY)

# 12 Bajas
s = slide(TT['bajas'], 'Bajas del periodo')
bj = pd.concat([T['bajas'].assign(t='Baja'), T['susp'].assign(t='Suspensión')])
bj = bj[['nombre', 't', 'plan', 'inicio_cliente', 'fecha_baja', 'meses_cliente', 'cobros_n', 'ventas_mes', 'dias30', 'canc_reason']].copy()
bj.columns = ['Empresa', 'Tipo', 'Plan', 'Cliente desde', 'Baja / fin', 'Meses', 'Cobros', 'Ventas mes', 'Días uso 30d', 'Motivo comprobado']
bj['Motivo comprobado'] = bj['Motivo comprobado'].fillna('—'); bj['Meses'] = bj['Meses'].map(lambda v: f"{v:.1f}")
table(s, bj.head(11), Inches(0.55), Inches(1.55), Inches(12.2), size=10, colw=[3.0, 1.1, 1.0, 1.2, 1.1, 0.8, 0.8, 1.0, 1.0, 1.2])
tb(s, Inches(0.55), Inches(6.2), Inches(12.2), Inches(0.75), f"Patrón: {len(T['bajas'])} bajas definitivas (motivo comprobado: otro sistema) y {len(T['susp'])} suspensiones por pago. La mayoría de los suspendidos nunca superó 20 ventas (hipótesis: no percibieron valor). Detalle, causa probable y acción por empresa en el Excel.", 12, False, INK)

# 13 Permanencia
s = slide(TT['permanencia'], 'Antigüedad y permanencia')
perm = T['perm']; gcols = [c for c in ['Activo', 'Perdido', 'Suspendido (pago)'] if c in perm.columns]
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, perm.rango.astype(str).tolist(), [(c, perm[c].tolist()) for c in gcols], Inches(0.55), Inches(1.6), Inches(7.4), Inches(5.2), [TEAL, RED, AMBER])
rt = PM['ret']
tb(s, Inches(8.2), Inches(1.6), Inches(4.6), Inches(5.2), [f"Antigüedad clientes activos: promedio {fmt(PM['antig_prom_activos'],1)} meses, mediana {fmt(PM['antig_med_activos'],1)}.",
    f"Permanencia clientes perdidos: promedio {fmt(PM['perm_prom_perdidos'],1)}, mediana {fmt(PM['perm_med_perdidos'],1)} meses.", f"Etapa de mayor abandono: {PM['etapa_mayor_abandono']}.",
    'Retención: ' + ', '.join(f"{k} m {fmt(v[0],1,suf='%')} (n={v[1]})" for k, v in rt.items() if v[1]) + '. 12 y 24 meses: N/D.',
    f"Retención tras la primera renovación: {fmt(PM['ret_tras_1a_renov_pct'],1,suf='%')}."], 13)

# 14 Cohortes (mapa de calor)
s = slide(TT['cohortes'], 'Cohortes de retención por mes de inicio como cliente')
coh = T['COH'].copy(); mcols = [c for c in coh.columns if c.startswith('M')]
coh['cohorte'] = coh.cohorte.map(mes_lbl)
disp = coh[['cohorte', 'clientes'] + mcols].copy(); disp.columns = ['Cohorte', 'Clientes'] + [f"Mes {c[1:]}" for c in mcols]
def heat(i, j, v):
    if j < 2 or v is None or v == '' or (isinstance(v, float) and np.isnan(v)): return None
    x = float(v) / 100
    return RGBColor(int(0xFB - (0xFB - 0x0E) * x), int(0xE4 - (0xE4 - 0x8C) * x), int(0xE4 - (0xE4 - 0x7F) * x))
for c in disp.columns[2:]: disp[c] = disp[c].map(lambda v: None if v is None or (isinstance(v, float) and np.isnan(v)) else float(v))
table(s, disp, Inches(0.55), Inches(1.6), Inches(12.2), size=12, fills=heat)
tb(s, Inches(0.55), Inches(5.9), Inches(12.2), Inches(0.9), '% de clientes de cada cohorte que siguen activos k meses después de su primer cobro. Cohortes pequeñas (1–9 clientes): leer como tendencia, no como tasa estable. Celdas vacías = aún sin datos.', 12, False, GRAY)

# 15 Sin actividad
s = slide(TT['sin_actividad'], 'Empresas con licencia vigente y sin actividad')
vp = X[X.estado.isin(['Vigente', 'Vigente (gracia)']) & X.pago_alguna_vez]
sa = vp[(vp.dias30.fillna(0) < 4)].sort_values('dias30')[['nombre', 'plan', 'dias30', 'ultimo_uso', 'ultima_venta', 'ventas_total', 'mrr_est']].copy()
sa.columns = ['Empresa', 'Plan', 'Días uso 30d', 'Último uso', 'Última venta', 'Ventas totales', 'MRR est.']
table(s, sa.head(11), Inches(0.55), Inches(1.6), Inches(12.2), size=11, colw=[3.8, 1.3, 1.3, 1.5, 1.5, 1.4, 1.4])
tb(s, Inches(0.55), Inches(6.3), Inches(12.2), Inches(0.6), f"{int((vp.dias30.fillna(0)==0).sum())} clientes vigentes con 0 días de uso y {int(((vp.dias30.fillna(0)>0)&(vp.dias30<4)).sum())} con uso esporádico. Licencia vigente no significa uso.", 12, True, NAVY)

# 16 Riesgo (matriz)
s = slide(TT['riesgo'], 'Clientes en riesgo de abandono')
RZ = T['RZ']
lv = ['Crítico', 'Alto', 'Medio', 'Bajo']; colr = {'Crítico': RED, 'Alto': AMBER, 'Medio': RGBColor(0xE8, 0xC5, 0x47), 'Bajo': TEAL}
for i, l in enumerate(lv):
    card(s, Inches(0.55), Inches(1.6) + i * Inches(1.3), Inches(2.4), Inches(1.15), str(RK.get(l, 0)), f"{l} · {fmt(RZ[RZ.nivel_riesgo==l].mrr_plan.sum(), pre='$')} MRR", None, True, colr[l])
rt_ = RZ[RZ.nivel_riesgo.isin(['Crítico', 'Alto'])].head(10)[['nombre', 'nivel_riesgo', 'evidencia_riesgo', 'mrr_plan']].copy()
rt_['evidencia_riesgo'] = rt_.evidencia_riesgo.str.slice(0, 70); rt_.columns = ['Empresa', 'Riesgo', 'Evidencia principal', 'MRR']
table(s, rt_, Inches(3.15), Inches(1.6), Inches(9.65), size=10, colw=[2.8, 0.9, 5.0, 0.95], fills=lambda i, j, v: (RGBColor(0xFB, 0xE4, 0xE4) if v == 'Crítico' else RGBColor(0xFD, 0xF0, 0xD5) if v == 'Alto' else None) if j == 1 else None)
tb(s, Inches(3.15), Inches(6.35), Inches(9.65), Inches(0.6), 'Clasificación por reglas expertas con evidencia (no es una probabilidad estadística). Acción recomendada por empresa en el Excel.', 11, False, GRAY)

# 17 Vencimientos
s = slide(TT['vencimientos'], 'Licencias próximas a vencer o renovar')
card(s, Inches(0.55), Inches(1.6), Inches(2.4), Inches(1.5), str(L['vence_7']), 'En 7 días', None, True, RED)
card(s, Inches(0.55), Inches(3.25), Inches(2.4), Inches(1.5), str(L['vence_15']), 'En 15 días', None, True, AMBER)
card(s, Inches(0.55), Inches(4.9), Inches(2.4), Inches(1.5), str(L['vence_30']), 'En 30 días', None, True, NAVY)
p30 = T['P30'].copy(); p30['f'] = p30.period_end.where(p30.period_end.notna(), p30.fecha_venc)
p30 = p30.sort_values('f')[['nombre', 'plan', 'f', 'con_stripe', 'nivel_riesgo', 'mrr_est']].copy(); p30['con_stripe'] = p30.con_stripe.map({1: 'Automático (Stripe)', 0: 'Manual'})
p30['nivel_riesgo'] = p30.nivel_riesgo.fillna('—'); p30.columns = ['Empresa', 'Plan', 'Fecha', 'Cobro', 'Riesgo', 'MRR est.']
table(s, p30.head(11), Inches(3.15), Inches(1.6), Inches(9.65), size=10, colw=[3.3, 1.1, 1.3, 1.7, 1.0, 1.25])
tb(s, Inches(3.15), Inches(6.35), Inches(9.65), Inches(0.6), 'Fechas de Stripe = próximo cobro automático. Priorizar las que tienen riesgo crítico o alto antes de su fecha.', 11, False, GRAY)

# 18 Desempeño por plan
s = slide(TT['producto'], 'Desempeño por producto y plan (RutApp)')
pdi = T['plan_dist'].copy()
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, pdi.plan.tolist(), [('MRR estimado', pdi.mrr_estimado.tolist())], Inches(0.55), Inches(1.6), Inches(6.0), Inches(5.2), [NAVY], legend=False, numfmt='$#,##0')
pdi = pdi[['plan', 'empresas', 'usuarios_contratados', 'usuarios_activos_30d', 'uso_%', 'mrr_estimado']]; pdi.columns = ['Plan', 'Empresas', 'Usuarios contratados', 'Usuarios activos', 'Uso %', 'MRR est.']
table(s, pdi, Inches(6.8), Inches(1.6), Inches(6.0), size=11)
tb(s, Inches(6.8), Inches(5.0), Inches(6.0), Inches(1.8), ['Solo hay datos del producto RutApp; otros sistemas de Uniline no están en esta base.', 'Uso > 100% = más usuarios activos que contratados (revisar cobro de usuarios extra).'], 12, False, GRAY)

# 19 Económico
s = slide(TT['economico'], 'Resultados económicos')
cb = H[H.cobrado.notna()]
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, [mes_lbl(m) for m in cb.mes], [('Cobrado (MXN)', cb.cobrado.tolist())], Inches(0.55), Inches(1.6), Inches(6.2), Inches(3.4), [TEAL], legend=False, numfmt='$#,##0')
chart(s, XL_CHART_TYPE.LINE_MARKERS, [mes_lbl(m) for m in cb.mes], [('Cobros exitosos', cb.cobros_ok.tolist()), ('Cobros fallidos', cb.cobros_fallidos.tolist())], Inches(0.55), Inches(5.0), Inches(6.2), Inches(1.95), [TEAL, RED], labels=False, size=10)
ecl = [('MRR estimado', fmt(EC['mrr_estimado'], pre='$')), ('ARR estimado', fmt(EC['arr_estimado'], pre='$')), ('Cobrado en el mes', fmt(EC['cobrado_mes'], pre='$')),
       ('Ingresos de nuevos clientes*', fmt(EC['ingresos_nuevos_avisos'], pre='$')), ('Ingresos de renovaciones*', fmt(EC['ingresos_renovacion_avisos'], pre='$')),
       ('MRR perdido por bajas', fmt(EC['mrr_perdido_bajas'], pre='$')), ('MRR recuperado', fmt(EC['mrr_recuperado'], pre='$')), ('MRR suspendido por pago', fmt(EC['mrr_suspendido_pago'], pre='$')),
       ('MRR en riesgo crítico/alto', fmt(EC['mrr_en_riesgo_critico_alto'], pre='$')), ('Ticket promedio por cobro', fmt(EC['ticket_promedio'], pre='$')), ('Ingreso promedio por cliente', fmt(EC['arpa_mrr'], pre='$')),
       ('LTV estimado (hipótesis)', fmt(EC['ltv_estimado'], pre='$')), ('Proyección MRR próximo mes', f"{fmt(EC['proyeccion_conservadora'], pre='$')} – {fmt(EC['proyeccion_optimista'], pre='$')}")]
table(s, pd.DataFrame(ecl, columns=['Concepto', 'MXN']), Inches(7.0), Inches(1.55), Inches(5.8), h=Inches(0.33) * 14, size=10, colw=[3.6, 2.2])
tb(s, Inches(7.0), Inches(6.68), Inches(5.8), Inches(0.35), '*Avisos de cobro enlazados por correo del cliente (parcial). Cobrado ≠ contratado ≠ recurrente.', 9, False, GRAY)

# 20 Tendencias
s = slide(TT['tendencias'], 'Tendencias históricas')
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, cats, [('Ventas registradas por los clientes', H.ventas_registradas.tolist())], Inches(0.55), Inches(1.6), Inches(6.2), Inches(5.2), [NAVY], legend=True, numfmt='#,##0')
chart(s, XL_CHART_TYPE.LINE_MARKERS, cats, [('Empresas activas', H.empresas_activas.tolist()), ('MAU', H.mau.tolist())], Inches(6.95), Inches(1.6), Inches(5.85), Inches(3.6), [TEAL, BLUE], labels=True, size=10)
tb(s, Inches(6.95), Inches(5.35), Inches(5.85), Inches(1.5), ['Anomalía: la serie de uso diario inicia en agosto (antes no se registraba).', 'Estacionalidad: N/D con 9 meses de historia; noviembre-diciembre suele mover el volumen de distribución.'], 12, False, GRAY)

# 21-22 Diagnóstico
qa = N['diagnostico']
for k, part in enumerate([qa[:9], qa[9:]]):
    s = slide('Diagnóstico estratégico' + (' (1/2)' if k == 0 else ' (2/2)'), 'Respuestas a las preguntas de dirección')
    for i, (q, a) in enumerate(part):
        col = i % 2; row = i // 2
        x = Inches(0.55) + col * Inches(6.2); y = Inches(1.5) + row * Inches(1.08)
        tb(s, x, y, Inches(6.0), Inches(0.35), q, 13, True, NAVY)
        tb(s, x, y + Inches(0.33), Inches(6.0), Inches(0.75), a, 11, False, INK)

# 23 Problemas y oportunidades
s = slide(TT['problemas'], 'Principales problemas y oportunidades')
tb(s, Inches(0.55), Inches(1.6), Inches(6.0), Inches(0.4), 'Problemas detectados', 16, True, RED)
for i, (p, ev) in enumerate(N['problemas']):
    y = Inches(2.05) + i * Inches(0.78)
    tb(s, Inches(0.55), y, Inches(6.0), Inches(0.3), p, 13, True, INK); tb(s, Inches(0.55), y + Inches(0.3), Inches(6.0), Inches(0.45), ev, 11, False, GRAY)
tb(s, Inches(6.9), Inches(1.6), Inches(5.9), Inches(0.4), 'Oportunidades de crecimiento', 16, True, TEAL)
bullets(s, Inches(6.9), Inches(2.05), Inches(5.9), Inches(4.0), N['oportunidades'], 13)
tb(s, Inches(6.9), Inches(6.2), Inches(5.9), Inches(0.6), TT['oportunidades'], 13, True, TEAL)

# 24 Plan de acción
s = slide(TT['plan'], 'Plan de acción')
pl = pd.DataFrame(N['plan'])[['problema', 'accion', 'area', 'prioridad', 'indicador', 'plazo']]
pl.columns = ['Problema', 'Acción recomendada', 'Responsable', 'Prioridad', 'Indicador', 'Plazo']
table(s, pl, Inches(0.55), Inches(1.5), Inches(12.2), size=10, colw=[2.4, 4.2, 1.7, 0.9, 2.1, 0.9],
      fills=lambda i, j, v: (RGBColor(0xFB, 0xE4, 0xE4) if v == 'Crítica' else RGBColor(0xFD, 0xF0, 0xD5) if v == 'Alta' else None) if j == 3 else None)
tb(s, Inches(0.55), Inches(6.55), Inches(12.2), Inches(0.4), N['seguimiento_anterior'] + ' Evidencia e impacto esperado por acción en el Excel.', 10, False, GRAY)

# 25 Conclusiones
s = slide(TT['conclusiones'], 'Conclusiones y perspectivas')
tb(s, Inches(0.55), Inches(1.6), Inches(7.4), Inches(3.2), N['conclusion'], 16, False, INK)
tb(s, Inches(0.55), Inches(4.7), Inches(7.4), Inches(0.4), 'Acciones prioritarias', 15, True, NAVY)
bullets(s, Inches(0.55), Inches(5.1), Inches(7.4), Inches(1.9), N['acciones'][:3], 12)
for i, (lab, v, c) in enumerate([('Conservador', EC['proyeccion_conservadora'], RED), ('Esperado', EC['proyeccion_esperada'], NAVY), ('Optimista', EC['proyeccion_optimista'], TEAL)]):
    card(s, Inches(8.3), Inches(1.6) + i * Inches(1.55), Inches(4.5), Inches(1.4), fmt(v, pre='$'), f"MRR próximo mes · escenario {lab.lower()} (proyección)", None, True, c)
tb(s, Inches(8.3), Inches(6.3), Inches(4.5), Inches(0.6), 'Proyección por escenarios sobre el MRR estimado; no es un pronóstico estadístico.', 10, False, GRAY)
prs.save(PPTX); print('pptx ok', PPTX, num[0], 'diapositivas')
