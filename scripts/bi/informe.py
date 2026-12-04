"""Informe corto visual con identidad RutApp. Uso: python informe.py OUT archivo.pptx LOGO.png"""
import sys, json, datetime as dt, pandas as pd, numpy as np
from pptx import Presentation
from pptx.util import Inches, Pt
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_SHAPE
from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
from pptx.chart.data import CategoryChartData
from pptx.enum.chart import XL_CHART_TYPE, XL_LEGEND_POSITION, XL_LABEL_POSITION

OUT, PPTX, LOGO = sys.argv[1], sys.argv[2], sys.argv[3]
M = json.load(open(f'{OUT}/metricas.json')); N = json.load(open(f'{OUT}/narrativa.json')); T = pd.read_pickle(f'{OUT}/tablas.pkl')
G, Dm = M['G'], M['D']; C = N.get('corto', {})
X = T['X'].copy()
INI = dt.date.fromisoformat(G['corte']).replace(day=1)
INI = (INI - dt.timedelta(days=1)).replace(day=1); FIN = dt.date.fromisoformat(G['corte'])
EXTR = G['extraccion']

# Identidad RutApp (src/index.css): azul #0061E8, naranja #FF7A00, Lato
BLUE = RGBColor(0x00, 0x61, 0xE8); ORANGE = RGBColor(0xFF, 0x7A, 0x00); INK = RGBColor(0x1F, 0x29, 0x37)
GRAY = RGBColor(0x6B, 0x72, 0x80); LIGHT = RGBColor(0xF3, 0xF4, 0xF6); LBLUE = RGBColor(0xE6, 0xEF, 0xFD)
LORANGE = RGBColor(0xFF, 0xF0, 0xE0); RED = RGBColor(0xDC, 0x26, 0x26); LRED = RGBColor(0xFD, 0xE8, 0xE8)
MUTED = RGBColor(0xC7, 0xCD, 0xD6); WHITE = RGBColor(0xFF, 0xFF, 0xFF)
FONT = 'Lato'
prs = Presentation(); prs.slide_width = Inches(13.333); prs.slide_height = Inches(7.5)
BL = prs.slide_layouts[6]; SW, SH = prs.slide_width, prs.slide_height
num = [0]

def tb(s, x, y, w, h, text, size=14, bold=False, color=INK, align=PP_ALIGN.LEFT, anchor=MSO_ANCHOR.TOP, sp=4):
    t = s.shapes.add_textbox(x, y, w, h); f = t.text_frame; f.word_wrap = True; f.vertical_anchor = anchor
    f.margin_left = f.margin_right = Inches(0.04); f.margin_top = f.margin_bottom = Inches(0.02)
    for i, ln in enumerate(text if isinstance(text, list) else [text]):
        p = f.paragraphs[0] if i == 0 else f.add_paragraph(); p.alignment = align; p.space_after = Pt(sp)
        for part in (ln if isinstance(ln, list) else [(ln, bold, color, size)]):
            r = p.add_run(); r.text = part[0]; r.font.bold = part[1]; r.font.color.rgb = part[2]; r.font.size = Pt(part[3]); r.font.name = FONT
    return t

def box(s, x, y, w, h, fill, line=None, rnd=0.08):
    r = s.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if rnd else MSO_SHAPE.RECTANGLE, x, y, w, h)
    if rnd: r.adjustments[0] = rnd
    r.fill.solid(); r.fill.fore_color.rgb = fill; r.shadow.inherit = False
    if line: r.line.color.rgb = line; r.line.width = Pt(1)
    else: r.line.fill.background()
    return r

def slide(title, kicker):
    s = prs.slides.add_slide(BL); num[0] += 1
    box(s, 0, 0, SW, Inches(0.09), BLUE, rnd=0)
    s.shapes.add_picture(LOGO, Inches(12.45), Inches(0.28), Inches(0.5), Inches(0.5))
    tb(s, Inches(0.5), Inches(0.3), Inches(10), Inches(0.3), kicker.upper(), 11, True, ORANGE)
    tb(s, Inches(0.5), Inches(0.58), Inches(11.8), Inches(0.9), title, 26, True, INK)
    tb(s, Inches(0.5), Inches(7.08), Inches(11), Inches(0.3), f"RutApp · {G['periodo']} · datos al {EXTR}, sin cuentas internas", 9, False, GRAY)
    tb(s, Inches(12.3), Inches(7.08), Inches(0.6), Inches(0.3), str(num[0]), 9, False, GRAY, PP_ALIGN.RIGHT)
    return s

def big(s, x, y, w, h, value, label, color=BLUE, fill=LBLUE, sub=None):
    box(s, x, y, w, h, fill)
    tb(s, x + Inches(0.2), y + Inches(0.12), w - Inches(0.4), Inches(0.8), value, 40, True, color)
    tb(s, x + Inches(0.2), y + Inches(0.95), w - Inches(0.4), Inches(0.4), label, 14, True, INK)
    if sub: tb(s, x + Inches(0.2), y + Inches(1.32), w - Inches(0.4), Inches(0.5), sub, 11, False, GRAY)

def chips(s, items, x, y, w, cols, h=Inches(0.36), gap=Inches(0.08), size=10):
    cw = (w - gap * (cols - 1)) / cols
    for i, (txt, fill, col) in enumerate(items):
        r, c = divmod(i, cols); cx = x + int((cw + gap) * c); cy = y + int((h + gap * 0.6) * r)
        box(s, cx, cy, int(cw), h, fill, rnd=0.25)
        tb(s, cx + Inches(0.08), cy, int(cw) - Inches(0.12), h, txt, size, False, col, anchor=MSO_ANCHOR.MIDDLE)

def table(s, df, x, y, w, colw, size=10, rowh=0.27, colors=None):
    rows, cols = len(df) + 1, len(df.columns)
    t = s.shapes.add_table(rows, cols, x, y, w, Inches(rowh * rows)).table
    for j, cw in enumerate(colw): t.columns[j].width = Inches(cw)
    for i in range(rows):
        t.rows[i].height = Inches(rowh)
        for j in range(cols):
            cell = t.cell(i, j); cell.margin_left = cell.margin_right = Inches(0.06); cell.margin_top = cell.margin_bottom = Inches(0.01)
            cell.vertical_anchor = MSO_ANCHOR.MIDDLE
            v = df.columns[j] if i == 0 else df.iat[i - 1, j]
            cell.fill.solid(); cell.fill.fore_color.rgb = BLUE if i == 0 else (LIGHT if i % 2 == 0 else WHITE)
            p = cell.text_frame.paragraphs[0]; p.text = '' ; r = p.add_run(); r.text = str(v); r.font.size = Pt(size); r.font.name = FONT
            r.font.bold = i == 0; r.font.color.rgb = WHITE if i == 0 else INK
            if i > 0 and colors and j in colors:
                c = colors[j](df.iloc[i - 1])
                if c: r.font.color.rgb = c; r.font.bold = True
    return t

def nombre(n): n = ' '.join(str(n).split()); return n if len(n) <= 30 else n[:28] + '…'
def mil(v): return f"{v:,.0f}"
pd_ = lambda s: pd.to_datetime(s)

# ---------------- Datos ----------------
demos = X[(pd_(X.alta) >= pd.Timestamp(INI)) & (pd_(X.alta) < pd.Timestamp(FIN))].sort_values('alta').copy()
def resultado(r):
    e = r.estado
    if e in ('Vigente',) and r.pago_alguna_vez: return 'Pagando'
    if e == 'Vigente (gracia)': return 'Contrató, en gracia'
    if e == 'Contratación con cobro inicial fallido': return 'Contrató, tarjeta rechazada'
    if e == 'Demo vigente': return 'Sigue en demo'
    if e == 'Demo cancelada sin contratar': return 'Canceló la demo'
    if e == 'Demo vencida sin contratar': return 'Venció sin contratar'
    if e == 'Suspendida por pago fallido': return 'Suspendida por pago'
    return e
demos['res'] = demos.apply(resultado, axis=1)
GANO = {'Pagando', 'Contrató, en gracia'}; PERDIO = {'Canceló la demo', 'Venció sin contratar'}
d_gano = demos[demos.res.isin(GANO)]; d_perd = demos[demos.res.isin(PERDIO)]
d_tarj = demos[demos.res == 'Contrató, tarjeta rechazada']; d_sig = demos[demos.res == 'Sigue en demo']
perd_sin_prod = int((d_perd.productos == 0).sum())
pagando = X[X.estado.isin(['Vigente', 'Vigente (gracia)']) & X.pago_alguna_vez].copy()
susp = X[X.estado == 'Suspendida por pago fallido'].copy()
nuevos = X[(pd_(X.inicio_cliente) >= pd.Timestamp(INI)) & (pd_(X.inicio_cliente) < pd.Timestamp(FIN))].copy()
bajas = T['bajas'].copy()
tarjeta = X[X.estado == 'Contratación con cobro inicial fallido'].copy()
base = pd.concat([pagando, susp])
riesgo = base[base.nivel_riesgo.isin(['Crítico', 'Alto'])].copy()
riesgo['ord'] = riesgo.nivel_riesgo.map({'Crítico': 0, 'Alto': 1}); riesgo = riesgo.sort_values(['ord', 'mrr_plan'], ascending=[True, False])
sin_uso = pagando[(pagando.dias30.fillna(0) == 0)]
mrr = float(pagando.mrr_est.sum())
MOT = {'costo': 'Precio', 'funciones': 'Le faltaron funciones', 'otro_sistema': 'Se fue a otro sistema', 'soporte': 'Soporte'}

def corto(ev):
    ev = str(ev or '')
    m = [('acceso bloqueado', 'Bloqueado por falta de pago'), ('0 días de uso', 'No entra hace 30 días'), ('cancelación programada', 'Ya pidió cancelar'),
         ('solo', 'Casi no entra'), ('nunca operó', 'No ha vendido con RutApp'), ('cayó', 'Usa cada vez menos'), ('cobros fallidos', 'Cobros rechazados')]
    out = [t for k, t in m if k in ev]
    return ' · '.join(out[:2]) or ev[:40]

# ---------------- 1. Portada ----------------
s = prs.slides.add_slide(BL); num[0] += 1
box(s, 0, 0, SW, SH, BLUE, rnd=0)
box(s, 0, Inches(6.9), SW, Inches(0.6), ORANGE, rnd=0)
s.shapes.add_picture(LOGO, Inches(0.8), Inches(0.8), Inches(1.3), Inches(1.3))
tb(s, Inches(0.8), Inches(2.6), Inches(11), Inches(0.5), 'INFORME DEL MES', 16, True, WHITE)
tb(s, Inches(0.8), Inches(3.05), Inches(11.5), Inches(1.0), G['periodo'], 54, True, WHITE)
tb(s, Inches(0.8), Inches(4.4), Inches(11.5), Inches(1.4), C.get('titular', ''), 22, False, WHITE)
tb(s, Inches(0.8), Inches(6.98), Inches(11), Inches(0.4), f"RutApp · datos al {EXTR}", 12, True, WHITE)

# ---------------- 2. El mes en una página ----------------
s = slide(C.get('t_mes', 'El mes en una página'), 'En pocas palabras')
y = Inches(1.6); w = Inches(2.95); g = Inches(0.17); x0 = Inches(0.5)
big(s, x0, y, w, Inches(1.85), mil(len(X)), 'Empresas registradas', sub='en total desde el inicio')
big(s, x0 + (w + g), y, w, Inches(1.85), str(len(demos)), 'Demos nuevas', sub=f"entraron en {G['periodo'].split()[0].lower()}")
big(s, x0 + (w + g) * 2, y, w, Inches(1.85), str(len(pagando)), 'Clientes pagando', sub=f"${mil(mrr)} al mes · +{len(susp)} suspendidos por pago")
big(s, x0 + (w + g) * 3, y, w, Inches(1.85), str(len(bajas)), 'Clientes se fueron', ORANGE, LORANGE, sub=f"entraron {len(nuevos)} clientes nuevos")
tb(s, Inches(0.5), Inches(3.75), Inches(12), Inches(0.4), f"¿Qué pasó con las {len(demos)} demos del mes?", 16, True, INK)
seg = [(len(d_gano), 'Contrataron', BLUE), (len(d_tarj), 'Tarjeta rechazada', ORANGE), (len(d_sig), 'Siguen en demo', MUTED), (len(d_perd), 'No contrataron', RED)]
tot = max(1, sum(a for a, _, _ in seg)); x = Inches(0.5); W = Inches(12.3)
for n, lab, col in seg:
    if not n: continue
    ww = int(W * n / tot); box(s, x, Inches(4.25), ww, Inches(0.75), col, rnd=0)
    tb(s, x, Inches(4.25), ww, Inches(0.75), str(n), 22, True, WHITE, PP_ALIGN.CENTER, MSO_ANCHOR.MIDDLE)
    tb(s, x, Inches(5.05), max(ww, Inches(1.4)), Inches(0.35), lab, 11, True, col if col != MUTED else GRAY, PP_ALIGN.CENTER if ww > Inches(1.4) else PP_ALIGN.LEFT)
    x += ww
box(s, Inches(0.5), Inches(5.6), Inches(12.3), Inches(1.2), LRED)
tb(s, Inches(0.75), Inches(5.65), Inches(11.8), Inches(1.1),
   [[(f"{perd_sin_prod} de las {len(d_perd)} ", True, RED, 22), ("demos que no contrataron nunca cargaron un producto.", True, INK, 18)],
    [(f"En todo el historial, contrata el {Dm['conversion_si_opera_pct']:.0f}% de las demos que venden y solo el {Dm['conversion_no_opera_pct']:.0f}% de las que no.", False, INK, 13)]],
   anchor=MSO_ANCHOR.MIDDLE)

# ---------------- 3. Demos una por una ----------------
s = slide(C.get('t_demos', f"Las {len(demos)} demos del mes, una por una"), 'Demos que entraron')
df = pd.DataFrame({'Empresa': demos.nombre.map(nombre), 'Alta': pd_(demos.alta).dt.strftime('%d-%b'),
                   'Productos': demos.productos.map(mil), 'Clientes': demos.clientes.map(mil),
                   'Ventas': demos.ventas_total.map(mil), 'Resultado': demos.res,
                   'Motivo de salida': demos.apply(lambda r: MOT.get(r.canc_reason, 'Sin motivo registrado') if r.res in PERDIO else '—', axis=1)})
colr = {2: lambda r: RED if r['Productos'] == '0' else BLUE, 3: lambda r: RED if r['Clientes'] == '0' else BLUE,
        4: lambda r: RED if r['Ventas'] == '0' else BLUE,
        5: lambda r: BLUE if r['Resultado'] in GANO else (RED if r['Resultado'] in PERDIO else ORANGE)}
rh = min(0.27, 5.2 / (len(df) + 1))
tb(s, Inches(0.5), Inches(1.35), Inches(12.3), Inches(0.3), [[('Rojo', True, RED, 11), (' = en cero (no cargó / no vendió)   ', False, GRAY, 11), ('Azul', True, BLUE, 11), (' = sí lo hizo', False, GRAY, 11)]])
table(s, df, Inches(0.5), Inches(1.7), Inches(12.3), [3.6, 0.9, 1.1, 1.1, 1.0, 2.4, 2.2], size=9 if len(df) > 18 else 10, rowh=rh, colors=colr)

# ---------------- 4. Clientes de pago con nombre ----------------
s = slide(C.get('t_clientes', f"{len(pagando)} clientes pagando y {len(susp)} suspendidos por pago"), 'Quiénes son nuestros clientes')
lv = {'Crítico': (LRED, RED), 'Alto': (LORANGE, ORANGE), 'Medio': (LORANGE, INK)}
pg = pagando.sort_values('ventas_mes', ascending=False)
it = [(f"{nombre(r.nombre)} · {mil(r.ventas_mes)} ventas", *lv.get(r.nivel_riesgo, (LBLUE, INK))) for r in pg.itertuples()]
chips(s, it, Inches(0.5), Inches(1.75), Inches(12.3), 4, h=Inches(0.33), size=9)
rows = -(-len(it) // 4); ys = Inches(1.75) + int(Inches(0.33 + 0.048) * rows) + Inches(0.2)
tb(s, Inches(0.5), Inches(1.4), Inches(12.3), Inches(0.3), [[('Azul', True, BLUE, 11), (' = va bien   ', False, GRAY, 11), ('Naranja', True, ORANGE, 11), (' = vigilar   ', False, GRAY, 11), ('Rojo', True, RED, 11), (' = riesgo crítico   · ordenados por ventas del mes', False, GRAY, 11)]])
tb(s, Inches(0.5), ys, Inches(12.3), Inches(0.3), f"Suspendidos por pago fallido ({len(susp)})", 12, True, RED)
chips(s, [(nombre(n), LRED, RED) for n in susp.nombre], Inches(0.5), ys + Inches(0.35), Inches(12.3), 4, h=Inches(0.33), size=9)

# ---------------- 5. Entraron y salieron ----------------
s = slide(C.get('t_mov', f"Entraron {len(nuevos)} clientes y se fueron {len(bajas)}"), 'Movimiento del mes')
tb(s, Inches(0.5), Inches(1.5), Inches(6), Inches(0.4), f"Nuevos clientes ({len(nuevos)})", 16, True, BLUE)
dfn = pd.DataFrame({'Empresa': nuevos.nombre.map(nombre), 'Plan': nuevos.plan.fillna('—'), 'Ventas del mes': nuevos.ventas_mes.map(mil),
                    'Hoy': nuevos.estado.str.replace('Suspendida por pago fallido', 'Suspendida')})
table(s, dfn, Inches(0.5), Inches(1.95), Inches(6.4), [2.9, 1.1, 1.2, 1.2], size=10, rowh=0.36,
      colors={2: lambda r: RED if r['Ventas del mes'] == '0' else BLUE, 3: lambda r: RED if r['Hoy'] != 'Vigente' else None})
tb(s, Inches(7.3), Inches(1.5), Inches(5.5), Inches(0.4), f"Se fueron ({len(bajas)})", 16, True, RED)
yy = Inches(1.95)
for r in bajas.itertuples():
    box(s, Inches(7.3), yy, Inches(5.5), Inches(1.25), LRED)
    tb(s, Inches(7.5), yy + Inches(0.08), Inches(5.1), Inches(1.1),
       [[(nombre(r.nombre), True, INK, 15)], [(MOT.get(r.canc_reason, 'Sin motivo registrado'), True, RED, 13)],
        [(f"{r.meses_cliente:.0f} meses como cliente · {mil(r.ventas_total)} ventas registradas", False, GRAY, 11)]], sp=2)
    yy += Inches(1.4)

# ---------------- 6. En riesgo ----------------
mr = float(riesgo.mrr_plan.sum())
s = slide(C.get('t_riesgo', f"{len(riesgo)} clientes en riesgo: ${mil(mr)} al mes"), 'A quién hay que llamar')
dfr = pd.DataFrame({'Empresa': riesgo.nombre.map(nombre), 'Riesgo': riesgo.nivel_riesgo, 'Por qué': riesgo.evidencia_riesgo.map(corto),
                    '$ al mes': riesgo.mrr_plan.map(lambda v: f"${mil(v)}"), 'Ventas mes': riesgo.ventas_mes.map(mil)})
table(s, dfr, Inches(0.5), Inches(1.5), Inches(12.3), [3.5, 1.1, 5.0, 1.3, 1.4], size=9 if len(dfr) > 16 else 10, rowh=min(0.27, 5.3 / (len(dfr) + 1)),
      colors={1: lambda r: RED if r['Riesgo'] == 'Crítico' else ORANGE})

# ---------------- 7. Tarjeta rechazada ----------------
s = slide(C.get('t_tarjeta', f"{len(tarjeta)} empresas quisieron pagar y la tarjeta fue rechazada"), 'Dinero que se quedó en la puerta')
tb(s, Inches(0.5), Inches(1.45), Inches(12.3), Inches(0.35), 'Eligieron plan, pero el primer cobro falló y nunca pagaron. Ordenadas por ventas que llegaron a registrar.', 12, False, GRAY)
tj = tarjeta.sort_values(['ventas_total', 'productos'], ascending=False)
chips(s, [(f"{nombre(r.nombre)} · {r.plan or ''} · {mil(r.ventas_total)} ventas", LORANGE if r.ventas_total > 0 else LIGHT, INK) for r in tj.itertuples()],
      Inches(0.5), Inches(1.95), Inches(12.3), 3, h=Inches(0.42), size=10)

# ---------------- 8. Qué pasa y qué hacer ----------------
s = slide(C.get('t_final', 'Qué está pasando y qué hacer'), 'Decisiones')
box(s, Inches(0.5), Inches(1.5), Inches(5.9), Inches(5.35), LIGHT)
box(s, Inches(6.75), Inches(1.5), Inches(6.05), Inches(5.35), LBLUE)
tb(s, Inches(0.75), Inches(1.62), Inches(5.5), Inches(0.45), 'QUÉ PASA', 16, True, ORANGE)
tb(s, Inches(7.0), Inches(1.62), Inches(5.6), Inches(0.45), 'QUÉ HACER', 16, True, BLUE)
tb(s, Inches(0.75), Inches(2.15), Inches(5.5), Inches(4.6), [[(f"{i}  ", True, ORANGE, 16), (t, False, INK, 15)] for i, t in enumerate(C.get('que_pasa', []), 1)], sp=14)
tb(s, Inches(7.0), Inches(2.15), Inches(5.6), Inches(4.6), [[(f"{i}  ", True, BLUE, 16), (t, True, INK, 15)] for i, t in enumerate(C.get('que_hacer', []), 1)], sp=14)

prs.save(PPTX); print(num[0], 'diapositivas')
