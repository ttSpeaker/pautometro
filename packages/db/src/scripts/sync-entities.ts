import fs from 'node:fs';
import path from 'node:path';
import { entitiesArraySchema, inferAdvertiserRule } from '@gastos/shared';
import { eq, sql } from 'drizzle-orm';
import { getDb } from '../client.js';
import { entities } from '../schema/entities.js';
import { advertisers } from '../schema/advertisers.js';

async function main() {
  console.log('Sincronizando entidades políticas desde data/entities.json a Neon...');
  const candidates = [
    path.resolve(process.cwd(), 'data/entities.json'),
    path.resolve(process.cwd(), '../../data/entities.json'),
    path.resolve(process.cwd(), '../data/entities.json'),
  ];
  let filePath = '';
  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      filePath = cand;
      break;
    }
  }
  if (!filePath) {
    throw new Error('No se encontró el archivo data/entities.json');
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const parsed = JSON.parse(content);
  const validEntities = entitiesArraySchema.parse(parsed);

  const db = getDb();
  let upsertedCount = 0;

  for (const item of validEntities) {
    await db
      .insert(entities)
      .values({
        id: item.id,
        name: item.name,
        type: item.type,
        affiliation: item.affiliation ?? null,
        currentRole: item.current_role ?? null,
        aliases: item.aliases ?? [],
        officialAccounts: item.official_accounts ?? [],
        cuitCandidates: item.cuit_candidates ?? [],
        parentEntityId: item.parent_entity_id ?? null,
        evidenceUrl: item.evidence_url ?? null,
        metadata: item.metadata ?? {},
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: entities.id,
        set: {
          name: item.name,
          type: item.type,
          affiliation: item.affiliation ?? null,
          currentRole: item.current_role ?? null,
          aliases: item.aliases ?? [],
          officialAccounts: item.official_accounts ?? [],
          cuitCandidates: item.cuit_candidates ?? [],
          parentEntityId: item.parent_entity_id ?? null,
          evidenceUrl: item.evidence_url ?? null,
          metadata: item.metadata ?? {},
          updatedAt: new Date(),
        },
      });
    upsertedCount++;
  }

  console.log(`✅ ${upsertedCount} entidades sincronizadas exitosamente en Neon.`);

  // Construir mapa de cuentas oficiales verificadas (platform:external_id -> entity_id)
  const verifiedMap = new Map<string, string>();
  for (const entity of validEntities) {
    const accounts = entity.official_accounts;
    if (Array.isArray(accounts)) {
      for (const id of accounts) {
        verifiedMap.set(`google:${id}`, entity.id);
        verifiedMap.set(`meta:${id}`, entity.id);
      }
    } else if (accounts && typeof accounts === 'object') {
      for (const id of accounts.google ?? []) {
        verifiedMap.set(`google:${id}`, entity.id);
      }
      for (const id of accounts.meta ?? []) {
        verifiedMap.set(`meta:${id}`, entity.id);
      }
    }
  }

  console.log(`🔍 1. Promocionando anunciantes verificados en SQL (official_accounts: ${verifiedMap.size})...`);
  let verifiedUpdated = 0;

  // Paso 1: Aplicar matches verified directamente con SQL sin descargar raw_ads
  for (const [key, entityId] of verifiedMap.entries()) {
    const [platform, platformId] = key.split(':');
    const updateRes = await db.execute(sql`
      UPDATE advertisers
      SET entity_id = ${entityId},
          match_source = 'verified',
          is_official = true,
          inferred_type = NULL,
          updated_at = NOW()
      WHERE platform = ${platform}
        AND platform_id = ${platformId}
        AND (
          entity_id IS DISTINCT FROM ${entityId}
          OR match_source IS DISTINCT FROM 'verified'
          OR is_official IS DISTINCT FROM true
          OR inferred_type IS NOT NULL
        )
      RETURNING id;
    `);
    verifiedUpdated += (updateRes as unknown[]).length;
  }

  console.log(`✅ Anunciantes verificados actualizados con SQL directo: ${verifiedUpdated}.`);

  // Paso 2: Evaluar inferAdvertiserRule solo sobre anunciantes no verificados
  console.log('🔍 2. Evaluando reglas deterministas sobre anunciantes restantes...');
  const pendingRuleAdvertisers = await db
    .select({
      id: advertisers.id,
      name: advertisers.name,
      byline: advertisers.byline,
      entityId: advertisers.entityId,
      matchSource: advertisers.matchSource,
      isOfficial: advertisers.isOfficial,
      inferredType: advertisers.inferredType,
    })
    .from(advertisers)
    .where(sql`match_source IS DISTINCT FROM 'verified'`);

  let ruleCount = 0;
  let unmappedCount = 0;
  let updatedCount = verifiedUpdated;

  const chunkSize = 50;
  for (let i = 0; i < pendingRuleAdvertisers.length; i += chunkSize) {
    const chunk = pendingRuleAdvertisers.slice(i, i + chunkSize);
    await Promise.all(
      chunk.map(async (adv) => {
        const ruleMatch = inferAdvertiserRule(adv.name, adv.byline, validEntities);

        if (ruleMatch) {
          ruleCount++;
          if (
            adv.entityId !== ruleMatch.entityId ||
            adv.matchSource !== 'rule' ||
            adv.isOfficial !== false ||
            adv.inferredType !== ruleMatch.inferredType
          ) {
            await db
              .update(advertisers)
              .set({
                entityId: ruleMatch.entityId,
                matchSource: 'rule',
                isOfficial: false,
                inferredType: ruleMatch.inferredType,
                updatedAt: new Date(),
              })
              .where(eq(advertisers.id, adv.id));
            updatedCount++;
          }
        } else {
          unmappedCount++;
          if (
            adv.matchSource !== null ||
            adv.isOfficial !== false ||
            adv.inferredType !== null ||
            adv.entityId !== null
          ) {
            await db
              .update(advertisers)
              .set({
                entityId: null,
                matchSource: null,
                isOfficial: false,
                inferredType: null,
                updatedAt: new Date(),
              })
              .where(eq(advertisers.id, adv.id));
            updatedCount++;
          }
        }
      })
    );
  }

  // Paso 3: Sincronizar entity_id y stance en creative_classifications directamente en PostgreSQL
  console.log('🔍 3. Sincronizando entity_id en creative_classifications para anuncios de cuentas oficiales...');
  const ccUpdateRes = await db.execute(sql`
    WITH updated AS (
      UPDATE creative_classifications cc
      SET entity_id = a.entity_id,
          stance = COALESCE(cc.stance, 'for')
      FROM raw_ads r
      JOIN advertisers a ON r.advertiser_id = a.id
      WHERE cc.raw_ad_id = r.id
        AND a.is_official = true
        AND a.entity_id IS NOT NULL
        AND (cc.entity_id IS DISTINCT FROM a.entity_id)
      RETURNING cc.id
    )
    SELECT count(*)::int as count FROM updated;
  `);
  const ccUpdatedCount = (ccUpdateRes as unknown as Array<{ count: number }>)[0]?.count ?? 0;
  console.log(`✅ ${ccUpdatedCount} clasificaciones de creatividades sincronizadas directamente con SQL.`);

  console.log(
    `📊 Resumen: ${pendingRuleAdvertisers.length} anunciantes evaluados (${ruleCount} por regla, ${unmappedCount} sin mapear). ${updatedCount} anunciantes y ${ccUpdatedCount} clasificaciones actualizadas en Neon.`
  );
  process.exit(0);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('❌ Error al sincronizar entidades:', message);
  process.exit(1);
});

