"""Genera el cuerpo HTML del correo. Uso: python correo.py OUT url_pptx url_pdf url_xlsx url_carpeta"""
import sys, json, html
OUT, up, ud, ux, uc = sys.argv[1:6]
N = json.load(open(f'{OUT}/narrativa.json')); M = json.load(open(f'{OUT}/metricas.json'))
e = html.escape
def ul(items): return '<ul>' + ''.join(f'<li>{e(i)}</li>' for i in items) + '</ul>'
b = [f"<h2>Informe Ejecutivo Mensual · RutApp · {e(M['G']['periodo'])}</h2>",
     '<h3>Estado general del negocio</h3>', f"<p>{e(N['estado_general'])}</p>",
     '<h3>Cinco hallazgos principales</h3>', ul(N['hallazgos']),
     '<h3>Cinco alertas importantes</h3>', ul(N['alertas']),
     '<h3>Cinco oportunidades de mejora</h3>', ul(N['oportunidades']),
     '<h3>Acciones prioritarias recomendadas</h3>', ul(N['acciones']),
     '<h3>Conclusión ejecutiva</h3>', f"<p>{e(N['conclusion'])}</p>",
     '<h3>Archivos</h3>', f'<p><a href="{up}">Presentación (PowerPoint)</a> · <a href="{ud}">Presentación (PDF)</a> · <a href="{ux}">Datos analizados (Excel)</a> · <a href="{uc}">Carpeta con el historial de informes</a></p>',
     f"<p><i>Fuente: base de RutApp en modo solo lectura, corte {e(M['G']['corte'])}, sin cuentas internas ni de prueba. MRR estimado con precios de lista; cobrado según avisos de Stripe. Los archivos están en OneDrive porque el conector de correo no permite adjuntos.</i></p>"]
print(''.join(b))
