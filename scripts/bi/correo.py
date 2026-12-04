"""Cuerpo HTML breve del correo (lo visual va en el PDF). Uso: python correo.py OUT url_pptx url_pdf url_xlsx url_carpeta"""
import sys, json, html
OUT, up, ud, ux, uc = sys.argv[1:6]
N = json.load(open(f'{OUT}/narrativa.json')); M = json.load(open(f'{OUT}/metricas.json'))
G, EC, Dm = M['G'], M['EC'], M['D']
e = html.escape
k = [('Clientes de pago', f"{G['clientes_cierre']} ({G['crecimiento_neto']:+d})"), ('MRR estimado', f"${EC['mrr_estimado']:,.0f}"), ('Cobrado', f"${EC['cobrado_mes']:,.0f}"),
     ('Churn', f"{G['churn_pct']}%"), ('Demo → cliente', f"{Dm['conversion_pct']}%"), ('Cobros ok / fallidos', f"{EC['cobros_ok']} / {EC['cobros_fallidos']}")]
rows = ''.join(f'<tr><td>{e(a)}</td><td><b>{e(b)}</b></td></tr>' for a, b in k)
print(f"<h2>Informe Ejecutivo · RutApp · {e(G['periodo'])}</h2><p><b>{e(N['titulos'].get('resumen', ''))}</b></p>"
      f"<table>{rows}</table>"
      f'<h3><a href="{ud}">Abrir el informe visual (PDF)</a></h3>'
      f'<p><a href="{up}">PowerPoint editable</a> · <a href="{ux}">Excel con datos y nombres</a> · <a href="{uc}">Historial de informes</a></p>'
      f"<p><i>Solo lectura de la base RutApp, corte {e(G['corte'])}. Archivos en OneDrive: el conector de correo no permite adjuntos.</i></p>")
