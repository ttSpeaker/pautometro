# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 8880dce5a0aacb062085cbd9fefc36d20fe02a3a
- DB Neon: ~7.211 raw_ads (Google + Meta), 25+ clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Frontend (`packages/build-data`, `apps/web`): reparado `/mapa` (reactividad y coroplético 24 distritos), gráficos en `/entidad/[slug]` sumando actividad de terceros y conversión de moneda, y bloques centrales completados en PNGs Open Graph (Satori).
- [x] Track Backend (`packages/ingest`, `packages/classify`): bulk upsert (chunks 500) + caché FX en memoria, `ad_active_status=ALL` + barrido con términos amplios (`limit=250`) y cuentas oficiales (`search_page_ids` sin `search_terms=""`) en Meta, watermark incremental (`MAX(first_served) - 3d`), backoff 429 en OpenRouter, default fuerte `openai/gpt-4o-mini`, cola ordenada por gasto y workflow `backfill-historical.yml`.

## Bitácora de última sesión
- Fecha / Agente: 23/12/2026 / Gemini CLI
- Archivos tocados: `packages/ingest/src/scripts/ingest-meta.ts`, `packages/ingest/src/meta/client.ts`, `packages/ingest/src/meta/client.test.ts`, `packages/ingest/src/scripts/ingest-meta.test.ts`, `.github/workflows/daily-pipeline.yml`, `status.md`.
- Qué quedó incompleto: Ninguno. Se implementó guardado incremental por término y chunks de 500 en `ingest-meta.ts`; watermark automático en modo diario (`MAX(first_served) - 3d`); reducción a 4 términos amplios (`['de', 'la', 'argentina', 'provincia']`); y tope `META_INGEST_LIMIT: '2500'` en `daily-pipeline.yml`.
- Tests/Build ejecutados: `pnpm --filter @gastos/ingest test`, `pnpm typecheck`.