import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

// Load .env
const envCandidates = [
  path.resolve(process.cwd(), '.env'),
  path.resolve(process.cwd(), '../../.env'),
  path.resolve(process.cwd(), '../.env'),
];
for (const cand of envCandidates) {
  if (fs.existsSync(cand)) {
    dotenv.config({ path: cand, override: true });
    break;
  }
}

import { getDb } from '@gastos/db/client';
import { sql } from 'drizzle-orm';
import { META_PUBLISHED_FROM, publishedAdsSql, normalizeByline, resolveAdvertiserMatch, loadEntitiesJson, type EntityData } from '@gastos/shared';
import {
  MetaAdsClient,
  DEFAULT_META_FIELDS,
  DEFAULT_BROAD_SEARCH_TERMS,
} from '../meta/client.js';
import type { MetaAdItem, MetaAdsSearchParams } from '../meta/types.js';
import { FxService } from '../fx/fx-service.js';
import { ArgentinaDatosProvider } from '../fx/argentina-datos.js';
import { DolarApiProvider } from '../fx/dolar-api.js';
import { upsertRawAdsInChunks, upsertAdvertisersInChunks } from '../upsert.js';
import { reportProblem } from '../problems.js';
import { getPlatformWatermarkDateString } from '../watermark.js';

export interface IngestMetaOptions {
  limit?: number | null | undefined;
  dateMin?: string | undefined;
  dateMax?: string | undefined;
  skipExisting?: boolean | undefined;
  client?: MetaAdsClient | undefined;
  fxService?: FxService | undefined;
  maxPagesPerQuery?: number | undefined;
  broadSearchTerms?: readonly string[] | string[] | undefined;
  onlyOfficial?: boolean | undefined;
}

export function parseMetaLimit(envVal?: string): number | null {
  if (!envVal) return null;
  const lower = envVal.trim().toLowerCase();
  if (lower === 'none' || lower === 'all' || lower === 'null' || lower === '0') {
    return null;
  }
  const parsed = parseInt(envVal, 10);
  return isNaN(parsed) ? null : parsed;
}

/** Gasto acumulado desde el que una cuenta ya conocida se consulta por su página (cubre el 99,9% del gasto). */
const KNOWN_PAGE_MIN_USD = 10;

/** Inicio de la cobertura regular de Meta: hasta acá se busca hacia atrás el historial de una cuenta nueva. */
export const META_COVERAGE_START = '2026-06-17';

/** Páginas inexistentes en una corrida desde las que se avisa. */
const MISSING_PAGES_ALERT = 50;

export interface PageFailure {
  id: string;
  /** Meta informa que la página no existe: volver a pedirla no sirve. */
  missing: boolean;
}

/**
 * Recorre los avisos de varias páginas. Una sola página inexistente hace fallar el pedido entero,
 * así que ante un error se parte el lote hasta aislarla. Devuelve las páginas que no se pudieron leer.
 */
export async function forEachAdsPage(
  client: Pick<MetaAdsClient, 'iterateAds'>,
  pageIds: string[],
  params: MetaAdsSearchParams,
  maxPages: number,
  onItems: (items: MetaAdItem[]) => Promise<void>
): Promise<PageFailure[]> {
  const pages = client.iterateAds({ ...params, searchPageIds: pageIds }, maxPages)[Symbol.asyncIterator]();
  for (;;) {
    let next: IteratorResult<MetaAdItem[], void>;
    try {
      next = await pages.next();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (pageIds.length === 1 || /rate limit/i.test(message)) {
        console.warn(`[Meta Ingest] Sin respuesta para ${pageIds.length} páginas (${pageIds[0]}…): ${message}`);
        const missing = pageIds.length === 1 && /does not exist/i.test(message);
        return pageIds.map((id) => ({ id, missing }));
      }
      const middle = Math.ceil(pageIds.length / 2);
      return [
        ...(await forEachAdsPage(client, pageIds.slice(0, middle), params, maxPages, onItems)),
        ...(await forEachAdsPage(client, pageIds.slice(middle), params, maxPages, onItems)),
      ];
    }
    if (next.done) return [];
    await onItems(next.value);
  }
}

export async function runMetaIngestion(options: IngestMetaOptions = {}): Promise<{
  adsCollected: number;
  advertisersSaved: number;
  adsSaved: number;
  /** La corrida se cortó por el cupo de Meta: el período quedó incompleto. */
  quotaStop: string | null;
}> {
  const token = process.env['META_ACCESS_TOKEN'];
  if (!token) {
    console.warn('⚠️ META_ACCESS_TOKEN no está definido en el entorno. Omitiendo ingesta de Meta.');
    return { adsCollected: 0, advertisersSaved: 0, adsSaved: 0, quotaStop: null };
  }

  const db = getDb();

  // 1. Precargar tasas de cambio en memoria
  const fxService = options.fxService ?? new FxService();
  try {
    const loadedCount = await fxService.loadFromDatabase();
    if (loadedCount > 0) {
      console.log(`Tasas FX precargadas en memoria desde base de datos: ${loadedCount}`);
    }
  } catch {
    // Continuar
  }

  try {
    const argentinaDatos = new ArgentinaDatosProvider();
    const fetchedRates = await argentinaDatos.fetchHistoricalRates('2022-01-01');
    fxService.addRates(fetchedRates);
  } catch {
    // Continuar con tasas existentes
  }

  try {
    const dolarApi = new DolarApiProvider();
    const today = await dolarApi.fetchCurrentRates();
    if (today) fxService.addRates([today]);
  } catch {
    // Continuar
  }

  try {
    await fxService.syncToDatabase();
  } catch {
    // Continuar
  }

  // 2. Determinar límites y fechas (Watermark incremental)
  let limit: number | null = null;
  if (options.limit !== undefined) {
    limit = options.limit;
  } else if (process.env['META_INGEST_LIMIT']) {
    limit = parseMetaLimit(process.env['META_INGEST_LIMIT']);
  }

  let dateMin = options.dateMin || process.env['META_DATE_MIN'] || undefined;
  const dateMax = options.dateMax || process.env['META_DATE_MAX'] || undefined;
  // Carga histórica: hay más avisos por término que en la ventana diaria
  const historical = dateMax !== undefined && dateMax < META_PUBLISHED_FROM;
  const client =
    options.client ??
    new MetaAdsClient({
      accessToken: token,
      maxRetries: 6,
      initialBackoffMs: 5000,
      // El cupo es el mismo que usa la carga diaria: la histórica no debe agotarlo
      maxUsagePercent: historical ? 90 : undefined,
    });
  const maxPages = options.maxPagesPerQuery ?? (historical ? 1000 : 100);
  const skipExisting = options.skipExisting ?? process.env['BACKFILL_SKIP_EXISTING'] === 'true';

  // Watermark por defecto en modo diario:
  // Cuando no se pasen META_DATE_MIN ni BACKFILL_SKIP_EXISTING=true, aplicamos automáticamente el watermark de Neon
  if (!dateMin && !skipExisting) {
    const watermarkStr = await getPlatformWatermarkDateString('meta', db);
    if (watermarkStr) {
      dateMin = watermarkStr;
      console.log(`⏱️ Modo diario: aplicando watermark incremental Meta desde ${dateMin} (MAX(first_served) - 3 días)`);
    }
  }

  console.log('='.repeat(80));
  console.log('🚀 INGESTA DE META AD LIBRARY (ARGENTINA)');
  console.log(`- ad_active_status: ALL`);
  console.log(`- Límite de avisos por descubrimiento: ${limit === null ? 'Ilimitado (hasta agotar páginas)' : limit}`);
  const onlyOfficial = options.onlyOfficial ?? process.env['META_ONLY_OFFICIAL'] === 'true';
  // El límite acota el descubrimiento: las cuentas conocidas se piden completas para no subestimar su gasto
  const pagesLimit = onlyOfficial ? limit : null;
  if (onlyOfficial) {
    console.log(`- Modo exclusivo: sólo páginas oficiales (META_ONLY_OFFICIAL=true)`);
  }
  if (dateMin || dateMax) {
    console.log(`- Ventana de entrega: ${dateMin ?? 'inicio'} -> ${dateMax ?? 'actualidad'}`);
  }
  console.log(`- skipExisting: ${skipExisting}`);
  console.log('='.repeat(80));

  const entitiesList = loadEntitiesJson();
  const officialPageIds = entitiesList.flatMap((e: EntityData) => {
    const acc = e.official_accounts;
    if (!acc) return [];
    if (Array.isArray(acc)) return acc;
    return acc.meta ?? [];
  });

  const knownPageIds = onlyOfficial
    ? []
    : (
        (await db.execute(sql`
          SELECT a.platform_id AS id
          FROM advertisers a JOIN raw_ads r ON r.advertiser_id = a.id
          WHERE a.platform = 'meta' AND a.platform_id <> '0' AND ${sql.raw(publishedAdsSql('r'))}
          GROUP BY 1
          HAVING sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) >= ${KNOWN_PAGE_MIN_USD}
          ORDER BY sum(coalesce(r.spend_range_max_usd_historical, r.spend_range_min_usd_historical, 0)) DESC
        `)) as unknown as Array<{ id: string }>
      ).map((row) => row.id);
  const metaPageIds = [...new Set([...officialPageIds, ...knownPageIds])];

  const seenAdIds = new Set<string>();
  let totalAdvertisersSaved = 0;
  let totalAdsSaved = 0;

  async function persistBatch(batchAds: MetaAdItem[], batchLabel: string): Promise<void> {
    if (batchAds.length === 0) return;

    const advertisersMap = new Map<
      string,
      ReturnType<typeof client.normalizeAdvertiser> & {
        bylineNormalized?: string | null;
        entityId?: string | null;
        isOfficial?: boolean;
        matchSource?: 'verified' | 'rule' | null;
        inferredType?: 'state_org' | 'party' | 'media' | 'agency' | null;
      }
    >();

    for (const item of batchAds) {
      if (!advertisersMap.has(item.page_id)) {
        const match = resolveAdvertiserMatch(
          {
            platform: 'meta',
            platformId: item.page_id,
            name: item.page_name,
            byline: item.bylines ?? null,
          },
          entitiesList
        );

        const normAdv = client.normalizeAdvertiser(item);
        advertisersMap.set(item.page_id, {
          ...normAdv,
          bylineNormalized: normalizeByline(item.bylines) || null,
          entityId: match.entityId,
          isOfficial: match.isOfficial,
          matchSource: match.matchSource,
          inferredType: match.inferredType,
        });
      }
    }

    const advList = Array.from(advertisersMap.values());
    const advSaved = await upsertAdvertisersInChunks(db, advList, {
      chunkSize: 500,
      // La firma de un aviso viejo no debe reemplazar a la actual
      keepExisting: historical,
    });
    totalAdvertisersSaved += advSaved;

    const adsList = batchAds.map((item) =>
      client.normalizeAd(item, fxService, 'mep')
    );
    const adsSaved = await upsertRawAdsInChunks(db, adsList, { chunkSize: 500, skipExisting });
    totalAdsSaved += adsSaved;

    console.log(
      `💾 [Meta Ingest] Flush incremental (${batchLabel}): persistidos ${adsSaved} anuncios y ${advSaved} anunciantes.`
    );
  }

  const PAGE_BATCH = 10;
  /** Pide todos los avisos de las páginas desde `since` y los guarda. Devuelve las que no respondieron. */
  async function ingestPages(pageIds: string[], since: string | undefined, what: string): Promise<PageFailure[]> {
    const failures: PageFailure[] = [];
    for (let i = 0; i < pageIds.length; i += PAGE_BATCH) {
      if (pagesLimit !== null && seenAdIds.size >= pagesLimit) break;
      const label = `${what}, lote ${i / PAGE_BATCH + 1} de ${Math.ceil(pageIds.length / PAGE_BATCH)}`;
      let pending: MetaAdItem[] = [];
      failures.push(
        ...(await forEachAdsPage(
          client,
          pageIds.slice(i, i + PAGE_BATCH),
          {
            adReachedCountries: ['AR'],
            adType: 'POLITICAL_AND_ISSUE_ADS',
            adActiveStatus: 'ALL',
            fields: DEFAULT_META_FIELDS,
            limit: 250,
            adDeliveryDateMin: since,
            adDeliveryDateMax: dateMax,
          },
          options.maxPagesPerQuery ?? 1000,
          async (items) => {
            for (const item of items) {
              if (seenAdIds.has(item.id)) continue;
              seenAdIds.add(item.id);
              pending.push(item);
            }
            if (pending.length >= 500) {
              await persistBatch(pending, label);
              pending = [];
            }
          }
        ))
      );
      await persistBatch(pending, label);
    }
    return failures;
  }

  // 3. Páginas del catálogo y cuentas ya conocidas, en lotes de 10
  console.log(
    `Consultando ${metaPageIds.length} páginas de Meta (${officialPageIds.length} del catálogo) en lotes de 10...`
  );
  const failures = await ingestPages(metaPageIds, dateMin, 'páginas');
  const knownAds = seenAdIds.size;

  // 4. Barrido general de Argentina iterando sobre términos amplios en español (limit=250)
  const discoveredPageIds = new Set<string>();
  const knownPages = new Set(metaPageIds);
  const broadTerms = options.broadSearchTerms ?? DEFAULT_BROAD_SEARCH_TERMS;
  if (!onlyOfficial && (limit === null || limit > 0)) {
    console.log(
      `Iniciando barrido general de Meta para Argentina con ${broadTerms.length} términos amplios (${broadTerms.join(', ')}) y limit=250...`
    );

    for (const term of broadTerms) {
      if (limit !== null && seenAdIds.size - knownAds >= limit) break;

      console.log(`[Meta Ingest] Consultando término amplio: "${term}"...`);
      let termItems: MetaAdItem[] = [];

      try {
        for await (const page of client.iterateAds(
          {
            searchTerms: term,
            adReachedCountries: ['AR'],
            adType: 'POLITICAL_AND_ISSUE_ADS',
            adActiveStatus: 'ALL',
            fields: DEFAULT_META_FIELDS,
            limit: 250,
            adDeliveryDateMin: dateMin,
            adDeliveryDateMax: dateMax,
          },
          maxPages
        )) {
          for (const item of page) {
            if (!seenAdIds.has(item.id)) {
              seenAdIds.add(item.id);
              termItems.push(item);
              if (!knownPages.has(item.page_id)) discoveredPageIds.add(item.page_id);
              if (limit !== null && seenAdIds.size - knownAds >= limit) break;
            }
          }
          if (termItems.length >= 500) {
            await persistBatch(termItems, `término "${term}" (chunk 500)`);
            termItems = [];
          }
          if (limit !== null && seenAdIds.size - knownAds >= limit) break;
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        reportProblem(`Meta: la búsqueda de cuentas nuevas con "${term}" quedó incompleta (${message}).`);
      }

      if (termItems.length > 0) {
        await persistBatch(termItems, `término "${term}" (final)`);
        termItems = [];
      }
      console.log(`[Meta Ingest] Término "${term}" completado y persistido en Neon. Anuncios acumulados: ${seenAdIds.size}`);
    }
  }

  if (limit !== null && !onlyOfficial && limit > 0 && seenAdIds.size - knownAds >= limit) {
    reportProblem(`Meta: la búsqueda de cuentas nuevas llegó al tope de ${limit} avisos (META_INGEST_LIMIT).`);
  }

  // 5. Una cuenta recién descubierta solo mostró sus avisos de la ventana: se trae también lo anterior
  if (discoveredPageIds.size > 0 && dateMin && dateMin > META_COVERAGE_START && !dateMax) {
    console.log(`Buscando avisos anteriores de ${discoveredPageIds.size} cuentas fuera de la lista conocida...`);
    const newFailures = await ingestPages([...discoveredPageIds], META_COVERAGE_START, 'historial');
    // Se reintentan aparte: necesitan todo el historial, no solo la ventana
    const pendingHistory = newFailures.filter((f) => !f.missing).map((f) => f.id);
    if (pendingHistory.length > 0) failures.push(...(await ingestPages(pendingHistory, META_COVERAGE_START, 'reintento')));
  }

  if (client.quotaStop) reportProblem(`Meta: período incompleto. ${client.quotaStop}.`);

  // 6. Segundo intento para las páginas que fallaron por un motivo pasajero
  const missingCount = failures.filter((f) => f.missing).length;
  // Meta responde lo mismo ante una página borrada y ante un permiso perdido: muchas juntas no son páginas borradas
  if (missingCount > MISSING_PAGES_ALERT) {
    reportProblem(`Meta: ${missingCount} páginas figuran como inexistentes; revisar los permisos del token.`);
  }
  const retryIds = failures.filter((f) => !f.missing).map((f) => f.id);
  if (retryIds.length > 0 && !client.quotaStop) {
    console.log(`Reintentando ${retryIds.length} páginas sin respuesta...`);
    const still = (await ingestPages(retryIds, dateMin, 'reintento')).filter((f) => !f.missing);
    if (still.length > 0) {
      reportProblem(`Meta: ${still.length} páginas sin respuesta tras el reintento: ${still.slice(0, 50).map((f) => f.id).join(', ')}.`);
    }
  }

  console.log(`✅ Total de anuncios únicos recopilados de Meta: ${seenAdIds.size}`);

  // 7. Recalcular agregados de anunciantes de Meta
  if (totalAdsSaved > 0 || totalAdvertisersSaved > 0) {
    console.log('Recalculando agregados de anunciantes de Meta en Neon...');
    await db.execute(sql`
      UPDATE advertisers a
      SET 
        total_creatives = sub.cnt,
        spend_ars = sub.sum_ars,
        spend_usd = sub.sum_usd,
        updated_at = NOW()
      FROM (
        SELECT 
          advertiser_id,
          count(distinct id)::int as cnt,
          coalesce(sum(coalesce(spend_range_max_ars, spend_range_min_ars, 0)), 0)::numeric(18,2) as sum_ars,
          coalesce(sum(coalesce(spend_range_max_usd_historical, spend_range_min_usd_historical, 0)), 0)::numeric(18,2) as sum_usd
        FROM raw_ads
        WHERE platform = 'meta' AND ${sql.raw(publishedAdsSql('raw_ads'))}
        GROUP BY advertiser_id
      ) sub
      WHERE a.id = sub.advertiser_id AND a.platform = 'meta';
    `);
  }

  return {
    adsCollected: seenAdIds.size,
    advertisersSaved: totalAdvertisersSaved,
    adsSaved: totalAdsSaved,
    quotaStop: client.quotaStop,
  };
}

async function main() {
  const result = await runMetaIngestion();

  console.log('='.repeat(80));
  console.log(`✅ INGESTA DE META FINALIZADA:`);
  console.log(`- Anuncios recopilados: ${result.adsCollected}`);
  console.log(`- Anunciantes guardados/actualizados: ${result.advertisersSaved}`);
  console.log(`- Anuncios persistidos en raw_ads: ${result.adsSaved}`);
  console.log('='.repeat(80));

  // Una carga histórica cortada debe figurar como fallida: nada la completa al día siguiente
  const dateMax = process.env['META_DATE_MAX'];
  process.exit(result.quotaStop && dateMax && dateMax < META_PUBLISHED_FROM ? 1 : 0);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error('❌ Error en ingest:meta:', err);
    process.exit(1);
  });
}
