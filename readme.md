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

* **Portada (`/`):** KPIs nacionales, proporción visual entre gasto oficial y pauta sin verificar, evolución mensual con los hitos electorales marcados, **Índice de Opacidad por Espacio Político** y rankings de pauta *a favor* y *en contra*.
* **Mapa Federal (`/mapa`):** distribución territorial de la inversión declarada en las 24 jurisdicciones argentinas con desglose por plataforma y peso sobre el total nacional.
* **Pauta Coordinada y Agencias (`/clusters`):**
  * *Redes por Vínculo Directo:* cuentas que comparten piezas creativas idénticas, enlaces de destino o descargos de financiación.
  * *Redes por Sincronización de Campaña:* páginas sin vínculo formal que pautan en simultáneo sobre un mismo actor con idéntica postura.
  * *Agencias e Intermediarios Comerciales:* consultoras, productoras y agencias (`SRL`, `SAS`, `S.A.`) que compran publicidad política a nombre propio.
  * *Cuentas Sin Afiliación Verificada:* ranking de operadores opacos categorizados por tipo de actor.
* **Fichas de Entidad (`/entidad/[slug]`):** auditoría individual por partido, coalición, dirigente u organismo estatal, con balance entre gasto propio y pauta de terceros, evolución semanal y archivo documental de anuncios con enlace directo al repositorio oficial.
* **Metodología (`/metodologia`):** detalle de fuentes de datos, cálculo de rangos monetarios, deflación cambiaria y pipeline de clasificación.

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
│   └── build-data/           # Agregaciones SQL escalares que generan los JSON estáticos del sitio
├── data/
│   └── entities.json         # Catálogo curado de entidades oficiales y sus IDs en Meta y Google
└── .github/workflows/        # Automatización diaria (cron), sincronización de entidades y backfills
```

### Stack técnico

* **Base de datos:** PostgreSQL serverless en [Neon](https://neon.tech) + [Drizzle ORM](https://orm.drizzle.team).
* **Fuentes oficiales:** Google Political Ads (`bigquery-public-data.