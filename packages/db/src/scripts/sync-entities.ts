import fs from 'node:fs';
import path from 'node:path';
import { entitiesArraySchema, inferAdvertiserRule } from '@gastos/shared';
import { eq } from 'drizzle-orm';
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

  console.log(`🔍 1. Promocionando anunciantes verificados (official_accounts: ${verifiedMap.size})...`);
  const allAdvertisers = await db.select().from(advertisers);
  let verifiedCount = 0;
  let ruleCount = 0;
  let unmappedCount = 0;
  let updatedCount = 0;

  // Paso 1: Aplicar matches verified pisando cualquier match por regla
  const pendingRuleAdvertisers: typeof allAdvertisers = [];

  for (const adv of allAdvertisers) {
    const key = `${adv.platform}:${adv.platformId}`;
    const verifiedEntityId = verifiedMap.get(key);

    if (verifiedEntityId) {
      verifiedCount++;
      if (
        adv.entityId !== verifiedEntityId ||
        adv.matchSource !== 'verified' ||
        adv.isOfficial !== true ||
        adv.inferredType !== null
      ) {
        await db
          .update(advertisers)
          .set({
            entityId: verifiedEntityId,
            matchSource: 'verified',
            isOfficial: true,
            inferredType: null,
            updatedAt: new Date(),
          })
          .where(eq(advertisers.id, adv.id));
        updatedCount++;
      }
    } else {
      pendingRuleAdvertisers.push(adv);
    }
  }

  console.log(`✅ ${verifiedCount} anunciantes verificados aplicados.`);

  // Paso 2: Correr inferAdvertiserRule sobre los anunciantes que no tienen match verified
  console.log(`🔍 2. Evaluando reglas deterministas sobre ${pendingRuleAdvertisers.length} anunciantes restantes...`);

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

  console.log(
    `📊 Resumen: ${allAdvertisers.length} anunciantes (${verifiedCount} verificados, ${ruleCount} por regla, ${unmappedCount} sin mapear). ${updatedCount} actualizados en Neon.`
  );
  process.exit(0);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error('❌ Error al sincronizar entidades:', message);
  process.exit(1);
});
