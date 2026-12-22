import { describe, it, expect } from 'vitest';
import type { EntityData } from './entities.js';
import {
  inferAdvertiserRule,
  findVerifiedEntity,
  resolveAdvertiserMatch,
  normalizeRuleText,
} from './rules.js';

const mockEntities: EntityData[] = [
  {
    id: 'union-civica-radical',
    name: 'Unión Cívica Radical',
    type: 'party',
    affiliation: 'UCR',
    aliases: ['UCR', 'Comité Nacional de la UCR', 'Unión Cívica Radical Comité Nacional'],
    official_accounts: {
      meta: ['100064829102931'],
      google: ['AR_UCR_OFFICIAL_123'],
    },
    cuit_candidates: [],
    metadata: {},
  },
  {
    id: 'propuesta-republicana',
    name: 'PRO - Propuesta Republicana',
    type: 'party',
    affiliation: 'PRO',
    aliases: ['PRO', 'Propuesta Republicana'],
    official_accounts: {
      meta: ['200098765432100'],
      google: ['AR_PRO_OFFICIAL_456'],
    },
    cuit_candidates: [],
    metadata: {},
  },
  {
    id: 'gobierno-caba',
    name: 'Gobierno de la Ciudad Autónoma de Buenos Aires',
    type: 'government',
    affiliation: 'GCBA',
    aliases: ['GCBA', 'Gobierno de la Ciudad de Buenos Aires', 'Buenos Aires Ciudad'],
    official_accounts: {
      meta: [],
      google: ['AR_GCBA_OFFICIAL_789'],
    },
    cuit_candidates: [],
    metadata: {},
  },
  {
    id: 'union-por-la-patria',
    name: 'Unión por la Patria',
    type: 'coalition',
    affiliation: 'UxP',
    aliases: ['UxP', 'Frente de Todos'],
    official_accounts: {
      meta: [],
      google: ['AR07274708712818737153'],
    },
    cuit_candidates: [],
    metadata: {},
  },
];

describe('Deterministic Advertiser Rules Engine', () => {
  describe('Text normalization for rules', () => {
    it('normalizes diacritics, spaces and case', () => {
      expect(normalizeRuleText('  Municipalidad de Córdoba!  ')).toBe('MUNICIPALIDAD DE CORDOBA');
      expect(normalizeRuleText('Cámara de Diputados')).toBe('CAMARA DE DIPUTADOS');
      expect(normalizeRuleText(null)).toBe('');
    });
  });

  describe('State organization rules (inferAdvertiserRule)', () => {
    it('identifies municipal governments regardless of accents and casing', () => {
      const match1 = inferAdvertiserRule('Municipalidad de Rosario', null, mockEntities);
      expect(match1).not.toBeNull();
      expect(match1?.matchSource).toBe('rule');
      expect(match1?.inferredType).toBe('state_org');
      expect(match1?.isOfficial).toBe(false);

      const match2 = inferAdvertiserRule('MUNICIPALIDAD DE USHUAIA', null, mockEntities);
      expect(match2?.inferredType).toBe('state_org');
      expect(match2?.isOfficial).toBe(false);

      const match3 = inferAdvertiserRule('Municipalidad de Río Grande', null, mockEntities);
      expect(match3?.inferredType).toBe('state_org');
    });

    it('identifies provincial governments', () => {
      const match = inferAdvertiserRule('Gobierno de la Provincia de Córdoba', null, mockEntities);
      expect(match?.matchSource).toBe('rule');
      expect(match?.inferredType).toBe('state_org');
      expect(match?.isOfficial).toBe(false);
    });

    it('identifies city governments', () => {
      const match = inferAdvertiserRule('Gobierno de la Ciudad de Salta', null, mockEntities);
      expect(match?.matchSource).toBe('rule');
      expect(match?.inferredType).toBe('state_org');
      expect(match?.isOfficial).toBe(false);
    });

    it('identifies ministries', () => {
      const match = inferAdvertiserRule('MINISTERIO DE GOBIERNO DE LA PROVINCIA DEL CHUBUT', null, mockEntities);
      expect(match?.matchSource).toBe('rule');
      expect(match?.inferredType).toBe('state_org');
    });

    it('identifies legislative and deliberative bodies', () => {
      expect(inferAdvertiserRule('Honorable Concejo Deliberante de Morón', null, mockEntities)?.inferredType).toBe('state_org');
      expect(inferAdvertiserRule('Legislatura de la Provincia de Santa Fe', null, mockEntities)?.inferredType).toBe('state_org');
      expect(inferAdvertiserRule('Senado de la Nación', null, mockEntities)?.inferredType).toBe('state_org');
      expect(inferAdvertiserRule('Cámara de Diputados de la Nación', null, mockEntities)?.inferredType).toBe('state_org');
    });

    it('identifies state org by byline if name is generic', () => {
      const match = inferAdvertiserRule('Prensa y Comunicación', 'Municipalidad de La Matanza', mockEntities);
      expect(match?.matchSource).toBe('rule');
      expect(match?.inferredType).toBe('state_org');
    });
  });

  describe('District party variants rules (inferAdvertiserRule)', () => {
    it('matches district variants starting with party name + DISTRITO', () => {
      const match1 = inferAdvertiserRule('Unión Cívica Radical Distrito Córdoba', null, mockEntities);
      expect(match1).toEqual({
        entityId: 'union-civica-radical',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });

      const match2 = inferAdvertiserRule('UCR - DISTRITO CAPITAL', null, mockEntities);
      expect(match2).toEqual({
        entityId: 'union-civica-radical',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });

      const match3 = inferAdvertiserRule('PRO Distrito Capital', null, mockEntities);
      expect(match3).toEqual({
        entityId: 'propuesta-republicana',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });
    });

    it('matches national variants starting with party name + ORDEN NACIONAL', () => {
      const match = inferAdvertiserRule('UNION CIVICA RADICAL ORDEN NACIONAL', null, mockEntities);
      expect(match).toEqual({
        entityId: 'union-civica-radical',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });

      const match2 = inferAdvertiserRule('Propuesta Republicana Orden Nacional', null, mockEntities);
      expect(match2).toEqual({
        entityId: 'propuesta-republicana',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });
    });

    it('matches province variants starting with party name + province name', () => {
      const match1 = inferAdvertiserRule('Unión Cívica Radical Mendoza', null, mockEntities);
      expect(match1).toEqual({
        entityId: 'union-civica-radical',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });

      const match2 = inferAdvertiserRule('PRO Buenos Aires', null, mockEntities);
      expect(match2).toEqual({
        entityId: 'propuesta-republicana',
        matchSource: 'rule',
        inferredType: 'party',
        isOfficial: false,
      });
    });
  });

  describe('False positives rejection (must NOT match)', () => {
    it('rejects media outlets and blogs mentioning a party', () => {
      expect(inferAdvertiserRule('Noticias UCR Córdoba', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('Diario PRO San Juan', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('El Cronista Radical', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('Portal Noticias PRO Mendoza', null, mockEntities)).toBeNull();
    });

    it('rejects militant or third-party accounts mentioning a party', () => {
      expect(inferAdvertiserRule('Militantes de la UCR La Plata', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('Amigos del PRO', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('Juventud Radical', null, mockEntities)).toBeNull();
    });

    it('rejects slogan/campaign names not matching district or province', () => {
      expect(inferAdvertiserRule('UCR en Lucha', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('PRO Noticias', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('Propuesta Republicana 2027', null, mockEntities)).toBeNull();
    });

    it('rejects regular commercial companies and agencies', () => {
      expect(inferAdvertiserRule('ARTE GRAFICO EDITORIAL ARGENTINO S A', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('TALAR PRODUCCIONES S.A.', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('Persona Media SRL', null, mockEntities)).toBeNull();
      expect(inferAdvertiserRule('NQN Solidario', null, mockEntities)).toBeNull();
    });
  });

  describe('Strict Priority: verified > rule', () => {
    it('findVerifiedEntity finds entity by platformId', () => {
      const verified = findVerifiedEntity('google', 'AR_UCR_OFFICIAL_123', mockEntities);
      expect(verified?.id).toBe('union-civica-radical');

      const notFound = findVerifiedEntity('google', 'UNKNOWN_ID', mockEntities);
      expect(notFound).toBeNull();
    });

    it('matches verified official accounts with is_official = true', () => {
      const result = resolveAdvertiserMatch(
        {
          platform: 'google',
          platformId: 'AR_UCR_OFFICIAL_123',
          name: 'Comité Nacional UCR',
        },
        mockEntities
      );

      expect(result.matchSource).toBe('verified');
      expect(result.isOfficial).toBe(true);
      expect(result.entityId).toBe('union-civica-radical');
      expect(result.inferredType).toBeNull();
    });

    it('handles prefixed and clean platform IDs for verified match', () => {
      const result = resolveAdvertiserMatch(
        {
          platform: 'google',
          platformId: 'google:AR07274708712818737153',
          name: 'Unión por la Patria',
        },
        mockEntities
      );

      expect(result.matchSource).toBe('verified');
      expect(result.isOfficial).toBe(true);
      expect(result.entityId).toBe('union-por-la-patria');
    });

    it('verified match overrides rule even if name would match state_org or party rule', () => {
      const result = resolveAdvertiserMatch(
        {
          platform: 'google',
          platformId: 'AR_GCBA_OFFICIAL_789',
          name: 'Gobierno de la Ciudad de Buenos Aires',
        },
        mockEntities
      );

      expect(result.matchSource).toBe('verified');
      expect(result.isOfficial).toBe(true);
      expect(result.entityId).toBe('gobierno-caba');
    });

    it('rule match sets match_source = rule and is_official = false strictly', () => {
      const result = resolveAdvertiserMatch(
        {
          platform: 'google',
          platformId: 'AR_RANDOM_DISTRICT_ID',
          name: 'Unión Cívica Radical Distrito Córdoba',
        },
        mockEntities
      );

      expect(result.matchSource).toBe('rule');
      expect(result.isOfficial).toBe(false);
      expect(result.entityId).toBe('union-civica-radical');
      expect(result.inferredType).toBe('party');
    });

    it('returns all nulls and is_official = false when no verified or rule matches', () => {
      const result = resolveAdvertiserMatch(
        {
          platform: 'google',
          platformId: 'AR_UNKNOWN_COMPANY',
          name: 'Empresa Privada de Publicidad S.A.',
        },
        mockEntities
      );

      expect(result.matchSource).toBeNull();
      expect(result.isOfficial).toBe(false);
      expect(result.entityId).toBeNull();
      expect(result.inferredType).toBeNull();
    });
  });
});
