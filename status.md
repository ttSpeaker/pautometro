# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: 8015186d9a9cdff60f1b2c554e7d44ec632551ec
- DB Neon: ~140.322 raw_ads (Google + Meta), 1.143 clasificaciones, daily_snapshots activo.
- Deploy: https://pautometro.pages.dev/ operativo.

## Pendientes activos por track
- [x] Track Optimización Egress Neon: proyección estricta `rawAdsScalarColumns` sin `rawPayload`, agregación SQL en DB.
- [x] Track Rediseño Editorial & Mobile-First (`apps/web`, `packages/build-data`):
  - Mobile-first 375px, franjas Financial Times, barra proporcional OpenSecrets y rankings Datawrapper.
  - Evolución mensual 2025–2026 con hitos escalonados, mapa federal y archivo documental ProPublica.
  - Titulación precisa de Capa C ("a favor", "contra" o "vinculada a") y subtítulo de vínculo neutral.
  - Alineación superior en tarjetas de bloques coordinados (eliminado `justify-between`, agregado `mt-4`).
  - Ordenamiento de participantes de cada red por gasto descendente (ARS/USD reactivo y build-time).
- [x] Track Módulos de Periodismo de Datos (`packages/build-data`, `apps/web`):
  - Índice de Opacidad por Espacio Político: consolidación de entidades hijas, oficial vs. terceros a favor/en contra, % opacidad y barra OpenSecrets en Portada `/`.
  - Dossier de Agencias e Intermediarios Comerciales: filtro por razón social (SRL, SAS, S.A., Media, Consult) excluyendo ONGs/sindicatos, Top 15 con ticket promedio, provincias y registro oficial en `/clusters`.
- [x] Track Ingesta Incremental y Descubrimiento de Entidades (`packages/db`, `packages/ingest`, `.github`):
  - CLI `pnpm db:suggest-entities` con query SQL liviana de anunciantes sin verificar (>= USD 3.000).
  - Coincidencias de alias pendientes contra `entities.json` y Top 25 no mapeadas clasificadas por razón social.
  - Incorporación de 7 anunciantes oficiales de Google Ads (+USD 234.817) y alias en `entities.json`.
  - Reserva de cuota en Meta (50% oficiales, 50% descubrimiento) y soporte `META_ONLY_OFFICIAL`.
  - Reactivación de cron diario nocturno (03:00 ART / 06:00 UTC) con límites 2500 Meta, 2000 Google, 300 Classify.

## Bitácora de última sesión
- Fecha / Agente: 24/12/2026 / Gemini CLI
- Archivos tocados: `packages/build-data/src/json-builder.ts`, `packages/build-data/src/json-builder.test.ts`, `apps/web/src/components/HomeDashboard.tsx`, `apps/web/src/components/ClustersDashboard.tsx`, `status.md`.
- Qué quedó incompleto: Ninguno. Módulos integrados con tests unitarios pasando, datos precalculados y build verificado.
- Tests/Build ejecutados: `pnpm --filter @gastos/build-data test && pnpm --filter web build && pnpm typecheck`.
