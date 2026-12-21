# AGENTS.md — Monitor de Pauta Política Digital (Argentina)

## Misión
Plataforma cívica open-source que monitorea y audita la pauta política digital en Argentina usando fuentes oficiales (Meta Ad Library API y Google Ads Transparency Center).
Principios irrenunciables: datos verificables, código abierto, cero sesgo editorial y operación casi gratuita.

## Stack Tecnológico Confirmado
- **Monorepo:** TypeScript estricto (`strict: true`, prohibido `any`) + Node 22 + pnpm workspaces + Vitest.
- **Base de datos:** PostgreSQL (Neon) + Drizzle ORM.
- **Ingesta:** Google Political Ads (BigQuery `bigquery-public-data.google_political_ads` + fallback ZIP CSV oficial) + Meta Graph API (`/ads_archive`) + DolarAPI (cotización histórica ARS/USD).
- **Clasificación IA:** SDK oficial `openai` apuntando a OpenRouter (`LLM_BASE_URL`, `LLM_API_KEY`), con enrutamiento de 2 niveles (`LLM_MODEL_FAST` y fallback `LLM_MODEL_STRONG` si `confidence < 0.75` en anuncios de alto gasto).
- **Clustering:** TypeScript puro (Union-Find para grafo de metadatos + similitud coseno para clústeres comportamentales). Sin dependencias de Python.
- **Frontend:** Astro 5 (SSG) + Tailwind CSS + islas React + Apache ECharts (gráficos y mapa GeoJSON de Argentina) + Satori/Resvg (tarjetas Open Graph en build time).
- **Orquestación y Deploy:** GitHub Actions (cron diario 04:00 ART) + Cloudflare Pages.

## Reglas Editoriales y de Datos (NO NEGOCIABLES)
1. **Rangos, nunca cifras falsamente exactas:** Meta y Google entregan bandas de gasto e impresiones. Persistir siempre `spend_lower`, `spend_upper` y `currency`, junto a su conversión histórica en USD. En UI mostrar rango o punto medio con aclaración explícita.
2. **Cero atribución sin prueba:** Nunca vincular una cuenta no verificada a un partido o candidato sin evidencia documentada en `/data/entities.json`.
3. **Nombres objetivos para clústeres:** Los clústeres automáticos de cuentas no oficiales se nombran estrictamente por métricas observables (ej.: `"Clúster #04 · 7 páginas · 94% del gasto en contra de [Entidad]"`). Prohibido usar términos editoriales ("trolls", "opereta", "aparato", etc.).
4. **Trazabilidad total:** Todo anuncio mostrado debe enlazar a su URL oficial (`ad_snapshot_url` de Meta o link del creativo en Google). Toda clasificación IA debe exponer `evidence_quote` y `model_version`.
5. **Separar prensa de campaña:** Clasificar explícitamente cobertura periodística promocionada (`news_coverage`) para que las notas de medios no contaminen el ranking de gasto a favor o en contra.
6. **Frontend desacoplado:** El sitio en `/apps/web` NUNCA consulta Postgres, Meta, BigQuery ni OpenRouter en runtime. Consume únicamente los JSON precalculados en `/data/generated/`.

## Reglas de Ingeniería
- Todas las ingestas y procesos batch deben ser 100% idempotentes (`ON CONFLICT DO UPDATE`).
- Al llamar a OpenRouter, enviar siempre `response_format` en modo `json_schema` estricto y `provider: { require_parameters: true }`. Validar toda salida con Zod antes de guardar.
- Nunca commitear credenciales ni `.env`. Usar `.env.example` actualizado en cada etapa.
- **Verificación obligatoria antes de cerrar cualquier etapa:** ejecutar `pnpm typecheck && pnpm test` y confirmar que ambos pasan sin errores.