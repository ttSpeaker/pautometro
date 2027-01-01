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
  - Dossier de Intermediarios Comerciales con normalización federal.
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
- [x] Redes (`/clusters`): vínculo directo por financiador declarado o texto idéntico (≤14 días) con evidencia visible; "A favor y en contra" junta cada espacio con sus actores (`stance-groups.ts`) y reemplaza en la vista a "postura similar".
- [x] Clasificación: un aviso por cuenta y texto en la cola; copia a textos idénticos (`propagated`); cobertura visible en portada.
- [x] Portada: pauta de terceros por actor con las tres posturas (`computeThirdPartyActors`), sin pauta propia ni del mismo espacio; quien gobierna y su gobierno comparten fila (`governs_entity_id`); sin montos por defecto ni serie mensual de relleno; control de publicación (`findPublishProblems`): el build falla si los totales no cierran. Decisión: el radar extraterritorial queda oculto (`PUBLISH_EXTRATERRITORIAL`, `SHOW_EXTRATERRITORIAL`).
- [x] Revisión con Gemini de los 100 mayores anunciantes: alta de Fundación Faro ("Ratio oficial") y 5 cuentas en `campaign_accounts`, con fuente. Quedan otras identificaciones por controlar en `data/review/gemini-2026-12-25/`.
- [ ] Postura: Haiku 5.5 en producción, elegido con `pnpm classify:eval` (21 de 22 posturas asignadas correctas; antes 22 de 84). Analizado el 63% del gasto de Meta. Seguir con `classify:ads --third-party-only`; después, Meta 2025.
- [x] "Quién firma la pauta en Meta" (`computeFunders`) reemplaza al Índice de Opacidad: usa el financiador declarado en cada aviso. Ficha por cuenta en `/cuenta/[id]` (`account-builder.ts`, desde USD 500; 1.378 cuentas, 99% del gasto) y buscador con índice aparte (`/buscador.json`). `/semanas` (`weekly-builder.ts`): gasto por semana y asuntos leídos en los avisos; las lecturas están en `data/asuntos.json` y se hacen por tandas (`modelos/README.md`). Momentos con fechas fijas en `data/periodos.json`: Campaña 2025 publicada, con lecturas en `data/asuntos-2025.json`.
- [x] Ingesta Meta: pide la página completa de cada cuenta conocida (≥ USD 10); antes los terceros se hallaban por 4 palabras y faltaba cerca del 40% de su gasto. Las cuentas nuevas traen su historial (desde 2026-06-17), las páginas que fallan se reintentan, los domingos se repasan 30 días (`full_sweep` a mano) y los posibles huecos abren un issue. Google se pide por última entrega, no por inicio. Tarea 3 de `gemini/` cargada con `import:gemini` (2.000 textos, `google/gemini-3.8-flash`). Clasificación diaria en pausa (`CLASSIFY_BATCH_LIMIT=0`) por el cupo de OpenRouter. Tarea 4 (titulares de 199 cuentas) respondida, con fuentes por controlar. Tarea 5 cargada con `import:focus` (se repite después de cada `import:gemini`): si la noticia pagada deja bien o mal al actor, solo donde Gemini coincide con DeepSeek o Gemma (2.440 de 2.556; lotes 1-50) o donde coinciden modelos de dos empresas distintas (3.188 de 3.442; lotes 51-117, con `--reader`). Tandas nuevas: ver `modelos/README.md`.

- Fecha / Agente: 01/01/2027 / Claude Code
- Archivos tocados: `data/avisos-google.json` (359 avisos de 99 cuentas de Google mirados en su biblioteca), `account-kinds.ts`, `account-builder.ts`, `json-builder.ts`, `AccountDashboard.tsx`, `metodologia.astro`.
- Archivos tocados: `sync-entities.ts` (ya no pisa el actor de los avisos oficiales), `entities.json`, `EntityDashboard.tsx`, `llm/client.ts`, `evidence-guard.ts`, `eval-stance.ts`, `json-builder.ts`, `union-find.ts`, `cluster.ts`, `classify-ads.ts`, `export-review.ts`, `HomeDashboard.tsx`, `ClustersDashboard.tsx`.
- Qué quedó incompleto: los pendientes de arriba.
- Tests/Build ejecutados: `pnpm build:data`, `pnpm --filter web build`, `pnpm typecheck`, `pnpm test`.
