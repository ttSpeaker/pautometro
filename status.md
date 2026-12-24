# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 2ca2eb36fb1ada75ab23bcf2c9094fc0709cf8fb
- DB Neon: ~140.322 raw_ads (Google + Meta), 1.143 clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Optimización Egress Neon: proyección estricta `rawAdsScalarColumns` sin `rawPayload`, agregación SQL en DB.
- [x] Track Rediseño Editorial & Mobile-First (`apps/web`, `packages/build-data`):
  - Mobile-first 375px, franjas Financial Times, barra proporcional OpenSecrets y rankings Datawrapper.
  - Evolución mensual 2025–2026 con hitos escalonados, mapa federal y archivo documental ProPublica.
  - Identidad de bloques coordinados ("Redes por Vínculo Directo" / "Sincronización de Campaña").
- [x] Track Ingesta Incremental y Descubrimiento de Entidades (`packages/db`, `packages/ingest`, `.github`):
  - CLI `pnpm db:suggest-entities` con query SQL liviana de anunciantes sin verificar (>= USD 3.000).
  - Coincidencias de alias pendientes contra `entities.json` y Top 25 no mapeadas clasificadas por razón social.
  - Watermark automático desde Neon (`SELECT TO_CHAR((MAX(first_served) - INTERVAL '3 days')::date, 'YYYY-MM-DD')`).
  - Persistencia por término en Meta y reducción de términos amplios a `['de', 'la', 'argentina', 'provincia']`.
  - Ajuste de límites del cron diario en GitHub Actions (Meta 1500, Google 2000, Classify 300).

## Bitácora de última sesión
- Fecha / Agente: 24/12/2026 / Gemini CLI
- Archivos tocados: `packages/db/src/scripts/suggest-entities.ts`, `packages/db/src/scripts/suggest-entities.test.ts`, `packages/db/package.json`, `package.json`, `packages/ingest/src/watermark.ts`, `packages/ingest/src/watermark.test.ts`, `packages/ingest/src/scripts/ingest-meta.ts`, `.github/workflows/daily-pipeline.yml`, `status.md`.
- Qué quedó incompleto: Ninguno. CLI y pipeline incremental verificados con tests y typecheck.
- Tests/Build ejecutados: `pnpm --filter @gastos/db test && pnpm --filter @gastos/ingest test && pnpm typecheck`.
