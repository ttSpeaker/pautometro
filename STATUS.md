# STATUS.md (Actualizar al cerrar cada tarea — máx. 50 líneas)

## Último estado verificado en main
- Commit base: e176ffa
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
  - Índice de Opacidad Homogéneo por Espacio Político y Dossier de Intermediarios Comerciales con normalización federal.
  - Radar de Pauta Extraterritorial: cálculo de gasto fuera de distrito (> USD 1k) para gobernadores y provincias, barra dividida Local (#1E293B) vs Extraterritorial (#D97706) y principales provincias destino en `/mapa`.
  - Radar de Actores Emergentes: agregación de `unlisted_targets_json`, Top 15 con borde semántico de postura y financiadores en `/clusters`.
  - Monitor de Encuestas y Sondeos Pagos: filtro de firmas de opinión pública, Top 10 con citas limpias (<= 140 car.) y enlace oficial en `/clusters`.
- [x] Track Ingesta Incremental y Descubrimiento de Entidades (`packages/db`, `packages/ingest`, `.github`):
  - CLI `pnpm db:suggest-entities` con query SQL liviana de anunciantes sin verificar (>= USD 3.000).
  - Coincidencias de alias pendientes contra `entities.json` y Top 25 no mapeadas clasificadas por razón social.
  - Incorporación de 7 anunciantes oficiales de Google Ads (+USD 234.817) y alias en `entities.json`.
  - Reserva de cuota en Meta (50% oficiales, 50% descubrimiento) y soporte `META_ONLY_OFFICIAL`.
  - Reactivación de cron diario nocturno (03:00 ART / 06:00 UTC) con límites 2500 Meta, 2000 Google, 300 Classify.

- [x] Track Rigor de Datos y Datos Abiertos (`packages/build-data`, `packages/ingest`, `apps/web`):
  - URLs públicas sin `access_token`: en la ingesta, en la base y al serializar (`sanitizePublicAdUrl`).
  - Buscador global y descarga CSV/JSON en `/mapa`, `/clusters` y fichas de entidad.
  - Acordeón de `/mapa` sin el reparto 28/72 ni los avisos estimados.
- [ ] Track Cifras Territoriales y Ventanas (`json-builder.ts`):
  - `provinces.json` sale de una tabla fija de Google (`CANONICAL_PROVINCE_GEO_SPEND`), sin Meta, a 1.200 ARS/USD y con rango ±10%.
  - Las ventanas 7d/30d/90d de provincias y cuentas sin verificar son factores fijos (0,05/0,18/0,45), no datos por fecha.

## Bitácora de última sesión
- Fecha / Agente: 24/12/2026 / Claude Code
- Archivos tocados: `json-builder.ts`, `json-builder.test.ts`, `MapDashboard.tsx`, `STATUS.md` (antes `status.md`).
- Qué quedó incompleto: Track Cifras Territoriales y Ventanas.
- Tests/Build ejecutados: `pnpm --filter @gastos/build-data test`, `pnpm build:data`, `pnpm --filter web build`, `pnpm typecheck`, `pnpm test`.
