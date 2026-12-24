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
- [x] Track Cifras Territoriales y Ventanas (`json-builder.ts`):
  - Provincias calculadas desde `raw_ads` (Google + Meta, USD MEP histórico, rangos reales); se eliminó la tabla fija.
  - Ventanas 7d/30d/90d por fecha de inicio de cada aviso en portada, provincias, cuentas sin verificar y fichas.
  - Avisos con varias provincias: gasto en partes iguales. Sin provincia declarada: informado aparte (`unallocated_spend`).
- [x] Rangos reales: totales, anunciantes, intermediarios y gasto propio suman min/max de los avisos (sin ±10%); el punto medio reemplaza al tope.
- [x] Reparto provincial ponderado: Meta por `delivery_by_region` (agregado en SQL); Google solo avisos de una provincia.
- [x] Redes (`/clusters`): vínculo directo por financiador declarado o texto idéntico (≤14 días) con evidencia visible; "postura similar" ya no se llama coordinada.
- [x] Clasificación: un aviso por cuenta y texto en la cola; copia a textos idénticos (`propagated`); cobertura visible en portada.
- [x] Rankings a favor/en contra sin pauta propia ni del mismo espacio; sin montos por defecto ni serie mensual de relleno.
- [x] Control de publicación (`findPublishProblems`): el build falla si los totales no cierran.
- Decisión: el radar extraterritorial queda oculto (`PUBLISH_EXTRATERRITORIAL`, `SHOW_EXTRATERRITORIAL`).
- [ ] Revisar los 100 mayores anunciantes (78% del gasto) con `pnpm export:review`; toda atribución requiere fuente.
- [ ] Postura: consigna nueva medida con `pnpm classify:eval` (Haiku 5.5: 21 de 22 correctas; anterior: 22 de 84). Falta cambiar `LLM_MODEL_FAST`, rehacer 1.996 textos de terceros y sumar pendientes; después, Meta 2025.

## Bitácora de última sesión
- Fecha / Agente: 24/12/2026 / Claude Code
- Archivos tocados: `llm/client.ts`, `evidence-guard.ts`, `eval-stance.ts`, `json-builder.ts`, `union-find.ts`, `cluster.ts`, `classify-ads.ts`, `export-review.ts`, `HomeDashboard.tsx`, `ClustersDashboard.tsx`.
- Qué quedó incompleto: los dos pendientes de arriba.
- Tests/Build ejecutados: `pnpm build:data`, `pnpm --filter web build`, `pnpm typecheck`, `pnpm test`.
