# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 988ffdc8d9add3685c03b42a003bbc52f224fcd1
- DB Neon: ~7.211 raw_ads (Google + Meta), 25+ clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Backend (`packages/ingest`, `packages/classify`, `.github/workflows`): persistencia por término en Meta (`ingest-meta.ts`), watermark incremental de 3 días verificado, términos amplios sin "el" para evitar Error [1], `CLASSIFY_BATCH_LIMIT: 400` y `META_INGEST_LIMIT: 2500` en cron diario, default `classify_limit: 500` en backfill, ordenamiento de Capa A por inversión total acumulada DESC e inclusión de flag `is_official`.
- [x] Track Frontend (`packages/build-data`, `apps/web`): actualización inmediata y síncrona en filtro de días (`HeaderControls.tsx` / `FilterBar.tsx` / `filterStore.ts`) con `aria-pressed`, adopción de glosario ("Pauta Coordinada", "Bloque coordinado", "Anuncios"), badge "Oficial" en `ClustersDashboard.tsx` y tarjeta OG `home.png` con "Anuncios Auditados".

## Bitácora de última sesión
- Fecha / Agente: 23/12/2026 / Gemini CLI
- Archivos tocados: `packages/ingest/src/scripts/ingest-meta.ts`, `.github/workflows/daily-pipeline.yml`, `.github/workflows/backfill-historical.yml`, `packages/classify/src/scripts/cluster.ts`, `packages/classify/src/scripts/cluster.test.ts`, `packages/classify/src/clustering/cosine-similarity.ts`, `packages/classify/src/clustering/cosine-similarity.test.ts`, `packages/shared/src/generated-schemas.ts`, `packages/build-data/src/json-builder.ts`, `packages/build-data/src/og-builder.ts`, `apps/web/src/stores/filterStore.ts`, `apps/web/src/components/HeaderControls.tsx`, `apps/web/src/components/FilterBar.tsx`, `apps/web/src/components/ClustersDashboard.tsx`, `apps/web/src/components/HomeDashboard.tsx`, `apps/web/src/components/EntityDashboard.tsx`, `apps/web/src/layouts/Layout.astro`, `apps/web/src/pages/clusters.astro`, `apps/web/src/pages/metodologia.astro`, `status.md`.
- Qué quedó incompleto: Ninguno. Todos los requerimientos de Backend y Frontend implementados y validados.
- Tests/Build ejecutados: `pnpm --filter @gastos/ingest test && pnpm --filter @gastos/classify test && pnpm build:data && pnpm --filter web build && pnpm typecheck`.
