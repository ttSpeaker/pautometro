# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 2ca2eb36fb1ada75ab23bcf2c9094fc0709cf8fb
- DB Neon: ~140.322 raw_ads (Google + Meta), 1.143 clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Optimización Egress Neon: proyección estricta `rawAdsScalarColumns` sin `rawPayload`, agregación SQL en DB.
- [x] Track Rediseño Editorial & Mobile-First (`apps/web`, `packages/build-data`):
  - Arquitectura mobile-first 375px con header en 2 filas limpias (navegación deslizable + barra de filtros sticky con min-h-[40px]).
  - Fix de sincronización y exclusividad mutua en botones de ventana temporal (`7d`, `30d`, `90d`, `Histórico`).
  - Eliminación de carditis y volantas de plantilla; franjas de KPIs unificadas estilo Financial Times (`divide-x`, `border-y`).
  - Barra proporcional OpenSecrets (Gasto oficial `#1E293B` vs. Sin verificar `#D97706`).
  - Gráfico de evolución mensual apilada con hitos electorales clave de 2025 (`2025-04-13` a `2025-10-26`).
  - Gráfico Top 10 con color institucional único `#0F172A` y nombres sobre barras en móvil.
  - Rankings tipo Datawrapper para pauta en contra (`#DC2626`) y a favor (`#059669`) con `whitespace-nowrap`.
  - Mapa federal con contornos nítidos `#94A3B8`, escala secuencial de 5 tramos y acordeón inline con métricas detalladas.
  - Archivo documental de anuncios ProPublica con borde de 3px por postura, etiquetas oficial/sin verificar y citas limpias.
  - Clasificación en 5 subtipos para cuentas no verificadas y vocabulario editorial ("Bloques coordinados", "Anuncios").

## Bitácora de última sesión
- Fecha / Agente: 24/12/2026 / Gemini CLI
- Archivos tocados: `packages/build-data/src/json-builder.ts`, `packages/build-data/src/og-builder.ts`, `data/generated/overview.json`, `apps/web/src/stores/filterStore.ts`, `apps/web/src/components/HeaderControls.tsx`, `apps/web/src/components/HomeDashboard.tsx`, `apps/web/src/components/EntityDashboard.tsx`, `apps/web/src/components/ClustersDashboard.tsx`, `apps/web/src/components/MapDashboard.tsx`, `apps/web/src/layouts/Layout.astro`, `apps/web/src/pages/index.astro`, `apps/web/src/pages/mapa.astro`, `apps/web/src/pages/clusters.astro`, `apps/web/src/pages/metodologia.astro`, `status.md`.
- Qué quedó incompleto: Ninguno. Rediseño editorial integral implementado y verificado con 121 tests pasando, build SSG y typecheck estrictos.
- Tests/Build ejecutados: `pnpm --filter @gastos/build-data test && pnpm --filter web build && pnpm typecheck && pnpm test`.
