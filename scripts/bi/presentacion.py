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

def slide(title, kicker=None, nota=None, fuente=None):
    s = prs.slides.add_slide(BL); num[0] += 1
    bar = s.shapes.add_shape(MSO_SHAPE.RECTANGLE, 0, 0, Inches(0.18), prs.slide_height); bar.fill.solid(); bar.fill.fore_color.rgb = NAVY; bar.line.fill.background()
    if kicker: tb(s, Inches(0.55), Inches(0.3), Inches(10), Inches(0.35), kicker.upper(), 11, True, TEAL)
    tb(s, Inches(0.55), Inches(0.6), Inches(12.2), Inches(1.0), title, 26, True, NAVY)
    if nota: tb(s, Inches(0.55), Inches(6.72), Inches(11.5), Inches(0.3), nota, 10, False, GRAY)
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

# 2 Resumen ejecutivo (visual)
s = slide(TT.get('resumen', 'Resumen ejecutivo'), 'Resumen ejecutivo')
cw5 = Inches(2.34); xs5 = [Inches(0.55) + i * (cw5 + Inches(0.13)) for i in range(5)]
card(s, xs5[0], Inches(1.7), cw5, Inches(1.9), fmt(G['clientes_cierre']), 'Clientes de pago', f"{G['crecimiento_neto']:+d} netos en el mes", True, TEAL)
card(s, xs5[1], Inches(1.7), cw5, Inches(1.9), fmt(EC['mrr_estimado'], pre='$'), 'MRR estimado', f"{fmt(EC['mrr_en_riesgo_critico_alto'], pre='$')} en riesgo", False, NAVY)
card(s, xs5[2], Inches(1.7), cw5, Inches(1.9), fmt(Dm['conversion_pct'], 1, suf='%'), 'Demo → cliente', f"{fmt(Dm['conversion_si_opera_pct'],1,suf='%')} si opera", True, BLUE)
card(s, xs5[3], Inches(1.7), cw5, Inches(1.9), fmt(G['churn_pct'], 1, suf='%'), 'Churn del mes', f"Prom. 3m {fmt(G['churn_prom3'],1,suf='%')}", False, RED)
card(s, xs5[4], Inches(1.7), cw5, Inches(1.9), f"{EC['cobros_ok']}/{EC['cobros_fallidos']}", 'Cobros ok / fallidos', 'Más fallidos', False, RED)
emb0 = T['emb']; sel_ = emb0[emb0.etapa.isin(['Demo activada', 'Configuración inicial (productos)', 'Primera operación real (≥20 ventas)', 'Contratación de licencia', 'Permanece como cliente'])]
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, ['Demo', 'Configura', 'Opera', 'Contrata', 'Permanece'][::-1], [('Empresas', sel_.empresas.tolist()[::-1])], Inches(0.55), Inches(3.85), Inches(6.3), Inches(3.05), [NAVY], legend=False, gap=30, size=11)
cb0 = H[H.cobrado.notna()]
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, [mes_lbl(m) for m in cb0.mes], [('Cobrado', cb0.cobrado.tolist())], Inches(7.0), Inches(3.85), Inches(5.8), Inches(3.05), [TEAL], legend=False, numfmt='$#,##0', size=10)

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
tb(s, Inches(0.55), Inches(6.4), Inches(12.2), Inches(0.4), 'Prom. 12m y mismo mes del año anterior: N/D, la operación inicia en marzo de 2026. MAU disponible desde agosto de 2026.', 12, False, GRAY)

# 5 Crecimiento
s = slide(TT['crecimiento'], 'Crecimiento de empresas y usuarios')
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, cats, [('Empresas nuevas', H.empresas_nuevas.tolist()), ('Usuarios nuevos', H.usuarios_nuevos.tolist())], Inches(0.55), Inches(1.6), Inches(7.2), Inches(5.2), [NAVY, MUTED])
chart(s, XL_CHART_TYPE.LINE_MARKERS, cats, [('Clientes de pago al cierre', H.clientes_cierre.tolist())], Inches(7.95), Inches(1.6), Inches(4.85), Inches(3.2), [TEAL], legend=True)
card(s, Inches(7.95), Inches(5.0), Inches(2.35), Inches(1.85), fmt(G['clientes_nuevos']), 'Clientes nuevos de pago', f"Prom. 3m {fmt(M['CMP']['clientes_nuevos']['prom_3m'],1)}", G['clientes_nuevos'] >= (M['CMP']['clientes_nuevos']['prom_3m'] or 0), TEAL)
card(s, Inches(10.45), Inches(5.0), Inches(2.35), Inches(1.85), fmt(G['usuarios_activos_mau']), 'Usuarios activos (MAU)', f"de {G['usuarios_total']} registrados", True, NAVY)

# 6 Demos
s = slide(TT['demos'], 'Demos activadas')
D = T['D']
cat6 = ['Sin información', 'Configuró sin operar', 'Operó (≥20 ventas)', 'Contrató']
v6 = [int((~D.configuro & ~D.registro).sum()), int((D.configuro & ~D.opero).sum()), int(D.opero.sum()), int(D.pago_alguna_vez.sum())]
ch6 = chart(s, XL_CHART_TYPE.DOUGHNUT, cat6, [('Empresas', v6)], Inches(0.55), Inches(1.5), Inches(6.2), Inches(5.4), None, labels=True, legend=True, numfmt='0', size=12)
for i, c in enumerate([RED, AMBER, BLUE, TEAL]):
    pt = ch6.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = c
cw6 = Inches(2.9)
card(s, Inches(7.0), Inches(1.6), cw6, Inches(1.6), fmt(Dm['activadas']), 'Demos activadas', f"{Dm['activadas_mes']} en el mes", True)
card(s, Inches(9.95), Inches(1.6), cw6, Inches(1.6), fmt(Dm['sin_info_pct'], 1, suf='%'), 'Nunca registró información', None, False, RED)
card(s, Inches(7.0), Inches(3.35), cw6, Inches(1.6), f"{fmt(Dm['dias_1a_venta_mediana'])} días", 'A la primera venta (mediana)', None, True, BLUE)
card(s, Inches(9.95), Inches(3.35), cw6, Inches(1.6), f"{fmt(Dm['dias_contratar_mediana'])} días", 'A contratar (mediana)', None, True, BLUE)
card(s, Inches(7.0), Inches(5.1), cw6, Inches(1.6), fmt(Dm['abandonaron_antes']), 'Abandonaron antes de terminar', f"de {Dm['demos_con_dato_uso']} con dato de uso", False, AMBER)
card(s, Inches(9.95), Inches(5.1), cw6, Inches(1.6), fmt(Dm['conversion_pct'], 1, suf='%'), 'Conversión demo → cliente', f"Mes: {fmt(Dm['conversion_mes_pct'],1,suf='%')}", True, TEAL)

# 7 Demos sin información
s = slide(TT['demos_sin_info'], 'Demos que nunca registraron información', 'Lista nominal con teléfono y oportunidad de seguimiento: Excel, hoja «Nunca registraron info».')
X = T['X']; D7 = D.copy(); D7['sin'] = ~D7.configuro & ~D7.registro; D7['m'] = D7.alta.map(lambda d: f"{d.year}-{d.month:02d}")
g7 = D7.groupby('m').agg(sin=('sin', 'sum'), tot=('id', 'size')).reset_index()
chart(s, XL_CHART_TYPE.COLUMN_STACKED, [mes_lbl(m) for m in g7.m], [('Sin información', g7.sin.tolist()), ('Registró algo', (g7.tot - g7.sin).tolist())], Inches(0.55), Inches(1.6), Inches(8.6), Inches(5.3), [RED, MUTED], labels=True, gap=45, size=11)
si = X[~X.configuro & ~X.registro]; rec7 = int((pd.to_datetime(si.alta) >= pd.Timestamp(G['corte']) - pd.Timedelta(days=60)).sum())
card(s, Inches(9.4), Inches(1.6), Inches(3.4), Inches(1.6), fmt(len(si)), 'Empresas sin información (histórico)', None, False, RED)
card(s, Inches(9.4), Inches(3.35), Inches(3.4), Inches(1.6), fmt(rec7), 'Registradas en los últimos 60 días', 'Oportunidad alta: llamar', True, AMBER)
card(s, Inches(9.4), Inches(5.1), Inches(3.4), Inches(1.6), fmt(int(g7.sin.iloc[-1])), f"Del mes ({mes_lbl(g7.m.iloc[-1])})", f"de {int(g7.tot.iloc[-1])} demos", False, RED)

# 8 Embudo
s = slide(TT['embudo'], 'Embudo de conversión (cohortes con ≥30 días)')
emb = T['emb']
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, emb.etapa.tolist()[::-1], [('Empresas', emb.empresas.tolist()[::-1])], Inches(0.55), Inches(1.55), Inches(7.6), Inches(5.35), [NAVY], legend=False, gap=25, size=11)
e2 = emb.iloc[1:].copy()
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [e[:28] for e in e2.etapa.tolist()[::-1]], [('Pérdida vs etapa anterior', e2.perdida_vs_anterior.tolist()[::-1])], Inches(8.3), Inches(1.55), Inches(4.5), Inches(5.35), [RED], legend=True, gap=25, size=10)

# 9 Conversión
s = slide(TT['conversion'], 'Conversión de demos a clientes')
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, ['Operó (≥20 ventas)', 'No operó'], [('Conversión %', [Dm['conversion_si_opera_pct'], Dm['conversion_no_opera_pct']])], Inches(0.55), Inches(1.6), Inches(4.6), Inches(5.0), [TEAL], legend=False, numfmt='0.0"%"', gap=50, size=12)
cdm = T['coh_demo']
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, [mes_lbl(c) for c in cdm.cohorte], [('Demos', cdm.demos.tolist()), ('Contrataron', cdm.contrataron.tolist())], Inches(5.4), Inches(1.6), Inches(7.4), Inches(5.3), [MUTED, TEAL])

# 10 Adopción
s = slide(TT['adopcion'], 'Adopción y comportamiento del usuario')
ad = T['ADOP'][~T['ADOP'].modulo.isin(['productos', 'clientes'])].sort_values('pct_clientes')
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, ad.modulo.str.replace('_', ' ').str.capitalize().tolist(), [('% de clientes vigentes que lo usan', ad.pct_clientes.fillna(0).tolist())], Inches(0.55), Inches(1.55), Inches(6.2), Inches(5.35), [BLUE], legend=False, numfmt='0"%"', gap=30, size=10)
dia = T['dia']; dd = dia.tail(60)
chart(s, XL_CHART_TYPE.LINE, [str(d)[5:] for d in dd.fecha], [('Usuarios activos por día', dd.usuarios.tolist())], Inches(6.95), Inches(1.55), Inches(5.85), Inches(2.9), [NAVY], labels=False, legend=True, size=9)
act = AD['actividad']
card(s, Inches(6.95), Inches(4.65), Inches(1.85), Inches(1.9), fmt(AD['dau_prom']), 'DAU promedio', None, True, NAVY)
card(s, Inches(8.95), Inches(4.65), Inches(1.85), Inches(1.9), fmt(AD['mau']), 'MAU', None, True, NAVY)
card(s, Inches(10.95), Inches(4.65), Inches(1.85), Inches(1.9), fmt(AD['stickiness_pct'], 0, suf='%'), 'DAU / MAU', None, True, TEAL)
_unused = ([f"DAU promedio {fmt(AD['dau_prom'],1)} (mes ant. {fmt(AD['dau_prom_prev'],1)}), WAU {fmt(AD['wau_prom'],1)}, MAU {fmt(AD['mau'])}. DAU/MAU {fmt(AD['stickiness_pct'],1,suf='%')}.",
    f"Clientes vigentes: diaria {act.get('Diaria',0)}, semanal {act.get('Semanal',0)}, esporádica {act.get('Esporádica',0)}, sin actividad {act.get('Sin actividad 30 días',0)}.",
    f"Menos usados: {', '.join(ad.head(4).modulo.str.replace('_',' '))}."])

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

# 12 Bajas
s = slide(TT['bajas'], 'Bajas del periodo y motivos', 'Detalle por empresa (permanencia, evolución, causa probable, acción): Excel, hoja «Bajas».')
mot = {'otro_sistema': 'Otro sistema', 'funciones': 'Funciones', 'costo': 'Costo', 'soporte': 'Soporte'}
mc = M['motivos_cancelacion']
ch12 = chart(s, XL_CHART_TYPE.DOUGHNUT, [mot.get(k, k) for k in mc], [('Cancelaciones', list(mc.values()))], Inches(0.55), Inches(1.5), Inches(5.6), Inches(5.4), None, labels=True, legend=True, numfmt='0', size=12)
for i, c in enumerate([RED, AMBER, BLUE, MUTED][:len(mc)]):
    pt = ch12.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = c
card(s, Inches(6.5), Inches(1.6), Inches(3.0), Inches(1.6), fmt(G['bajas']), 'Bajas definitivas del mes', 'Motivo: otro sistema', False, RED)
card(s, Inches(9.75), Inches(1.6), Inches(3.0), Inches(1.6), fmt(len(T['susp'])), 'Suspendidos por pago', 'Temporal, recuperable', False, AMBER)
sp = T['susp'].copy(); bj = pd.concat([T['bajas'], sp])
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [n[:26] for n in bj.nombre.tolist()][::-1], [('Meses como cliente', bj.meses_cliente.round(1).tolist()[::-1])], Inches(6.5), Inches(3.35), Inches(6.3), Inches(3.55), [MUTED], legend=True, numfmt='0.0', gap=30, size=9)

# 13 Permanencia
s = slide(TT['permanencia'], 'Antigüedad y permanencia')
perm = T['perm']; gcols = [c for c in ['Activo', 'Perdido', 'Suspendido (pago)'] if c in perm.columns]
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, perm.rango.astype(str).tolist(), [(c, perm[c].tolist()) for c in gcols], Inches(0.55), Inches(1.6), Inches(7.4), Inches(5.3), [TEAL, RED, AMBER])
rt = PM['ret']; ks = [k for k, v in rt.items() if v[1]]
chart(s, XL_CHART_TYPE.LINE_MARKERS, ['Inicio'] + [f"Mes {k}" for k in ks], [('Retención %', [100] + [rt[k][0] for k in ks])], Inches(8.2), Inches(1.6), Inches(4.6), Inches(3.0), [NAVY], labels=True, legend=True, numfmt='0"%"', size=10)
card(s, Inches(8.2), Inches(4.8), Inches(2.2), Inches(1.9), f"{fmt(PM['antig_med_activos'],1)} m", 'Antigüedad activos (mediana)', None, True, TEAL)
card(s, Inches(10.6), Inches(4.8), Inches(2.2), Inches(1.9), f"{fmt(PM['perm_med_perdidos'],1)} m", 'Permanencia perdidos (mediana)', None, False, RED)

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

# 15 Sin actividad
s = slide(TT['sin_actividad'], 'Uso real de los clientes con licencia vigente', 'Nombres y última actividad: Excel, hoja «Clientes activos».')
vp = X[X.estado.isin(['Vigente', 'Vigente (gracia)']) & X.pago_alguna_vez]
acts = ['Diaria', 'Semanal', 'Esporádica', 'Sin actividad 30 días']; va = [int((vp.actividad == a).sum()) for a in acts]
ch15 = chart(s, XL_CHART_TYPE.DOUGHNUT, acts, [('Clientes', va)], Inches(0.55), Inches(1.5), Inches(5.6), Inches(5.4), None, labels=True, legend=True, numfmt='0', size=12)
for i, c in enumerate([TEAL, BLUE, AMBER, RED]):
    pt = ch15.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = c
sa = vp[vp.dias30.fillna(0) < 4].sort_values('mrr_est')
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [n[:26] for n in sa.nombre], [('MRR est. de clientes con <4 días de uso', sa.mrr_est.tolist())], Inches(6.4), Inches(1.5), Inches(6.4), Inches(5.4), [RED], legend=True, numfmt='$#,##0', gap=30, size=9)

# 16 Riesgo (matriz)
s = slide(TT['riesgo'], 'Clientes en riesgo de abandono', 'Reglas expertas con evidencia (no es probabilidad estadística). Evidencia y acción por empresa: Excel, hoja «Clientes en riesgo».')
RZ = T['RZ']
lv = ['Crítico', 'Alto', 'Medio', 'Bajo']; colr = {'Crítico': RED, 'Alto': AMBER, 'Medio': RGBColor(0xE8, 0xC5, 0x47), 'Bajo': TEAL}
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, lv, [('Clientes', [RK.get(l, 0) for l in lv]), ('MRR (miles)', [round(RZ[RZ.nivel_riesgo == l].mrr_plan.sum() / 1000, 1) for l in lv])], Inches(0.55), Inches(1.6), Inches(5.4), Inches(5.3), [NAVY, MUTED], numfmt='0.#', size=11)
tp = RZ[RZ.nivel_riesgo.isin(['Crítico', 'Alto'])].sort_values('mrr_plan').tail(14)
ch16 = chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [n[:26] for n in tp.nombre], [('MRR en riesgo', tp.mrr_plan.tolist())], Inches(6.2), Inches(1.5), Inches(6.6), Inches(5.4), [RED], legend=False, numfmt='$#,##0', gap=25, size=9)
for i, l in enumerate(tp.nivel_riesgo):
    pt = ch16.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = colr[l]

# 17 Vencimientos
s = slide(TT['vencimientos'], 'Licencias próximas a vencer o renovar', 'Lista con fecha y riesgo: Excel, hoja «Próximos vencimientos».')
card(s, Inches(0.55), Inches(1.6), Inches(2.4), Inches(1.6), str(L['vence_7']), 'En 7 días', None, True, RED)
card(s, Inches(0.55), Inches(3.35), Inches(2.4), Inches(1.6), str(L['vence_15']), 'En 15 días', None, True, AMBER)
card(s, Inches(0.55), Inches(5.1), Inches(2.4), Inches(1.6), str(L['vence_30']), 'En 30 días', None, True, NAVY)
p30 = T['P30'].copy(); p30['f'] = pd.to_datetime(p30.period_end.where(p30.period_end.notna(), p30.fecha_venc))
p30['nr'] = p30.nivel_riesgo.fillna('Bajo').isin(['Crítico', 'Alto'])
fd = p30.groupby(p30.f.dt.strftime('%d-%b')).agg(n=('id', 'size'), r=('nr', 'sum'), mrr=('mrr_est', 'sum')).reset_index()
chart(s, XL_CHART_TYPE.COLUMN_STACKED, fd.f.tolist(), [('Riesgo crítico/alto', fd.r.tolist()), ('Sin riesgo alto', (fd.n - fd.r).tolist())], Inches(3.2), Inches(1.6), Inches(9.6), Inches(5.3), [RED, NAVY], gap=40, size=11)

# 18 Desempeño por plan
s = slide(TT['producto'], 'Desempeño por producto y plan (RutApp)')
pdi = T['plan_dist'].copy()
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, pdi.plan.tolist(), [('MRR estimado', pdi.mrr_estimado.tolist())], Inches(0.55), Inches(1.6), Inches(6.0), Inches(5.2), [NAVY], legend=False, numfmt='$#,##0')
pdi = pdi[['plan', 'empresas', 'usuarios_contratados', 'usuarios_activos_30d', 'uso_%', 'mrr_estimado']]; pdi.columns = ['Plan', 'Empresas', 'Usuarios contratados', 'Usuarios activos', 'Uso %', 'MRR est.']
table(s, pdi, Inches(6.8), Inches(1.6), Inches(6.0), size=11)

# 19 Económico
s = slide(TT['economico'], 'Resultados económicos', 'MRR estimado con precio de lista; cobrado según avisos de Stripe. Cobrado ≠ contratado ≠ recurrente.')
cb = H[H.cobrado.notna()]
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, [mes_lbl(m) for m in cb.mes], [('Cobrado (MXN)', cb.cobrado.tolist())], Inches(0.55), Inches(1.6), Inches(6.2), Inches(3.3), [TEAL], legend=False, numfmt='$#,##0')
chart(s, XL_CHART_TYPE.LINE_MARKERS, [mes_lbl(m) for m in cb.mes], [('Cobros exitosos', cb.cobros_ok.tolist()), ('Cobros fallidos', cb.cobros_fallidos.tolist())], Inches(0.55), Inches(4.95), Inches(6.2), Inches(1.95), [TEAL, RED], labels=False, size=10)
comp = [('MRR vigente', EC['mrr_estimado']), ('En riesgo crít./alto', EC['mrr_en_riesgo_critico_alto']), ('Suspendido por pago', EC['mrr_suspendido_pago']), ('Perdido por bajas', EC['mrr_perdido_bajas']), ('Recuperado', EC['mrr_recuperado'])]
ch19 = chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [c[0] for c in comp][::-1], [('MXN', [c[1] for c in comp][::-1])], Inches(7.0), Inches(1.5), Inches(5.8), Inches(3.4), [NAVY], legend=False, numfmt='$#,##0', gap=30, size=11)
for i, c in enumerate([TEAL, RED, AMBER, RED, NAVY]):
    pt = ch19.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = c
card(s, Inches(7.0), Inches(5.05), Inches(1.85), Inches(1.75), fmt(EC['arr_estimado'] / 1000, pre='$', suf='k'), 'ARR estimado', None, True, NAVY)
card(s, Inches(8.98), Inches(5.05), Inches(1.85), Inches(1.75), fmt(EC['ticket_promedio'], pre='$'), 'Ticket por cobro', None, True, NAVY)
card(s, Inches(10.96), Inches(5.05), Inches(1.85), Inches(1.75), fmt(EC['ltv_estimado'] / 1000, 1, pre='$', suf='k'), 'LTV (hipótesis)', None, True, NAVY)

# 20 Tendencias
s = slide(TT['tendencias'], 'Tendencias históricas')
chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, cats, [('Ventas registradas por los clientes', H.ventas_registradas.tolist())], Inches(0.55), Inches(1.6), Inches(6.2), Inches(5.2), [NAVY], legend=True, numfmt='#,##0')
chart(s, XL_CHART_TYPE.LINE_MARKERS, cats, [('Empresas activas', H.empresas_activas.tolist()), ('MAU', H.mau.tolist())], Inches(6.95), Inches(1.6), Inches(5.85), Inches(5.3), [TEAL, BLUE], labels=True, size=10)

# 21 Diagnóstico (semáforo)
s = slide(TT.get('diagnostico', 'Diagnóstico estratégico'), 'Diagnóstico estratégico', 'Respuestas completas a las 17 preguntas de dirección: Excel, hoja «Diagnóstico».')
semc = {'rojo': RED, 'ambar': AMBER, 'verde': TEAL}
for i, (area, est, dato) in enumerate(N['scorecard']):
    c, r = i % 3, i // 3
    x = Inches(0.55) + c * Inches(4.1); y = Inches(1.6) + r * Inches(1.75)
    bx = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, x, y, Inches(3.95), Inches(1.6)); bx.adjustments[0] = 0.08
    bx.fill.solid(); bx.fill.fore_color.rgb = LIGHT; bx.line.fill.background()
    dot = s.shapes.add_shape(MSO_SHAPE.OVAL, x + Inches(0.2), y + Inches(0.3), Inches(0.45), Inches(0.45)); dot.fill.solid(); dot.fill.fore_color.rgb = semc[est]; dot.line.fill.background()
    tb(s, x + Inches(0.8), y + Inches(0.22), Inches(3.0), Inches(0.5), area, 17, True, NAVY)
    tb(s, x + Inches(0.8), y + Inches(0.8), Inches(3.0), Inches(0.7), dato, 12, False, INK)

# 23 Problemas y oportunidades
s = slide(f"{fmt(sum(o[1] for o in N['oportunidades_mrr']), pre='$')} de MRR mensual en juego con acciones de corto plazo", 'Oportunidades de crecimiento', 'Valores mensuales estimados con precio de lista. Plan con responsables: diapositiva siguiente.')
op = N['oportunidades_mrr']
chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [o[0] for o in op][::-1], [('MRR mensual recuperable / protegible', [o[1] for o in op][::-1])], Inches(0.55), Inches(1.6), Inches(8.2), Inches(5.3), [TEAL], legend=False, numfmt='$#,##0', gap=35, size=13)
card(s, Inches(9.0), Inches(1.6), Inches(3.8), Inches(2.4), fmt(sum(o[1] for o in op), pre='$'), 'MRR en juego con acciones de corto plazo', None, True, TEAL)
card(s, Inches(9.0), Inches(4.2), Inches(3.8), Inches(2.4), f"{round(100 * sum(o[1] for o in op) / max(1, EC['mrr_estimado']))}%", 'Del MRR actual', None, True, NAVY)

# 24 Plan de acción (cronograma)
s = slide(TT['plan'], 'Plan de acción', 'Evidencia, impacto esperado e indicador por acción: Excel, hoja «Plan de acción».')
pl = pd.DataFrame(N['plan']); pl['d'] = pl.plazo.str.extract(r'(\d+)').astype(int)[0]
pl = pl.iloc[::-1]
chp = chart(s, XL_CHART_TYPE.BAR_CLUSTERED, [f"{a} · {p}"[:60] for a, p in zip(pl.area, pl.problema)], [('Plazo (días)', pl.d.tolist())], Inches(0.55), Inches(1.5), Inches(12.25), Inches(5.4), [NAVY], legend=False, numfmt='0" días"', gap=30, size=11)
pc = {'Crítica': RED, 'Alta': AMBER, 'Media': BLUE}
for i, p in enumerate(pl.prioridad):
    pt = chp.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = pc.get(p, NAVY)
tb(s, Inches(9.0), Inches(1.15), Inches(3.8), Inches(0.35), 'Rojo = crítica · Ámbar = alta · Azul = media', 11, True, GRAY, PP_ALIGN.RIGHT)

# 25 Conclusiones
s = slide(TT['conclusiones'], 'Conclusiones y perspectivas', 'Proyección por escenarios sobre el MRR estimado; no es un pronóstico estadístico.')
ch25 = chart(s, XL_CHART_TYPE.COLUMN_CLUSTERED, ['MRR actual', 'Conservador', 'Esperado', 'Optimista'], [('MRR próximo mes', [EC['mrr_estimado'], EC['proyeccion_conservadora'], EC['proyeccion_esperada'], EC['proyeccion_optimista']])], Inches(0.55), Inches(1.6), Inches(7.6), Inches(5.3), [NAVY], legend=False, numfmt='$#,##0', gap=50, size=13)
for i, c in enumerate([MUTED, RED, NAVY, TEAL]):
    pt = ch25.plots[0].series[0].points[i]; pt.format.fill.solid(); pt.format.fill.fore_color.rgb = c
tb(s, Inches(8.5), Inches(1.6), Inches(4.3), Inches(0.4), 'Decisiones de este mes', 16, True, NAVY)
for i, a in enumerate(N['acciones'][:4]):
    y = Inches(2.15) + i * Inches(1.15)
    nb = s.shapes.add_shape(MSO_SHAPE.OVAL, Inches(8.5), y, Inches(0.5), Inches(0.5)); nb.fill.solid(); nb.fill.fore_color.rgb = TEAL; nb.line.fill.background()
    nb.text_frame.text = str(i + 1); r_ = nb.text_frame.paragraphs[0].runs[0]; r_.font.bold = True; r_.font.size = Pt(14); r_.font.color.rgb = RGBColor(255, 255, 255); nb.text_frame.paragraphs[0].alignment = PP_ALIGN.CENTER
    tb(s, Inches(9.15), y - Inches(0.05), Inches(3.65), Inches(1.1), a, 12, False, INK)

prs.save(PPTX); print('pptx ok', PPTX, num[0], 'diapositivas')
