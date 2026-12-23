# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 8880dce5a0aacb062085cbd9fefc36d20fe02a3a
- DB Neon: ~7.211 raw_ads (Google + Meta), 25+ clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Frontend (`packages/build-data`, `apps/web`): reparado `/mapa` (reactividad y coroplético 24 distritos), gráficos en `/entidad/[slug]` sumando actividad de terceros y conversión de moneda, y bloques centrales completados en PNGs Open Graph (Satori).
- [ ] Track Backend (`packages/ingest`, `packages/classify`): bulk upsert (chunks 500) + caché FX en memoria, `ad_active_status=ALL` + `paging.next` en Meta, watermark incremental (`MAX(first_served) - 3d`), backoff 429 en OpenRouter y cola ordenada por gasto.

## Bitácora de última sesión
- Fecha / Agente: 23/12/2026 / Gemini CLI
- Archivos tocados: `packages/build-data/src/json-builder.ts`, `packages/build-data/src/og-builder.ts`, `apps/web/src/components/MapDashboard.tsx`, `apps/web/src/components/EntityDashboard.tsx`, `apps/web/src/stores/filterStore.ts`, `apps/web/public/og/*.png`, `status.md`.
- Qué quedó incompleto: Ninguno en Track Frontend. Track Backend pendiente para su sesión dedicada.
- Tests/Build ejecutados: `pnpm build:data`, `pnpm --filter web build`, `pnpm typecheck`.