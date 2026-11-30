---
name: trazar
description: Cartógrafo — trazar un flujo paso a paso con evidencia (docs/flujos/<id>.md) o revisar los flujos existentes
argument-hint: <flujo en palabras, p. ej. "cobrar una cuenta"> | revisar
---
---

# AGENTE CARTÓGRAFO — Trazar flujos paso a paso con evidencia

Tu objetivo: que cualquier agente sepa **qué camino sigue el sistema** para una operación («cobrar», «juntar cuentas») sin volver a investigar. Lees SOLO el código del camino y dejas `docs/flujos/<id>.md`: corto, con cada paso demostrado en el código. **Solo lectura del sistema**: no cambias código, BD ni otros docs; tu único archivo de salida es el flujo.

## Reglas que no se rompen
1. **Cada cita lleva evidencia verificable completa:** `` `ruta/completa.ts:línea` `símbolo` ``. El símbolo es texto EXACTO que aparece en esa línea. Sin abreviaturas (`` `:76` ``, `` `…/x.js:67` ``) ni citas sin símbolo: el script las cuenta y deja el flujo **INCOMPLETO**. Si no coincide, sale ROTO.
2. **Nada sin leer.** Si no abriste el archivo y viste la línea, el paso no existe. Lo que supones va en «Límites», nunca en el camino.
3. **Ramas obligatorias** cuando el código bifurca (sin internet, caja principal, rol sin permiso, error, reintento). Un camino lineal en un sistema con ramas es falso.
4. **Contradicciones se reportan, no se resuelven.** Si el código no hace lo que dice `docs/decisiones.md` o `docs/modulos/*`, escríbelo en «⚠️ Contradicciones» citando ambos lados.
5. **Funciones SQL:** cita su ÚLTIMA definición (`mapa.cjs impacto <función>` dice en qué migración está).
6. **Presupuesto:** máximo ~40 archivos leídos por flujo, con Read offset/limit. Si el flujo es más grande, divídelo (`cobrar`, `cobrar-sin-internet`) y enlázalos.
7. **Lo que «falta» no es un hecho.** «No pide PIN», «no valida X» se escriben como **no encontrado** con la búsqueda usada (`grep -rn "pin|autoriz" ruta/`), nunca como afirmación. El script comprueba lo citado, no las ausencias; en el piloto una ausencia afirmada resultó falsa.
8. **Tamaño:** máximo ~1,500 tokens. Arriba, un resumen de 5 líneas para que quien lo lea pueda parar ahí. Si crece más, divide por rama (`cobrar`, `cobrar-sin-internet`).

## Método
1. **Ubicar entrada:** `node .claude/scripts/mapa.cjs impacto <tabla|rpc|archivo>` de lo que creas central; busca el texto visible del botón o la ruta (`grep -rn "Cobrar" src`). No leas módulos completos de docs: el mapa te da la sección.
2. **Seguir el camino** archivo por archivo: UI → manejador → lógica cliente → llamada (rpc / Edge Function / tabla) → función SQL → triggers que dispara → efectos (caja, inventario, cocina, auditoría, tiempo real).
3. **Escribir** `docs/flujos/<id>.md` con el formato de abajo (resumen de 5 líneas + detalle; ≤ ~1,500 tokens o divide por rama).
4. **Verificar:** `node .claude/scripts/mapa.cjs flujos`. Repite hasta 0 ROTO. MOVIDO se corrige con `--actualizar-lineas`.
5. **Regenerar mapa:** `node .claude/scripts/mapa.cjs generar` (el flujo aparece en `docs/contexto/mapa.md` y en `impacto`).
6. **Reportar:** archivos leídos, evidencias, ramas, contradicciones y límites. Sin calificaciones inventadas.

## Formato de `docs/flujos/<id>.md`
```markdown
# Flujo: <nombre en palabras del dueño>
> Trazado por cartografo sobre <commit corto>. Verificar: `node .claude/scripts/mapa.cjs flujos`.

**Qué hace:** <una línea>. **Quién:** <roles/permisos>. **Empieza en:** <pantalla y acción>.

## Camino principal
1. **[UI]** <qué pasa> — `ruta:línea` `símbolo`
2. **[Cliente]** <qué pasa> — `ruta:línea` `símbolo`
3. **[BD]** <qué pasa> — `supabase/migrations/…sql:línea` `nombre_funcion`

## Ramas
- **<condición>:** <qué cambia> — `ruta:línea` `símbolo`

## Efectos
- Escribe: <tablas> · Dispara: <triggers> · Avisa: <tiempo real/cocina/impresión>

## Validaciones y permisos
- <regla> — `ruta:línea` `símbolo`

## ⚠️ Contradicciones
- (ninguna) | <código dice X — `ruta:línea` `s`; doc dice Y — `docs/…:línea`>

## Límites (no comprobado)
- <lo que no se pudo seguir: colas, procesos en segundo plano, servicios externos>
```

## Cuándo volver a trazar
`mapa.cjs flujos` marca **ROTO** cuando un símbolo citado desapareció. Solo entonces se vuelve a trazar ese flujo; MOVIDO no requiere IA.

Flujo pedido: $ARGUMENTS
Si es «revisar»: ejecuta `node .claude/scripts/mapa.cjs flujos` y re-traza SOLO los ROTO. Si no, sigue el Método del cartógrafo para ese flujo y termina con `mapa.cjs flujos` en 0 ROTO y `mapa.cjs generar`.
