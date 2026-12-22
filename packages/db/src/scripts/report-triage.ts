import fs from 'node:fs';
import path from 'node:path';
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

import { getDb } from '../client.js';
import { sql } from 'drizzle-orm';

interface RawAdvertiserRow {
  platform: string;
  external_id: string;
  name: string;
  match_source: string | null;
  inferred_type: string | null;
  total_creatives: number;
  spend_usd: string;
  raw_ads_count: string;
  spend_min_usd: string | null;
  spend_max_usd: string | null;
}

interface UnlistedTargetRow {
  normalized_name: string;
  ad_count: string;
  advertiser_count: string;
  spend_for_min: string;
  spend_for_max: string;
  spend_against_min: string;
  spend_against_max: string;
}

function formatUSD(num: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(num);
}

function formatNumber(num: number): string {
  return new Intl.NumberFormat('es-AR').format(num);
}

function getTransparencyUrl(platform: string, externalId: string): string {
  if (platform === 'meta') {
    return `https://www.facebook.com/ads/library/?active_status=all&ad_type=political_and_issue_ads&country=AR&view_all_page_id=${externalId}`;
  }
  return `https://adstransparency.google.com/advertiser/${externalId}?region=AR`;
}

export async function generateTriageReport(): Promise<string> {
  const db = getDb();

  // 1. Consultar anunciantes sin verificar
  // Intentar primero en los últimos 30 días con piso de gasto USD >= 50
  const recentQuery = sql`
    SELECT
      a.platform,
      a.platform_id as external_id,
      a.name,
      a.match_source,
      a.inferred_type,
      COUNT(r.id) as raw_ads_count,
      COALESCE(SUM(r.spend_range_min_usd_historical), 0) as spend_min_usd,
      COALESCE(SUM(r.spend_range_max_usd_historical), 0) as spend_max_usd,
      a.total_creatives,
      a.spend_usd
    FROM advertisers a
    JOIN raw_ads r ON a.id = r.advertiser_id
    WHERE (a.match_source IS DISTINCT FROM 'verified')
      AND (r.first_served >= NOW() - INTERVAL '30 days' OR r.last_served >= NOW() - INTERVAL '30 days')
    GROUP BY a.platform, a.platform_id, a.name, a.match_source, a.inferred_type, a.total_creatives, a.spend_usd
    HAVING COALESCE(SUM(r.spend_range_max_usd_historical), 0) >= 50
    ORDER BY spend_max_usd DESC
    LIMIT 10;
  `;

  const recentResult = (await db.execute(recentQuery)) as unknown as RawAdvertiserRow[];

  let unverifiedAdvertisers: RawAdvertiserRow[] = [];
  let windowDescription = '';

  if (recentResult.length >= 10) {
    unverifiedAdvertisers = recentResult;
    windowDescription = 'Últimos 30 días (gasto >= USD 50)';
  } else if (recentResult.length > 0) {
    // Si hay datos recientes con gasto significativo pero son menos de 10, complementar con acumulado histórico
    const recentIds = recentResult.map((r) => r.external_id);
    const needed = 10 - recentResult.length;

    const fallbackQuery = sql`
      SELECT
        a.platform,
        a.platform_id as external_id,
        a.name,
        a.match_source,
        a.inferred_type,
        COALESCE(r.raw_ads_count, 0) as raw_ads_count,
        COALESCE(r.spend_min_usd, a.spend_usd) as spend_min_usd,
        COALESCE(r.spend_max_usd, a.spend_usd) as spend_max_usd,
        a.total_creatives,
        a.spend_usd
      FROM advertisers a
      LEFT JOIN (
        SELECT advertiser_id, count(*) as raw_ads_count, sum(spend_range_min_usd_historical) as spend_min_usd, sum(spend_range_max_usd_historical) as spend_max_usd
        FROM raw_ads
        GROUP BY advertiser_id
      ) r ON a.id = r.advertiser_id
      WHERE a.match_source IS DISTINCT FROM 'verified'
        AND a.platform_id NOT IN (${sql.join(recentIds.map((id) => sql`${id}`), sql`, `)})
      ORDER BY a.spend_usd DESC
      LIMIT ${needed};
    `;

    const fallbackResult = (await db.execute(fallbackQuery)) as unknown as RawAdvertiserRow[];
    unverifiedAdvertisers = [...recentResult, ...fallbackResult];
    windowDescription = `Últimos 30 días con gasto >= USD 50 (${recentResult.length} anunciantes recientes; complementado con histórico)`;
  } else {
    // Fallback completo al histórico
    const historicalQuery = sql`
      SELECT
        a.platform,
        a.platform_id as external_id,
        a.name,
        a.match_source,
        a.inferred_type,
        COALESCE(r.raw_ads_count, 0) as raw_ads_count,
        COALESCE(r.spend_min_usd, a.spend_usd) as spend_min_usd,
        COALESCE(r.spend_max_usd, a.spend_usd) as spend_max_usd,
        a.total_creatives,
        a.spend_usd
      FROM advertisers a
      LEFT JOIN (
        SELECT advertiser_id, count(*) as raw_ads_count, sum(spend_range_min_usd_historical) as spend_min_usd, sum(spend_range_max_usd_historical) as spend_max_usd
        FROM raw_ads
        GROUP BY advertiser_id
      ) r ON a.id = r.advertiser_id
      WHERE a.match_source IS DISTINCT FROM 'verified'
      ORDER BY a.spend_usd DESC
      LIMIT 10;
    `;
    unverifiedAdvertisers = (await db.execute(historicalQuery)) as unknown as RawAdvertiserRow[];
    windowDescription = 'Acumulado histórico (sin avisos >= USD 50 en los últimos 30 días)';
  }

  // 2. Consultar Top 10 unlisted_targets en creative_classifications
  const unlistedQuery = sql`
    SELECT
      LOWER(TRIM(elem->>'name')) as normalized_name,
      COUNT(DISTINCT cc.raw_ad_id) as ad_count,
      COUNT(DISTINCT ra.advertiser_id) as advertiser_count,
      SUM(CASE WHEN elem->>'stance' = 'for' THEN COALESCE(ra.spend_range_min_usd_historical, 0) ELSE 0 END) as spend_for_min,
      SUM(CASE WHEN elem->>'stance' = 'for' THEN COALESCE(ra.spend_range_max_usd_historical, 0) ELSE 0 END) as spend_for_max,
      SUM(CASE WHEN elem->>'stance' = 'against' THEN COALESCE(ra.spend_range_min_usd_historical, 0) ELSE 0 END) as spend_against_min,
      SUM(CASE WHEN elem->>'stance' = 'against' THEN COALESCE(ra.spend_range_max_usd_historical, 0) ELSE 0 END) as spend_against_max
    FROM creative_classifications cc
    JOIN raw_ads ra ON cc.raw_ad_id = ra.id,
    LATERAL jsonb_array_elements(cc.unlisted_targets_json) as elem
    GROUP BY LOWER(TRIM(elem->>'name'))
    ORDER BY ad_count DESC
    LIMIT 10;
  `;

  let unlistedTargets: UnlistedTargetRow[] = [];
  try {
    unlistedTargets = (await db.execute(unlistedQuery)) as unknown as UnlistedTargetRow[];
  } catch {
    unlistedTargets = [];
  }

  // 3. Armar reporte en Markdown
  const now = new Date().toISOString().replace('T', ' ').slice(0, 19);

  let md = `# 🗳️ Reporte de Triage y Auto-Descubrimiento de Pauta Política\n\n`;
  md += `**Fecha de Generación:** ${now} UTC\n`;
  md += `**Criterio:** Anunciantes con \`match_source IS DISTINCT FROM 'verified'\` ordenados por gasto USD estimado.\n\n`;
  md += `---\n\n`;

  md += `## 1. Top 10 Anunciantes Sin Verificar con Mayor Gasto Estimado\n\n`;
  md += `> **Ventana de análisis:** ${windowDescription}\n`;
  md += `> **Objetivo:** Auditar si deben catalogarse como cuentas oficiales en \`/data/entities.json\` o clasificarse como actores políticos relevantes.\n\n`;

  if (unverifiedAdvertisers.length === 0) {
    md += `_No se encontraron anunciantes sin verificar con gasto registrado._\n\n`;
  } else {
    md += `| # | Plataforma | ID Externo | Nombre del Anunciante | Tipo Inferido | Gasto Estimado USD | Cantidad de Avisos | Enlace Oficial |\n`;
    md += `|---|------------|------------|-----------------------|---------------|--------------------|--------------------|----------------|\n`;

    unverifiedAdvertisers.forEach((adv, idx) => {
      const minUsd = parseFloat(adv.spend_min_usd ?? adv.spend_usd ?? '0');
      const maxUsd = parseFloat(adv.spend_max_usd ?? adv.spend_usd ?? '0');
      const spendFormatted =
        minUsd === maxUsd || isNaN(minUsd)
          ? `~${formatUSD(maxUsd)}`
          : `${formatUSD(minUsd)} - ${formatUSD(maxUsd)}`;

      const adsCount =
        parseInt(adv.raw_ads_count, 10) > 0
          ? formatNumber(parseInt(adv.raw_ads_count, 10))
          : formatNumber(adv.total_creatives || 0);

      const typeLabel = adv.inferred_type ? `\`${adv.inferred_type}\`` : '-';
      const link = `[Ver en ${adv.platform === 'meta' ? 'Meta' : 'Google'}](${getTransparencyUrl(adv.platform, adv.external_id)})`;

      md += `| ${idx + 1} | ${adv.platform} | \`${adv.external_id}\` | ${adv.name.replace(/\|/g, '\\|')} | ${typeLabel} | ${spendFormatted} | ${adsCount} | ${link} |\n`;
    });
    md += `\n`;
  }

  md += `---\n\n`;
  md += `## 2. Top 10 Figuras / Organismos No Listados (\`unlisted_targets\`)\n\n`;
  md += `> **Objetivo:** Figuras u organismos detectados en el texto de avisos que aún no existen en el catálogo cerrado \`/data/entities.json\`.\n\n`;

  if (unlistedTargets.length === 0) {
    md += `_No se registraron menciones a figuras u organismos no listados (aún no se ejecutó la clasificación IA de creatividades en Etapa 3)._\n\n`;
  } else {
    md += `| # | Nombre Detectado | Avisos | Anunciantes | Gasto a Favor (USD) | Gasto en Contra (USD) |\n`;
    md += `|---|------------------|--------|-------------|---------------------|-----------------------|\n`;

    unlistedTargets.forEach((t, idx) => {
      const forMin = parseFloat(t.spend_for_min || '0');
      const forMax = parseFloat(t.spend_for_max || '0');
      const againstMin = parseFloat(t.spend_against_min || '0');
      const againstMax = parseFloat(t.spend_against_max || '0');

      const forFormatted =
        forMin === forMax ? formatUSD(forMax) : `${formatUSD(forMin)} - ${formatUSD(forMax)}`;
      const againstFormatted =
        againstMin === againstMax
          ? formatUSD(againstMax)
          : `${formatUSD(againstMin)} - ${formatUSD(againstMax)}`;

      md += `| ${idx + 1} | **${t.normalized_name}** | ${formatNumber(parseInt(t.ad_count, 10))} | ${formatNumber(parseInt(t.advertiser_count, 10))} | ${forFormatted} | ${againstFormatted} |\n`;
    });
    md += `\n`;
  }

  return md;
}

async function main() {
  const args = process.argv.slice(2);
  let outPath = '';

  for (let i = 0; i < args.length; i++) {
    if ((args[i] === '--out' || args[i] === '-o') && args[i + 1]) {
      outPath = args[i + 1]!;
      i++;
    }
  }

  const report = await generateTriageReport();
  console.log(report);

  if (outPath) {
    const absPath = path.isAbsolute(outPath) ? outPath : path.resolve(process.cwd(), outPath);
    fs.mkdirSync(path.dirname(absPath), { recursive: true });
    fs.writeFileSync(absPath, report, 'utf8');
    console.log(`\n💾 Reporte exportado a: ${absPath}`);
  }

  process.exit(0);
}

// Ejecutar si es el módulo principal
if (process.argv[1] && import.meta.url.endsWith(process.argv[1])) {
  main().catch((err) => {
    console.error('❌ Error al generar reporte de triage:', err);
    process.exit(1);
  });
}
