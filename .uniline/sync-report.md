# Revisión de actualización de Uniline Agents

Esta es una propuesta en GitHub; no sustituye validaciones ni autoriza publicar.

- Fuente: `DiegoUniline/unilineagents` revisión `10396aafd349d0c25974efd07da70c00b48829da`
- Archivos nuevos: 54
- Archivos actualizados automáticamente (sin personalización): 25
- Ya coincidentes: 408
- Archivos diferentes preservados para revisión: 2

## Archivos agregados
- `.claude/agents/evaluador.md`
- `.claude/cerebro/README.md`
- `.claude/cerebro/biblioteca/entidades/_catalogo.json`
- `.claude/cerebro/biblioteca/entidades/categoria.json`
- `.claude/cerebro/biblioteca/entidades/marca.json`
- `.claude/cerebro/biblioteca/entidades/producto.json`
- `.claude/cerebro/biblioteca/entidades/unidad.json`
- `.claude/cerebro/biblioteca/ganchos.json`
- `.claude/cerebro/cerebro.cjs`
- `.claude/cerebro/pruebas/cerebro.test.cjs`
- `.claude/cerebro/pruebas/demo.cjs`
- `.claude/cerebro/recetas/lotes.json`
- `.claude/hooks/memoria.cjs`
- `.claude/scripts/contexto.cjs`
- `.claude/scripts/instintos.cjs`
- `.claude/scripts/presupuesto.cjs`
- `.claude/scripts/revisar-config.cjs`
- `.claude/skills/aprendizaje-verificable/SKILL.md`
- `.claude/skills/aprendizaje-verificable/references/registro.md`
- `.claude/skills/calidad/SKILL.md`
- `.claude/skills/catalogos-conectados/SKILL.md`
- `.claude/skills/catalogos-conectados/agents/openai.yaml`
- `.claude/skills/cerebro/SKILL.md`
- `.claude/skills/clasificacion-hallazgos/SKILL.md`
- `.claude/skills/clasificacion-hallazgos/references/rubrica.md`
- `.claude/skills/contexto-eficiente/SKILL.md`
- `.claude/skills/continuidad-proyecto/SKILL.md`
- `.claude/skills/continuidad-proyecto/references/checkpoint-esquema.md`
- `.claude/skills/evaluacion-agente/SKILL.md`
- `.claude/skills/evaluacion-ux-movil/SKILL.md`
- `.claude/skills/evaluacion-ux-movil/references/plantilla-auditoria.md`
- `.claude/skills/evaluar/SKILL.md`
- `.claude/skills/ingenieria-software/SKILL.md`
- `.claude/skills/ingenieria-software/agents/openai.yaml`
- `.claude/skills/integridad-operaciones/SKILL.md`
- `.claude/skills/integridad-operaciones/agents/openai.yaml`
- `.claude/skills/memoria-asociativa/SKILL.md`
- `.claude/skills/memoria-asociativa/references/formato-grafo.md`
- `.claude/skills/mobile-ux-architect/SKILL.md`
- `.claude/skills/mobile-ux-architect/references/auditoria-evidencia.md`
- `.claude/skills/mobile-ux-architect/references/patrones-moviles.md`
- `.claude/skills/mobile-ux-architect/references/reglas-implementacion.md`
- `.claude/skills/mobile-ux-architect/scripts/revisar-movil.cjs`
- `.claude/skills/presupuesto/SKILL.md`
- `.claude/skills/seguridad-config/SKILL.md`
- `.claude/skills/supabase-saas-enterprise/SKILL.md`
- `.claude/skills/supabase-saas-enterprise/references/arquitectura-datos.md`
- `.claude/skills/supabase-saas-enterprise/references/evaluaciones.md`
- `.claude/skills/supabase-saas-enterprise/references/flujos-empresariales.md`
- `.claude/skills/supabase-saas-enterprise/references/operacion-entrega.md`
- `.claude/skills/supabase-saas-enterprise/references/rendimiento-realtime.md`
- `.claude/skills/supabase-saas-enterprise/references/seguridad-acceso.md`
- `.claude/skills/ux-ui-jerarquia-saas/SKILL.md`
- `.claude/skills/ux-ui-jerarquia-saas/references/auditoria.md`

## Archivos actualizados
- `.claude/agents/arquitecto.md`
- `.claude/agents/auditor.md`
- `.claude/agents/desarrollador.md`
- `.claude/agents/qa.md`
- `.claude/core/principios.md`
- `.claude/hooks/recordatorio.cjs`
- `.claude/hooks/sesion.cjs`
- `.claude/settings.json`
- `.claude/skills/auditar/SKILL.md`
- `.claude/skills/autoprompt/SKILL.md`
- `.claude/skills/autoprompter/SKILL.md`
- `.claude/skills/cambio/SKILL.md`
- `.claude/skills/corregir/SKILL.md`
- `.claude/skills/disenar/SKILL.md`
- `.claude/skills/documentacion-modulo/SKILL.md`
- `.claude/skills/estado/SKILL.md`
- `.claude/skills/iniciar/SKILL.md`
- `.claude/skills/inventario/SKILL.md`
- `.claude/skills/modulo/SKILL.md`
- `.claude/skills/orden-de-trabajo/SKILL.md`
- `.claude/skills/probar/SKILL.md`
- `.claude/skills/proponer/SKILL.md`
- `.claude/skills/reauditar/SKILL.md`
- `.claude/skills/respuestas/SKILL.md`
- `.claude/skills/sistema-diseno/SKILL.md`

## Conflictos: NO sobrescritos
- `AGENTS.md` — requiere comparación de cambios locales y upstream
- `CLAUDE.md` — requiere comparación de cambios locales y upstream

### Regla de protección
Un archivo solo se reemplaza cuando su contenido coincide con la última versión registrada en `.uniline/sync-state.json`. Si tiene ajustes propios o nunca fue registrado y difiere, se conserva. Nunca se toca `app/`, `supabase/`, `docs/`, `.github/` ni otra ruta fuera de AGENTS.md, CLAUDE.md y .claude/.

Los conflictos son pendientes: la actualización NO es completa hasta revisar cada uno.
