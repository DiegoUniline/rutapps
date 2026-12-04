"""Cuerpo HTML breve del correo (lo visual va en el PDF). Uso: python correo.py OUT url_pptx url_pdf url_xlsx url_carpeta"""
import sys, json, html, pandas as pd
OUT, up, ud, ux, uc = sys.argv[1:6]
X = pd.read_pickle(f'{OUT}/tablas.pkl')['X']
N = json.load(open(f'{OUT}/narrativa.json')); M = json.load(open(f'{OUT}/metricas.json'))
G, EC, Dm = M['G'], M['EC'], M['D']
e = html.escape
pag = int((X.estado.isin(['Vigente', 'Vigente (gracia)']) & X.pago_alguna_vez).sum()); sus = int((X.estado == 'Suspendida por pago fallido').sum())
k = [('Empresas registradas', f"{len(X):,}"), ('Demos nuevas del mes', str(G['empresas_nuevas'])), ('Clientes pagando', f"{pag} (+{sus} suspendidos por pago)"),
     ('Clientes nuevos / bajas', f"{G['clientes_nuevos']} / {G['bajas']}"), ('Al mes (estimado)', f"${EC['mrr_estimado']:,.0f}"), ('Cobrado en el mes', f"${EC['cobrado_mes']:,.0f}")]
rows = ''.join(f'<tr><td>{e(a)}</td><td><b>{e(b)}</b></td></tr>' for a, b in k)
print(f"<h2>Informe Ejecutivo · RutApp · {e(G['periodo'])}</h2><p><b>{e(N.get('corto', {}).get('titular') or N['titulos'].get('resumen', ''))}</b></p>"
      f"<table>{rows}</table>"
      + ''.join(f"<p>• {e(t)}</p>" for t in N.get('corto', {}).get('que_hacer', [])) +
      f'<h3><a href="{ud}">Abrir el informe visual (PDF)</a></h3>'
      f'<p><a href="{up}">PowerPoint editable</a> · <a href="{ux}">Excel con datos y nombres</a> · <a href="{uc}">Historial de informes</a></p>'
      f"<p><i>Solo lectura de la base RutApp, corte {e(G['corte'])}. Archivos en OneDrive: el conector de correo no permite adjuntos.</i></p>")
