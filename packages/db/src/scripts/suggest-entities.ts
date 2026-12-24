import path from 'node:path';
import fs from 'node:fs';
import dotenv from 'dotenv';

// Cargar .env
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

import { sql } from 'drizzle-orm';
import { getDb, type Database } from '../client.js';
import { loadEntitiesJson, type EntityData } from '@gastos/shared';

export type CorporatePattern =
  | 'ONG / Sindicato / Coop'
  | 'Municipio / Estado local'
  | 'Alianza / Partido'
  | 'Agencia / Empresa SRL-SAS-SA'
  | 'Operador opaco';

export interface RawAdvertiserCandidate {
  platform: string;
  platform_id: string;
  name: string;
  byline: string | null;
  total_creatives: number | string;
  spend_usd: string | number;
}

export interface AliasMatchRow {
  entity_id: string;
  platform: string;
  platform_id: string;
  name: string;
  spend_usd: string;
}

export interface UnmappedAdvertiserRow {
  platform: string;
  platform_id: string;
  name: string;
  categoria: CorporatePattern;
  total_creatives: number;
  spend_usd: string;
}

/**
 * Normaliza cadenas para comparación determinista:
 * Minúsculas, remueve acentos/diacríticos y signos de puntuación, colapsa espacios.
 */
export function normalizeString(str?: string | null): string {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Clasifica un anunciante según el patrón observable de su razón social o nombre de fantasía.
 */
export function classifyCorporatePattern(name?: string | null, byline?: string | null): CorporatePattern {
  const normName = normalizeString(name);
  const normByline = normalizeString(byline);
  const text = `${normName} ${normByline}`.trim();

  if (!text) return 'Operador opaco';

  // 1. Municipio / Estado local
  const statePatterns = [
    /\b(municipalidad|municipio|comuna|intendencia)\b/,
    /\b(gobierno|secretaria|subsecretaria|ministerio|legislatura|concejo|defensoria|senado|diputados|tesoreria)\b/,
    /\bdireccion\s+general\b/,
    /\bente\s+autarquico\b/,
    /\bhono?rable\s+concejo\b/,
  ];
  if (statePatterns.some((pattern) => pattern.test(text))) {
    return 'Municipio / Estado local';
  }

  // 2. Alianza / Partido
  const partyPatterns = [
    /\b(partido|partidos|alianza|alianzas|coalicion|agrupacion|movimiento|electoral|vecinal)\b/,
    /\b(distrito|orden\s+nacional|a\s*p\b)/,
    /\b(juntos|cambia|avancemos|despertar|socialista|justicialista|radical|comunista|obrero|peronista|peronismo|kirchnerismo|radicalismo|libertarios)\b/,
    /\b(frente\s+(de\s+)?izquierda|frente\s+renovador|union\s+por\s+la\s+patria|union\s+mendocina|fuerza\s+patria|fuerza\s+tigre|somos\s+fueguinos|neuquinidad)\b/,
    /\bfrente\b/,
  ];
  if (partyPatterns.some((pattern) => pattern.test(text))) {
    return 'Alianza / Partido';
  }

  // 3. ONG / Sindicato / Coop
  const ngoPatterns = [
    /\b(asociacion|asoc|fundacion|cooperativa|coop|sindicato|gremio|mutual|federacion|confederacion)\b/,
    /\b(instituto|centro)\s+de\s+estudios\b/,
    /\baccion\s+civica\b/,
    /\b(ong|ongd|greenpeace|amnistia)\b/,
  ];
  if (ngoPatterns.some((pattern) => pattern.test(text))) {
    return 'ONG / Sindicato / Coop';
  }

  // 4. Agencia / Empresa SRL-SAS-SA
  const agencyPatterns = [
    /\b(s\s*r\s*l|s\s*a\s*s|s\s*a|s\s*h)\b/,
    /\b(sociedad\s+anonima|sociedad\s+de\s+responsabilidad\s+limitada)\b/,
    /\b(media|medios|consult|consultora|consultores|comunicacion|comunicaciones)\b/,
    /\b(marketing|publicidad|advertising|ads|digital|online|brand|studio|group|agencia)\b/,
    /\b(editorial|ediciones|impresiones|producciones|productora)\b/,
    /\b(noticias|diario|periodico|gaceta|cronista|prensa)\b/,
  ];
  if (agencyPatterns.some((pattern) => pattern.test(text))) {
    return 'Agencia / Empresa SRL-SAS-SA';
  }

  // 5. Operador opaco por descarte
  return 'Operador opaco';
}

/**
 * Cruza anunciantes contra aliases de entities.json para encontrar coincidencias pendientes.
 */
export function findPendingAliasMatches(
  advertisersList: RawAdvertiserCandidate[],
  entitiesList: EntityData[]
): {
  aliasMatches: AliasMatchRow[];
  unmappedAdvertisers: UnmappedAdvertiserRow[];
} {
  const aliasMap = new Map<string, string>();

  for (const entity of entitiesList) {
    const candidates = [entity.name, ...(entity.aliases ?? [])];
    for (const alias of candidates) {
      const norm = normalizeString(alias);
      if (norm.length >= 2 && !aliasMap.has(norm)) {
        aliasMap.set(norm, entity.id);
      }
    }
  }

  const aliasMatches: AliasMatchRow[] = [];
  const unmappedAdvertisers: UnmappedAdvertiserRow[] = [];

  for (const row of advertisersList) {
    const normName = normalizeString(row.name);
    const normByline = normalizeString(row.byline);

    let matchedEntityId: string | null = null;
    if (normName && aliasMap.has(normName)) {
      matchedEntityId = aliasMap.get(normName)!;
    } else if (normByline && aliasMap.has(normByline)) {
      matchedEntityId = aliasMap.get(normByline)!;
    }

    const spendNum = typeof row.spend_usd === 'number' ? row.spend_usd : parseFloat(row.spend_usd || '0');
    const creativesNum = typeof row.total_creatives === 'number' ? row.total_creatives : parseInt(String(row.total_creatives || '0'), 10);
    const formattedSpend = `$${spendNum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

    if (matchedEntityId) {
      aliasMatches.push({
        entity_id: matchedEntityId,
        platform: row.platform,
        platform_id: row.platform_id,
        name: row.name,
        spend_usd: formattedSpend,
      });
    } else {
      unmappedAdvertisers.push({
        platform: row.platform,
        platform_id: row.platform_id,
        name: row.name,
        categoria: classifyCorporatePattern(row.name, row.byline),
        total_creatives: creativesNum,
        spend_usd: formattedSpend,
      });
    }
  }

  return { aliasMatches, unmappedAdvertisers };
}

export async function suggestEntities(customDb?: Database): Promise<void> {
  const db = customDb ?? getDb();

  console.log('🔍 Consultando anunciantes no oficiales de alto gasto en Neon (>= USD 3.000)...');

  // Única consulta SQL liviana (< 25 KB de egress)
  const result = await db.execute(sql`
    SELECT platform, platform_id, name, byline, total_creatives, spend_usd 
    FROM advertisers 
    WHERE is_official = false AND spend_usd >= 3000 
    ORDER BY spend_usd DESC 
    LIMIT 200;
  `);

  const rows = result as unknown as RawAdvertiserCandidate[];
  console.log(`Se obtuvieron ${rows.length} anunciantes para análisis.`);

  const entitiesList = loadEntitiesJson();
  console.log(`Catálogo cargado con ${entitiesList.length} entidades oficiales.`);

  const { aliasMatches, unmappedAdvertisers } = findPendingAliasMatches(rows, entitiesList);

  // Tabla 1: Coincidencias de alias pendientes
  console.log('\n' + '='.repeat(100));
  console.log('📌 1. COINCIDENCIAS DE ALIAS PENDIENTES (is_official = false)');
  console.log('   Anunciantes cuyo nombre o byline coincide exactamente con algún alias existente en entities.json');
  console.log('='.repeat(100));
  if (aliasMatches.length === 0) {
    console.log('No se encontraron anunciantes no oficiales que coincidan con aliases del catálogo.');
  } else {
    console.table(aliasMatches, ['entity_id', 'platform', 'platform_id', 'name', 'spend_usd']);
    console.log(`👉 Copiar estos platform_id en official_accounts de cada entity_id en data/entities.json (${aliasMatches.length} cuentas).`);
  }

  // Tabla 2: Top 25 cuentas no mapeadas por inversión
  const top25 = unmappedAdvertisers.slice(0, 25);
  console.log('\n' + '='.repeat(100));
  console.log('🏛️ 2. TOP 25 CUENTAS NO MAPEADAS POR INVERSIÓN');
  console.log('   Ordenadas por spend_usd y clasificadas por patrón de razón social');
  console.log('='.repeat(100));
  console.table(top25, ['platform', 'platform_id', 'name', 'categoria', 'total_creatives', 'spend_usd']);
  console.log('='.repeat(100));
}

async function main() {
  try {
    await suggestEntities();
    process.exit(0);
  } catch (err) {
    console.error('❌ Error en suggest-entities:', err);
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}
