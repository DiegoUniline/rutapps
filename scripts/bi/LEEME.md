# Informe BI mensual RutApp (solo lectura)

Ejecución mensual: día 5, 9:00 America/Mexico_City. Analiza el mes anterior completo.

## Pasos
1. Leer memoria del proyecto `informe-bi-mensual.md`.
2. Ejecutar con el conector Supabase (proyecto `amybkerwkybffllaxpnz`, SOLO `execute_sql` con SELECT) estos archivos, en este orden:
   `q_empresas.sql`, `q_mensual.sql`, `q_diario.sql` (salidas grandes: se guardan solas en /tmp/claude-tool-results/…json) y
   `q_mau.sql`, `q_cobros.sql`, `q_usuarios.sql` (salidas cortas: copiar tal cual a raw/mau.txt, raw/cobros.txt, raw/usuarios.txt).
   Para las grandes: `python3 -I extraer.py <json> raw/empresas.txt|mensual.txt|diario.txt <clave>` (clave = nombre de la columna: string_agg o datos).
3. `python3 -I metricas.py RAW OUT <fecha de hoy>` → OUT/metricas.json y tablas.pkl.
4. Escribir OUT/narrativa.json (mismo esquema que el mes anterior, incluidos `scorecard`, `oportunidades_mrr`, `titulos` y `corto` = {titular, que_pasa[3-5], que_hacer[3-4]} en frases cortas y simples; el PDF es CORTO (8 láminas, colores RutApp, nombres de empresas en cada cifra); el texto largo solo va al Excel) con base SOLO en metricas.json y tablas; verificar cada número citado;
   comparar contra el plan del informe anterior (narrativa.json del mes previo en OneDrive «Informes BI Uniline») en `seguimiento_anterior`.
5. `python3 -I excel.py OUT "Informe BI RutApp - <Mes Año>.xlsx"`; `python3 -I informe.py OUT "….pptx" /home/user/rutapps/public/pwa-512x512.png` (presentacion.py = versión larga, ya no se envía); `soffice --headless --convert-to pdf ….pptx`.
   Revisar el PDF como imágenes antes de enviar.
6. Subir los 3 archivos + metricas.json + narrativa.json a OneDrive carpeta «Informes BI Uniline» (copiar a /home/user/… sin espacios para subir por referencia).
7. `python3 -I correo.py OUT <url pptx> <url pdf> <url xlsx> <url carpeta>` y enviar con outlook_send_mail SOLO a diego.leon@uniline.mx,
   asunto «Informe Ejecutivo Mensual | Uniline | <Mes Año>».
Nunca escribir en la BD. Nunca inventar datos: lo que no exista va como N/D con su limitación.
