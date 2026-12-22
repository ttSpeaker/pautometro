# PLAN.md — Roadmap de Ejecución por Etapas

Ejecutar una etapa a la vez. Al finalizar cada etapa, verificar todos los ítems de su "Definition of Done" y frenar para revisión humana antes de continuar.

---

## Etapa 0 — Andamiaje del Monorepo y CI
**Objetivo:** Dejar la estructura del proyecto, herramientas de calidad y configuración base listas.

**Estructura a crear:**
- `/packages/shared` (tipos, esquemas Zod, calculadora de rangos, utilidades)
- `/packages/db` (esquema Drizzle, migraciones, cliente Postgres)
- `/packages/ingest` (conectores Google, Meta y DolarAPI)
- `/packages/classify` (deduplicación, postura LLM y clustering)
- `/packages/build-data` (generación de JSON estáticos y tarjetas OG)
- `/apps/web` (Astro 5 SSG)
- `/data/entities.json` y `/data/keywords.json`
- `/data/generated/` (ignorado en git excepto archivos fixture de desarrollo)

**Tareas:**
1. Configurar `pnpm-workspace.yaml`, `tsconfig.base.json` (`strict: true`), Vitest y scripts raíz (`typecheck`, `test`, `lint`, `build`).
2. Crear `.env.example` con todas las variables documentadas: `DATABASE_URL`, `META_ACCESS_TOKEN`, `META_APP_ID`, `META_APP_SECRET`, `GCP_PROJECT_ID`, `GCP_SERVICE_ACCOUNT_JSON`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL_FAST`, `LLM_MODEL_STRONG`, `CF_DEPLOY_HOOK_URL`.
3. Crear `.github/workflows/ci.yml` que corra `pnpm typecheck` y `pnpm test` en cada PR y push a `main`.

**Definition of Done:** `pnpm install && pnpm typecheck && pnpm test` corren en verde desde cero.

---

## Etapa 1 — Esquema de Base de Datos, Catálogo Semilla y Utilidades
**Objetivo:** Modelar toda la persistencia y las reglas matemáticas compartidas.

**Tablas Drizzle en `/packages/db`:**
1. `entities`: `id` (slug PK), `name`, `type` (`person | party | coalition | state_org | media`), `aliases_json`, `official_accounts_json`, `parent_entity_id`, `updated_at`.
2. `advertisers`: `id` (PK), `platform` (`meta | google`), `external_id`, `name`, `byline`, `byline_normalized`, `entity_id` (FK nullable), `is_official` (boolean), `match_source` (`'verified' | 'rule' | null`, nullable), `inferred_type` (`'state_org' | 'party' | 'media' | 'agency' | null`, nullable), `first_seen_at`, `last_seen_at`. Índice único en `(platform, external_id)`. Regla estricta: `is_official = true` SOLO puede asignarse cuando `match_source = 'verified'` (match exacto de `official_accounts` en `/data/entities.json`). Los matches por regla nunca sobrescriben un `verified` ni marcan `is_official = true`.
3. `raw_ads`: `id` (PK), `platform`, `external_ad_id`, `advertiser_id` (FK), `creative_hash`, `body_text`, `title_text`, `ad_format`, `snapshot_url`, `currency`, `spend_lower`, `spend_upper`, `spend_usd_lower`, `spend_usd_upper`, `impressions_lower`, `impressions_upper`, `start_date`, `end_date`, `regions_json`, `demographics_json`, `platforms_json`, `raw_payload`, `ingested_at`. Índice único en `(platform, external_ad_id)`.
4. `creative_classifications`: `creative_hash` (PK), `category` (`campaign | attack | news_coverage | institutional | other`), `targets_json`, `unlisted_targets_json` (JSONB, default `'[]'`), `topics_json`, `evidence_quote`, `confidence`, `model_version`, `classified_at`.
5. `clusters`: `id` (PK), `cluster_type` (`hard_metadata | behavioral`), `label`, `primary_target_entity_id`, `primary_stance`, `metrics_json`, `computed_at`.
6. `cluster_members`: `cluster_id` (FK), `advertiser_id` (FK), `link_reason`, `similarity_score`.
7. `fx_rates`: `rate_date` (PK), `currency`, `usd_oficial`, `usd_mep`, `source`.
8. `daily_snapshots`: `snapshot_date` (PK), `payload_json`, `created_at`.

**Tareas adicionales:**
- En `/packages/shared`: implementar normalizador de texto + `sha256` (`computeCreativeHash`), calculadora de rangos (suma conservadora de `lower`, `upper` y `mid`), normalizador de `byline` y motor de reglas deterministas `inferAdvertiserRule(name, byline, entities)`:
  * Organismos públicos: detección de patrones de Estado (`MUNICIPALIDAD DE ...`, `GOBIERNO DE LA PROVINCIA DE ...`, `GOBIERNO DE LA CIUDAD ...`, `MINISTERIO DE ...`, `HONORABLE CONCEJO ...`, `LEGISLATURA ...`, `SENADO DE ...`, `CAMARA DE DIPUTADOS ...`) -> `inferred_type = 'state_org'`, `match_source = 'rule'`.
  * Variantes distritales de partidos (`type = 'party'`) seguidos de `DISTRITO`, `ORDEN NACIONAL` o nombre de provincia argentina -> `entity_id` al partido, `match_source = 'rule'`, `inferred_type = 'party'` (`is_official = false`).
- Script de bandeja de triage `pnpm report:triage`: genera reporte en Markdown con Top 10 anunciantes sin verificar por gasto USD estimado y Top 10 `unlisted_targets` detectados por el clasificador.
- Crear `/data/entities.json` con ~20 entidades semilla representativas de Argentina (principales espacios nacionales, figuras clave, organismos estatales y medios) + script `pnpm db:sync-entities` validado con Zod.
- Crear `/data/keywords.json` con el diccionario inicial de términos electorales y distritos argentinos (cada término <= 100 caracteres para respetar el límite de Meta).

**Definition of Done:** Migraciones aplicadas en Neon, tests unitarios de `packages/shared` (hashing, rangos, validación de `entities.json`, reglas deterministas y prioridad `verified > rule`) en verde, y `pnpm report:triage` ejecutable.

---

## Etapa 2 — Pipeline de Ingesta Idempotente (`/packages/ingest`)
**Objetivo:** Traer datos reales de Google Argentina hoy mismo y dejar listo el conector de Meta con tests sobre fixtures reales.

**Conectores a implementar:**
1. **Cotizaciones (`ingest:fx`):** Consultar DolarAPI (o histórico público) para poblar `fx_rates` y convertir montos en ARS a USD según `start_date` del anuncio.
2. **Google Political Ads (`ingest:google`):**
   - Modo `csv-bundle` (default si no hay credenciales GCP): descarga y descomprime `https://storage.googleapis.com/political-csv/google-political-ads-transparency-bundle.zip`, filtra filas de Argentina (`AR`) en streaming sin explotar RAM y hace upsert en `advertisers` y `raw_ads`.
   - Modo `bigquery`: consulta `bigquery-public-data.google_political_ads` (`creative_stats`, `advertiser_stats`, `geo_spend`) filtrando por Argentina e incremental por fecha.
3. **Meta Ad Library (`ingest:meta`):**
   - Cliente sobre `graph.facebook.com/v23.0/ads_archive` con `ad_reached_countries=['AR']` y `ad_type='POLITICAL_AND_ISSUE_ADS'`.
   - Estrategia de doble barrido: (a) lotes de hasta 10 `search_page_ids` de cuentas conocidas; (b) barrido por términos de `/data/keywords.json`.
   - Paginación completa por cursor (`paging.next`), backoff exponencial ante error `613` (rate limit) y guardado incremental de progreso.
   - Suite de tests unitarios usando fixtures JSON con el formato real de Meta (incluyendo `bylines`, `delivery_by_region`, `demographic_distribution`, `spend` e `impressions`).
4. **Script de prueba rápida (`pnpm ingest:google:sample`):** Ejecuta descarga del bundle de Google para Argentina e imprime en consola el Top 10 de anunciantes históricos, rango de gasto total y % de anuncios con texto vs. video/imagen.

**Definition of Done:** `pnpm ingest:google:sample` corre con datos reales de Argentina; los tests del conector de Meta y del normalizador pasan al 100%.

---

## Etapa 3 — Clasificador de Postura (OpenRouter) y Motor de Clustering (`/packages/classify`)
**Objetivo:** Identificar a favor/en contra de quién pauta cada aviso y agrupar redes de cuentas por metadatos y comportamiento.

**Tareas:**
1. **Clasificador Batch (`classify:ads`):**
   - Selecciona únicamente `creative_hash` presentes en `raw_ads` que aún no existan en `creative_classifications` (y que tengan texto suficiente para analizar).
   - Construye el prompt inyectando el catálogo cerrado de IDs/alias de `/data/entities.json`.
   - Instrucciones del prompt del sistema:
     * `targets` debe usar EXCLUSIVAMENTE IDs válidos del catálogo cerrado `/data/entities.json`.
     * Si el anuncio menciona explícitamente a una figura política, partido, coalición u organismo argentino real que NO figura en `/data/entities.json`, registrarlo en `unlisted_targets` con su nombre propio normalizado (ej. `"Juan Pérez"`, nunca apodos ambiguos ni instituciones genéricas).
   - Esquema Zod + JSON Schema estricto:
     - `category`: `'campaign' | 'attack' | 'news_coverage' | 'institutional' | 'other'`
     - `targets`: array de `{ entity_id: string, stance: 'for' | 'against' | 'neutral', confidence: number }` (IDs exclusivos del catálogo cerrado).
     - `unlisted_targets`: array de hasta 5 objetos `{ name: string, stance: 'for' | 'against' | 'neutral' }` para entidades políticas argentinas no catalogadas.
     - `topics`: array de hasta 3 temas (ej. `economia`, `seguridad`, `salud`, `impuestos`, `obra_publica`, `institucional`)
     - `evidence_quote`: fragmento textual exacto extraído del aviso (máx. 180 caracteres)
   - Enrutamiento de 2 niveles vía OpenRouter: primera pasada con `LLM_MODEL_FAST`; si `confidence < 0.75` y el anuncio está en el top 20% de gasto, re-evaluar con `LLM_MODEL_STRONG`.
   - Control de concurrencia y tope máximo de anuncios por corrida (`CLASSIFY_BATCH_LIMIT`) como freno de seguridad.
2. **Herramienta de Calibración (`classify:export-sample`):**
   - Exporta una muestra estratificada de 50 anuncios clasificados (mezclando ataques, campaña, prensa y baja confianza) a un CSV/Markdown en `/tmp/calibration-sample.csv` para auditoría humana.
3. **Motor de Clustering en TypeScript (`classify:cluster`):**
   - **Capa A (Grafo duro — Union-Find):** Une anunciantes que compartan `byline_normalized` no vacío, mismo `external_id` multiplataforma o >= 2 `creative_hash` idénticos publicados en una ventana de 14 días.
   - **Capa C (Comportamental — Similitud Coseno):** Para anunciantes no oficiales (`is_official = false`) con al menos 3 anuncios clasificados, construye un vector normalizado de gasto por `(entity_id + stance)` y provincia. Agrupa cuentas con similitud coseno >= 0.80.
   - Genera etiquetas estrictamente métricas (ej. `"Clúster no oficial #03 · 5 cuentas · 92% del gasto en contra de [Entidad]"`).

**Definition of Done:** Tests unitarios sobre Union-Find, similitud coseno, parsing Zod (incluyendo `unlisted_targets`) y mocks de OpenRouter en verde; script de calibración operativo.

---

## Etapa 4 — Generador de Snapshots Estáticos y Tarjetas Open Graph (`/packages/build-data`)
**Objetivo:** Precalcular todo lo que necesita el frontend para eliminar consultas a la DB en runtime.

**Tareas:**
1. Script `pnpm build:data` que consulta Postgres y escribe en `/data/generated/`:
   - `overview.json` (KPIs globales por ventana 7d, 30d, 90d y acumulado anual; top anunciantes; top receptores de pauta en contra; fecha de última actualización).
   - `entities/[slug].json` (gasto propio a favor vs. terceros a favor vs. terceros en contra; serie semanal; distribución por plataforma/edad/género; top 5 avisos con mayor gasto y su `snapshot_url` + `evidence_quote`).
   - `provinces.json` (gasto estimado por provincia para el mapa de calor).
   - `clusters.json` (listado de clústeres de Capa A y Capa C con sus cuentas miembro, razón del vínculo y avisos ejemplo).
   - `stats-meta.json` (cobertura, versión de modelos usados, total de creatividades deduplicadas).
2. Generador de imágenes OG (`1200x630` PNG) con **Satori + Resvg** en `/apps/web/public/og/`:
   - `home.png`, `entity-[slug].png` y `cluster-[id].png` con diseño sobrio de alto contraste pensado para capturas en X y WhatsApp.

**Definition of Done:** `pnpm build:data` genera todos los JSON válidos contra esquemas Zod y produce los PNG Open Graph sin errores.

---

## Etapa 5 — Frontend Estático en Astro 5 (`/apps/web`)
**Objetivo:** Interfaz minimalista, ultrarrápida y optimizada para lectura en 5 segundos (estilo `brechas.es` / `flybondi.fail`).

**Lineamientos visuales:**
- Estética sobria de periodismo de datos (fondo limpio, tipografía clara, números tabulares `tabular-nums`, sin colores partidarios en la marca propia).
- Selector global de moneda (**ARS nominal / USD aprox.**) y ventana temporal (**7d / 30d / 90d / Todo**).
- Cada monto muestra el rango oficial en tooltip o subtítulo.
- En cada cuenta sin mapear (`unmapped`) o inferida por regla (`match_source = 'rule'`), incluir un botón/enlace `"¿Sabés quién está detrás? Aportá evidencia en GitHub"` que abra un Issue prellenado con `platform`, `external_id` y `name` para sumar la cuenta a `/data/entities.json`.

**5 Vistas del MVP:**
1. **`/` (Portada — Termómetro Electoral):**
   - 3 KPIs gigantes: Gasto estimado total, Anuncios activos, Gasto en pauta no oficial / sin afiliación declarada.
   - Ranking de **Top 10 Anunciantes** (barras horizontales ECharts).
   - Ranking de **"Quién recibió más pauta en contra"** (separando cuentas oficiales vs. no oficiales).
2. **`/entidad/[slug]` (Ficha de Figura o Espacio):**
   - Gráfico de barras apiladas: propio a favor vs. terceros a favor vs. terceros en contra.
   - Curva de gasto semanal (ECharts).
   - Distribución por plataforma y demografía.
   - Top 5 anuncios con cita textual (`evidence_quote`), link oficial al anuncio y botón **"Reportar clasificación errónea"** (abre Issue prellenado en GitHub).
3. **`/mapa` (Mapa de Calor Federal):**
   - Mapa coroplético de las 24 jurisdicciones argentinas en Apache ECharts (GeoJSON liviano embebido) mostrando concentración de gasto por provincia y top anunciantes locales.
4. **`/clusters` (Radar de Redes y Pauta Opaca):**
   - Listado de clústeres por metadatos compartidos (mismo `byline` o creatividades clonadas) y clústeres comportamentales, con advertencia metodológica visible.
5. **`/metodologia` (Transparencia y Auditoría):**
   - Explicación clara de los rangos de Meta/Google, conversión ARS/USD, funcionamiento del clasificador IA, métricas de calibración humana y guía para abrir PRs en `/data/entities.json`.

**Definition of Done:** `pnpm --filter web build` compila sitio 100% estático en Astro sin warnings de tipos, responsivo en mobile y desktop, con meta tags OG apuntando a las imágenes generadas.

---

## Etapa 6 — Automatización Nocturna, Alertas y Deploy
**Objetivo:** Operación desatendida diaria y resiliencia ante vencimiento de tokens.

**Tareas:**
1. Crear `.github/workflows/daily-pipeline.yml` (cron diario `0 7 * * *` UTC = 04:00 ART + `workflow_dispatch` manual):
   - Corre secuencialmente: `ingest:fx` -> `ingest:google` -> `ingest:meta` (si `META_ACCESS_TOKEN` está definido) -> `classify:ads` -> `classify:cluster` -> `build:data`.
   - Dispara el webhook de rebuild en Cloudflare Pages (`CF_DEPLOY_HOOK_URL`).
2. Implementar chequeo de salud del token de Meta (`scripts/check-meta-token.ts`) usando `/debug_token`:
   - Si faltan menos de 10 días para vencer (expira cada 60 días), crea automáticamente un Issue en GitHub etiquetado `ops-alert` avisando que hay que renovarlo.
3. Si el pipeline diario falla, abre o comenta un Issue de alerta con el paso fallido.
4. **Bandeja semanal de triage (`.github/workflows/weekly-triage.yml`):**
   - Ejecución programada los lunes a las 12:00 UTC (y manual vía `workflow_dispatch`).
   - Ejecuta `pnpm report:triage` y abre automáticamente un Issue semanal etiquetado `triage` únicamente si hay anunciantes sin verificar o `unlisted_targets` por encima de un umbral mínimo (USD 500 o 5 avisos).

**Definition of Done:** Ejecución manual exitosa del workflow en GitHub Actions de punta a punta y sitio desplegado en Cloudflare Pages.