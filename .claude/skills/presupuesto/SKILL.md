---
name: presupuesto
description: Presupuesto de contexto — cuánto texto entra siempre (CLAUDE.md, hooks, catálogo de skills) y qué skills pesan más
---
Ejecuta `node .claude/scripts/presupuesto.cjs` desde la raíz del proyecto y muestra su tabla tal cual.
Después, en máximo 3 líneas: qué recortar primero (lo que entra en CADA mensaje pesa más que lo que entra una vez) y por qué.
Los tokens son estimados (caracteres/3.5): no afirmes ahorro real sin medir con el modelo. No edites nada sin OK del dueño.
