---
name: seguridad-config
description: Revisión de seguridad de la configuración de agentes (hooks, permisos, servidores MCP, secretos) en solo lectura
---
Ejecuta `node .claude/scripts/revisar-config.cjs` desde la raíz del proyecto y muestra la tabla de hallazgos.
Para cada hallazgo ALTA explica en una línea el riesgo real y propone la corrección mínima. No cambies configuración, permisos ni hooks sin OK del dueño.
Es una revisión estática: "sin hallazgos" no prueba que no haya otros riesgos.
