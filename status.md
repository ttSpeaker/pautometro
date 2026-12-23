# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 2ca2eb36fb1ada75ab23bcf2c9094fc0709cf8fb
- DB Neon: ~140.322 raw_ads (Google + Meta), 1.143 clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Optimización Egress Neon (`packages/db`, `packages/build-data`, `packages/classify`, `.github/workflows`): prohibido `SELECT *` sobre `raw_ads` mediante `rawAdsScalarColumns` (excluyendo `rawPayload`), agregación SQL en PostgreSQL para ventanas y series semanales en `build:data` descargando únicamente anuncios clasificados, `sync-entities` con UPDATEs SQL directos con JOIN en base de datos, `cluster.ts` con proyección estricta de columnas para Capa A y Capa C, y cron diario con `META_INGEST_LIMIT: 1500` y `GOOGLE_INGEST_LIMIT: 2000`.

## Bitácora de última sesión
- Fecha / Agente: 23/12/2026 / Gemini CLI
- Archivos tocados: `packages/db/src/schema/raw-ads.ts`, `packages/db/src/schema.test.ts`, `packages/db/src/scripts/sync-entities.ts`, `packages/db/vitest.config.ts`, `packages/classify/src/scripts/classify-ads.ts`, `packages/classify/src/scripts/cluster.ts`, `packages/build-data/src/json-builder.ts`, `packages/build-data/src/json-builder.test.ts`, `packages/build-data/package.json`, `packages/build-data/vitest.config.ts`, `.github/workflows/daily-pipeline.yml`, `status.md`.
- Qué quedó incompleto: Ninguno. Todos los requerimientos de optimización de red e ingesta implementados y validados.
- Tests/Build ejecutados: `pnpm --filter @gastos/build-data test && pnpm --filter @gastos/classify test && pnpm --filter @gastos/db test && pnpm typecheck && pnpm test && pnpm build:data && pnpm --filter web build`.
