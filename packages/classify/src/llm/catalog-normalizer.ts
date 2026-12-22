import { normalizeRuleText } from '@gastos/shared';
import type { AdClassification, TargetItem, UnlistedTargetItem } from '../types.js';
import type { EntitySummary } from './client.js';

/**
 * Normaliza y valida estrictamente los targets y unlisted_targets devueltos por el LLM:
 * 1. Si un target tiene un entity_id que NO existe en el catálogo, verifica si matchea por alias
 *    o nombre normalizado. Si matchea, lo corrige al ID canónico; si no existe, lo mueve a unlisted_targets.
 * 2. Si un unlisted_target tiene un nombre que SÍ matchea con una entidad del catálogo (por nombre o alias),
 *    lo promueve automáticamente a targets con su ID canónico.
 * 3. Deduplica y resuelve inconsistencias entre targets oficiales y figuras no listadas.
 */
export function normalizeClassificationTargets(
  classification: AdClassification,
  entities: EntitySummary[]
): AdClassification {
  const canonicalIds = new Set<string>();
  const aliasToEntity = new Map<string, EntitySummary>();

  for (const ent of entities) {
    canonicalIds.add(ent.id);

    // Index normalized ID (both as-is and with dashes replaced by spaces)
    aliasToEntity.set(normalizeRuleText(ent.id), ent);
    aliasToEntity.set(normalizeRuleText(ent.id.replace(/-/g, ' ')), ent);

    // Index normalized Name
    aliasToEntity.set(normalizeRuleText(ent.name), ent);

    // Index normalized Aliases
    if (ent.aliases) {
      for (const al of ent.aliases) {
        aliasToEntity.set(normalizeRuleText(al), ent);
        aliasToEntity.set(normalizeRuleText(al.replace(/-/g, ' ')), ent);
      }
    }
  }

  const targetMap = new Map<string, TargetItem>();
  const finalUnlisted: UnlistedTargetItem[] = [];

  const addTarget = (t: TargetItem) => {
    const existing = targetMap.get(t.entity_id);
    if (!existing) {
      targetMap.set(t.entity_id, t);
    } else {
      const higherConf = Math.max(existing.confidence, t.confidence);
      const chosenStance = existing.stance !== 'neutral' ? existing.stance : t.stance;
      targetMap.set(t.entity_id, {
        ...existing,
        stance: chosenStance,
        confidence: higherConf,
      });
    }
  };

  // 1. Validar targets
  for (const rawTarget of classification.targets) {
    const rawId = rawTarget.entity_id.trim();

    if (canonicalIds.has(rawId)) {
      addTarget(rawTarget);
      continue;
    }

    const norm = normalizeRuleText(rawId);
    const matched =
      aliasToEntity.get(norm) ??
      aliasToEntity.get(normalizeRuleText(rawId.replace(/-/g, ' ')));

    if (matched) {
      addTarget({
        ...rawTarget,
        entity_id: matched.id,
      });
    } else {
      // Slug inventado o no listado -> mover a unlisted_targets
      const readableName = rawId
        .split('-')
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');

      finalUnlisted.push({
        name: readableName,
        stance: rawTarget.stance,
        confidence: rawTarget.confidence,
        reasoning: `Movido desde targets: "${rawId}" no pertenece al catálogo cerrado`,
      });
    }
  }

  // 2. Validar unlisted_targets (promover si matchea entidad oficial)
  for (const rawUnlisted of classification.unlisted_targets) {
    const rawName = rawUnlisted.name.trim();
    const norm = normalizeRuleText(rawName);
    const matched =
      aliasToEntity.get(norm) ??
      aliasToEntity.get(normalizeRuleText(rawName.replace(/-/g, ' ')));

    if (matched) {
      addTarget({
        entity_id: matched.id,
        stance: rawUnlisted.stance,
        confidence: rawUnlisted.confidence,
      });
    } else {
      finalUnlisted.push(rawUnlisted);
    }
  }

  // 3. Deduplicar unlisted_targets y remover aquellos cuyo target ya está asignado
  const unlistedMap = new Map<string, UnlistedTargetItem>();
  for (const un of finalUnlisted) {
    const norm = normalizeRuleText(un.name);
    const matched =
      aliasToEntity.get(norm) ??
      aliasToEntity.get(normalizeRuleText(un.name.replace(/-/g, ' ')));

    if (matched && targetMap.has(matched.id)) {
      continue;
    }

    if (!unlistedMap.has(norm)) {
      unlistedMap.set(norm, un);
    } else {
      const existing = unlistedMap.get(norm)!;
      if (un.confidence > existing.confidence) {
        unlistedMap.set(norm, un);
      }
    }
  }

  return {
    ...classification,
    targets: Array.from(targetMap.values()),
    unlisted_targets: Array.from(unlistedMap.values()),
  };
}
