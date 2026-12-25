# Pautómetro

**Monitor abierto de publicidad política y estatal en Argentina.**  
Consolidación, deflación a dólar MEP histórico y auditoría con inteligencia artificial de los anuncios publicados en **Meta Ads** (Facebook e Instagram) y **Google Ads** (YouTube, Búsqueda y Display).

🌐 **Sitio en vivo:** [pautometro.pages.dev](https://pautometro.pages.dev)

---

## Qué hace Pautómetro

Las bibliotecas de transparencia de Meta y Google publican millones de avisos políticos, pero presentan los datos de forma fragmentada, en pesos nominales distorsionados por la inflación y sin distinguir si detrás de una página hay un partido registrado, un organismo estatal, una agencia de medios o una cuenta satélite anónima.

Pautómetro cruza los registros oficiales para responder tres preguntas públicas:

1. **Quién paga:** vincula anuncios con un catálogo verificado de partidos, coaliciones, candidatos, organismos públicos y medios (`data/entities.json`), separando la pauta **oficial verificada** de las cuentas **sin afiliación verificada**.
2. **Cuánto se invierte:** convierte los rangos de gasto reportados en pesos argentinos a **USD MEP histórico** según la fecha de emisión de cada pieza, permitiendo comparar campañas entre 2025 y 2026 en moneda constante.
3. **A quién respalda o ataca:** clasifica el texto de cada anuncio mediante modelos de lenguaje abiertos para identificar temas, figuras mencionadas y postura discursiva (*a favor*, *en contra* o *neutral*).

---

## Secciones del monitor

* **Portada (`/`):** KPIs nacionales, proporción visual entre gasto oficial y pauta sin verificar, evolución mensual con los hitos electorales marcados, **quién declara pagar los avisos de Meta** y pauta de terceros por actor (*en contra*, *a favor* y *neutral*).
* **Mapa Federal (`/mapa`):** distribución territorial de la inversión declarada en las 24 jurisdicciones argentinas con desglose por plataforma y peso sobre el total nacional.
* **Redes y Cuentas (`/clusters`):**
  * *Redes por Vínculo Directo:* cuentas con el mismo financiador declarado o textos idénticos publicados con hasta 14 días de diferencia.
  * *Cuentas con Postura Similar:* cuentas que pautan sobre los mismos actores con la misma postura. Es una coincidencia de contenido, no una prueba de coordinación.
  * *Agencias e Intermediarios Comerciales:* consultoras, productoras y agencias (`SRL`, `SAS`, `S.A.`) que compran publicidad política a nombre propio.
  * *Cuentas Sin Afiliación Verificada:* ranking de operadores opacos categorizados por tipo de actor.
* **Fichas de Entidad (`/entidad/[slug]`):** auditoría individual por partido, coalición, dirigente u organismo estatal, con balance entre gasto propio y pauta de terceros, evolución semanal y archivo documental de anuncios con enlace directo al repositorio oficial.
* **Metodología (`/metodologia`):** detalle de fuentes de datos, cálculo de rangos monetarios, deflación cambiaria y pipeline de clasificación.

En todo el sitio, el buscador (`⌘K`, `Ctrl+K` o `/`) permite ir directo a la ficha de una entidad o al registro oficial de una cuenta no verificada. El ranking de jurisdicciones y el archivo documental de cada entidad se descargan en CSV y JSON.

---

## Arquitectura del monorepo

El repositorio está organizado como un monorepo TypeScript gestionado con `pnpm`:

```text
pautometro/
├── apps/
│   └── web/                  # Frontend estático mobile-first (Astro + React + Tailwind + Nanostores)
├── packages/
│   ├── db/                   # Esquema Drizzle ORM, migraciones PostgreSQL (Neon) y CLIs de entidades
│   ├── ingest/               # Ingesta incremental de Google BigQuery, Meta Ad Library y tipos de cambio MEP
│   ├── classify/             # Clasificación temática y de postura vía OpenRouter con sanitización Unicode
│   ├── build-data/           # Agregaciones SQL escalares que generan los JSON estáticos del sitio
│   └── shared/               # Tipos, esquemas Zod y reglas compartidas
├── data/
│   └── entities.json         # Catálogo curado de entidades oficiales y sus IDs en Meta y Google
└── .github/workflows/        # Automatización diaria (cron), sincronización de entidades y backfills
```

### Stack técnico

* **Base de datos:** PostgreSQL serverless en [Neon](https://neon.tech) + [Drizzle ORM](https://orm.drizzle.team).
* **Fuentes oficiales:** Google Political Ads (`bigquery-public-data.google_political_ads`, con el ZIP CSV oficial como alternativa) y Meta Ad Library API (`/ads_archive`).
* **Clasificación:** modelos de lenguaje vía [OpenRouter](https://openrouter.ai), con salida validada por esquema y cita textual de evidencia.
* **Frontend:** [Astro](https://astro.build) estático, islas React, Tailwind CSS y Apache ECharts, publicado en Cloudflare Pages.

El sitio nunca consulta la base ni las APIs en runtime: solo consume los JSON precalculados en `data/generated/`, que no se versionan.

---

## Puesta en marcha

Requisitos: Node.js 22 y pnpm 9.

```bash
git clone https://github.com/ttSpeaker/pautometro.git
cd pautometro
pnpm install
cp .env.example .env
```

### Variables de entorno

| Variable | Uso |
| --- | --- |
| `DATABASE_URL` | Conexión a PostgreSQL (Neon). Necesaria para la ingesta, la clasificación y la generación de datos. |
| `META_ACCESS_TOKEN` | Acceso a la Meta Ad Library API. |
| `META_APP_ID`, `META_APP_SECRET` | Credenciales de la app de Meta, usadas para controlar el vencimiento del token. |
| `GCP_PROJECT_ID`, `GCP_SERVICE_ACCOUNT_JSON` | Acceso a BigQuery. Opcionales si se usa el ZIP CSV oficial. |
| `LLM_BASE_URL`, `LLM_API_KEY` | Proveedor de modelos compatible con la API de OpenAI (OpenRouter por defecto). |
| `LLM_MODEL_FAST`, `LLM_MODEL_STRONG` | Modelo principal y modelo de respaldo para los casos de baja confianza. |
| `CF_DEPLOY_HOOK_URL` | Webhook de publicación en Cloudflare Pages. |

El archivo `.env` contiene credenciales y no debe commitearse.

### Comandos principales

| Comando | Qué hace |
| --- | --- |
| `pnpm db:push` | Aplica el esquema en la base de datos. |
| `pnpm db:sync-entities` | Sincroniza `data/entities.json` con la base. |
| `pnpm db:suggest-entities` | Lista cuentas de alto gasto que coinciden con alias del catálogo o que aún no están mapeadas. |
| `pnpm ingest:google` | Ingesta de anuncios políticos de Google. |
| `pnpm ingest:meta` | Ingesta de anuncios de la Meta Ad Library. |
| `pnpm classify:ads` | Clasifica tema, figuras mencionadas y postura. |
| `pnpm export:review` | Regenera `gemini/entrada/`: mayores anunciantes y avisos con postura para revisar con Gemini CLI (ver `gemini/README.md`). |
| `pnpm classify:eval <modelo>` | Mide la precisión de la postura contra avisos etiquetados a mano (`packages/classify/eval/`). |
| `pnpm classify:cluster` | Calcula las redes y coincidencias entre cuentas. |
| `pnpm build:data` | Genera los JSON estáticos en `data/generated/`. |
| `pnpm --filter web dev` | Levanta el sitio en desarrollo (requiere `data/generated/`). |
| `pnpm --filter web build` | Compila el sitio estático (requiere `data/generated/`). |
| `pnpm typecheck` | Verifica los tipos en todos los paquetes. |
| `pnpm test` | Ejecuta los tests. |

---

## Cómo colaborar

El aporte más útil es sumar cuentas oficiales a `data/entities.json`: cada ID verificado pasa gasto de "sin afiliación verificada" a la entidad que corresponde.

1. **Encontrar el ID de la cuenta.**
   * Google: en el [Centro de Transparencia](https://adstransparency.google.com/?region=AR), es el código `AR...` que aparece en la URL del anunciante.
   * Meta: en la [Biblioteca de Anuncios](https://www.facebook.com/ads/library/), es el número del parámetro `view_all_page_id` en la URL de la página.
   * Con acceso a la base, `pnpm db:suggest-entities` lista candidatos.
2. **Agregarlo a la entidad**, en `official_accounts.google` u `official_accounts.meta`. Si la entidad no existe, crearla:

   ```json
   {
     "id": "nombre-en-minusculas",
     "name": "Nombre oficial",
     "type": "party",
     "aliases": ["Sigla", "Otro nombre"],
     "parent_entity_id": null,
     "official_accounts": {
       "google": ["AR00000000000000000000"],
       "meta": ["000000000000000"]
     },
     "evidence_url": "https://..."
   }
   ```

   Tipos admitidos: `person`, `party`, `coalition`, `state_org`, `government`, `media` y `agency`.
3. **Documentar la evidencia.** Ninguna cuenta se vincula a un partido, dirigente u organismo sin prueba verificable: completar `evidence_url` y explicar el vínculo en el pull request. Que el nombre coincida no alcanza.
4. **Validar** con `pnpm test` y `pnpm typecheck`, y abrir el pull request.

Los errores de clasificación se reportan en [GitHub Issues](https://github.com/ttSpeaker/pautometro/issues). Las reglas editoriales y de ingeniería del proyecto están en [`AGENTS.md`](AGENTS.md).
