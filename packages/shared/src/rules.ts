import type { EntityData } from './entities.js';

export type MatchSource = 'verified' | 'rule' | null;
export type InferredType = 'state_org' | 'party' | 'media' | 'agency' | null;

export interface InferredAdvertiserRule {
  entityId: string | null;
  matchSource: 'rule';
  inferredType: 'state_org' | 'party' | 'media' | 'agency';
  isOfficial: false;
}

export interface AdvertiserMatchResult {
  entityId: string | null;
  matchSource: MatchSource;
  inferredType: InferredType;
  isOfficial: boolean;
}

/**
 * Normaliza un texto para aplicación determinista de reglas:
 * elimina tildes/diacríticos, pasa a mayúsculas, colapsa espacios y caracteres no alfanuméricos.
 */
export function normalizeRuleText(text?: string | null): string {
  if (!text) return '';
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

/**
 * Lista canónica de provincias y distritos electorales de Argentina (en mayúsculas sin tilde)
 */
export const ARGENTINE_PROVINCES = [
  'BUENOS AIRES',
  'BS AS',
  'BS. AS.',
  'BS.AS.',
  'PROVINCIA DE BUENOS AIRES',
  'CIUDAD AUTONOMA DE BUENOS AIRES',
  'CABA',
  'CAPITAL FEDERAL',
  'CATAMARCA',
  'CHACO',
  'CHUBUT',
  'CORDOBA',
  'CORRIENTES',
  'ENTRE RIOS',
  'FORMOSA',
  'JUJUY',
  'LA PAMPA',
  'LA RIOJA',
  'MENDOZA',
  'MISIONES',
  'NEUQUEN',
  'RIO NEGRO',
  'SALTA',
  'SAN JUAN',
  'SAN LUIS',
  'SANTA CRUZ',
  'SANTA FE',
  'SANTIAGO DEL ESTERO',
  'TIERRA DEL FUEGO',
  'TUCUMAN',
] as const;

/**
 * Patrones inequívocos de organismos públicos y dependencias del Estado argentino.
 */
const STATE_ORG_PATTERNS: RegExp[] = [
  /^MUNICIPALIDAD(?:\s+DE\b|\b)/i,
  /^GOBIERNO\s+DE\s+LA\s+PROVINCIA(?:\s+DE\b|\b)/i,
  /^GOBIERNO\s+DE\s+LA\s+CIUDAD(?:\s+DE\b|\b)/i,
  /^MINISTERIO\s+DE\b/i,
  /^HONORABLE\s+CONCEJO\b/i,
  /^LEGISLATURA\b/i,
  /^SENADO\s+DE\b/i,
  /^CAMARA\s+DE\s+DIPUTADOS\b/i,
];

/**
 * Verifica si un anunciante corresponde a una cuenta oficial verificada en entities.json.
 */
export function findVerifiedEntity(
  platform: string,
  platformId: string,
  entities: EntityData[] = []
): EntityData | null {
  if (!platformId) return null;
  const cleanId = platformId.replace(/^(google|meta):/, '').trim();

  for (const entity of entities) {
    const accs = entity.official_accounts;
    if (Array.isArray(accs)) {
      if (
        accs.includes(cleanId) ||
        accs.includes(`${platform}:${cleanId}`) ||
        accs.includes(platformId)
      ) {
        return entity;
      }
    } else if (accs && typeof accs === 'object') {
      const platformAccs =
        platform === 'google'
          ? (accs as { google?: string[] }).google
          : (accs as { meta?: string[] }).meta;
      if (Array.isArray(platformAccs)) {
        if (
          platformAccs.includes(cleanId) ||
          platformAccs.includes(`${platform}:${cleanId}`) ||
          platformAccs.includes(platformId)
        ) {
          return entity;
        }
      }
    }
  }

  return null;
}

/**
 * Extrae nombres candidatos representativos de un partido político para matcheo de prefijo.
 */
function getPartyCandidateNames(entity: EntityData): string[] {
  const candidates = new Set<string>();

  // 1. Nombre completo de la entidad
  const fullName = normalizeRuleText(entity.name);
  if (fullName.length >= 2) {
    candidates.add(fullName);
  }

  // 2. Si el nombre tiene formato "SIGLA - Nombre Completo" o similar
  if (entity.name.includes('-')) {
    const parts = entity.name.split('-');
    for (const part of parts) {
      const normPart = normalizeRuleText(part);
      if (normPart.length >= 2) {
        candidates.add(normPart);
      }
    }
  }

  // 3. Aliases reconocidos del partido
  if (Array.isArray(entity.aliases)) {
    for (const alias of entity.aliases) {
      const normAlias = normalizeRuleText(alias);
      // Evitar alias demasiado genéricos o que ya incluyan 'distrito'
      if (
        normAlias.length >= 2 &&
        !normAlias.includes('DISTRITO') &&
        !normAlias.includes('ORDEN NACIONAL')
      ) {
        candidates.add(normAlias);
      }
    }
  }

  // Ordenar de mayor a menor longitud para que gane el prefijo más específico
  return Array.from(candidates).sort((a, b) => b.length - a.length);
}

/**
 * Función pura que infiere tipo y pertenencia política para anunciantes sin match verificado.
 *
 * Reglas:
 * 1. Organismos públicos: Si el nombre coincide con patrones de Estado argentino
 *    -> inferred_type = 'state_org', match_source = 'rule', is_official = false.
 * 2. Variantes distritales de partidos (type = 'party'): Si el nombre comienza con el nombre
 *    exacto del partido seguido de DISTRITO, ORDEN NACIONAL o nombre de provincia argentina
 *    -> entity_id = partido.id, inferred_type = 'party', match_source = 'rule', is_official = false.
 */
export function inferAdvertiserRule(
  name?: string | null,
  byline?: string | null,
  entities: EntityData[] = []
): InferredAdvertiserRule | null {
  const normName = normalizeRuleText(name);
  const normByline = normalizeRuleText(byline);

  if (!normName && !normByline) return null;

  // 1. Regla de Organismos Públicos
  for (const pattern of STATE_ORG_PATTERNS) {
    if (pattern.test(normName) || (normByline && pattern.test(normByline))) {
      // Opcionalmente chequear si mapea a un organismo/gobierno conocido en entities
      const matchedGov = entities.find(
        (e) =>
          (e.type === 'government' || e.type === 'state_org') &&
          (normalizeRuleText(e.name) === normName ||
            (Array.isArray(e.aliases) && e.aliases.some((a) => normalizeRuleText(a) === normName)))
      );

      return {
        entityId: matchedGov ? matchedGov.id : null,
        matchSource: 'rule',
        inferredType: 'state_org',
        isOfficial: false,
      };
    }
  }

  // 2. Regla de Variantes Distritales de Partidos Políticos (type === 'party')
  const partyEntities = entities.filter((e) => e.type === 'party');

  for (const party of partyEntities) {
    const candidateNames = getPartyCandidateNames(party);

    for (const cand of candidateNames) {
      // Debe comenzar con el nombre del partido
      if (!normName.startsWith(cand)) continue;

      // Extraer el resto de la cadena eliminando separadores
      const remainder = normName.slice(cand.length).replace(/^[\s\-\/\(\.\:]+/, '').trim();
      if (!remainder) continue;

      // Chequear si el resto comienza con DISTRITO u ORDEN NACIONAL
      const isDistrito = /^DISTRITO\b/i.test(remainder);
      const isOrdenNacional = /^ORDEN\s+NACIONAL\b/i.test(remainder);

      // Chequear si el resto comienza con alguna provincia argentina
      const isProvincia = ARGENTINE_PROVINCES.some((prov) => {
        const regex = new RegExp(`^(?:DE\\s+LA\\s+PROVINCIA\\s+DE\\s+)?${prov}\\b`, 'i');
        return regex.test(remainder);
      });

      if (isDistrito || isOrdenNacional || isProvincia) {
        return {
          entityId: party.id,
          matchSource: 'rule',
          inferredType: 'party',
          isOfficial: false,
        };
      }
    }
  }

  return null;
}

/**
 * Resuelve la coincidencia integral de un anunciante respetando la prioridad estricta:
 * VERIFIED > RULE > NULL.
 *
 * is_official = true SOLO se asigna si match_source = 'verified'.
 */
export function resolveAdvertiserMatch(
  advertiser: {
    platform: string;
    platformId: string;
    name?: string | null;
    byline?: string | null;
  },
  entities: EntityData[] = []
): AdvertiserMatchResult {
  // Prioridad 1: Match verificado por cuenta oficial registrada
  const verified = findVerifiedEntity(advertiser.platform, advertiser.platformId, entities);
  if (verified) {
    return {
      entityId: verified.id,
      matchSource: 'verified',
      inferredType: null,
      isOfficial: true,
    };
  }

  // Prioridad 2: Inferencia determinista por reglas
  const ruleMatch = inferAdvertiserRule(advertiser.name, advertiser.byline, entities);
  if (ruleMatch) {
    return {
      entityId: ruleMatch.entityId,
      matchSource: 'rule',
      inferredType: ruleMatch.inferredType,
      isOfficial: false, // ESTRICTO: Regla nunca marca is_official = true
    };
  }

  // Sin coincidencia
  return {
    entityId: null,
    matchSource: null,
    inferredType: null,
    isOfficial: false,
  };
}
