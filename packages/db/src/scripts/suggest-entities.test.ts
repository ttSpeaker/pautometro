import { describe, it, expect, vi } from 'vitest';
import {
  normalizeString,
  classifyCorporatePattern,
  findPendingAliasMatches,
  suggestEntities,
  type RawAdvertiserCandidate,
} from './suggest-entities.js';
import type { EntityData } from '@gastos/shared';
import type { Database } from '../client.js';

describe('suggest-entities script', () => {
  describe('normalizeString', () => {
    it('normalizes casing, diacritics, and punctuation', () => {
      expect(normalizeString('Unión por la Patria')).toBe('union por la patria');
      expect(normalizeString('  ¡CAMBIA MENDOZA! - A.P.  ')).toBe('cambia mendoza a p');
      expect(normalizeString('25WATTS S.A.')).toBe('25watts s a');
      expect(normalizeString('')).toBe('');
      expect(normalizeString(null)).toBe('');
    });
  });

  describe('classifyCorporatePattern', () => {
    it('classifies state and municipal entities', () => {
      expect(classifyCorporatePattern('Municipalidad de San Isidro')).toBe('Municipio / Estado local');
      expect(
        classifyCorporatePattern('SUBSECRETARIA DE TESORERIA GENERAL Y CREDITO PUBLICO DE LA PROV DE CORDOBA')
      ).toBe('Municipio / Estado local');
      expect(classifyCorporatePattern('Secretaría de Medios y Comunicación Pública')).toBe('Municipio / Estado local');
      expect(classifyCorporatePattern('Honorable Concejo Deliberante')).toBe('Municipio / Estado local');
    });

    it('classifies political parties and electoral alliances', () => {
      expect(classifyCorporatePattern('Ciudadanos Unidos A.P. - Alianza')).toBe('Alianza / Partido');
      expect(classifyCorporatePattern('CAMBIA MENDOZA')).toBe('Alianza / Partido');
      expect(classifyCorporatePattern('Partido Socialista')).toBe('Alianza / Partido');
      expect(classifyCorporatePattern('Frente chaqueno')).toBe('Alianza / Partido');
      expect(classifyCorporatePattern('Acción Vecinal San Isidro es Distinto')).toBe('Alianza / Partido');
      expect(classifyCorporatePattern('SOMOS FUEGUINOS')).toBe('Alianza / Partido');
    });

    it('classifies NGOs, unions, and cooperatives', () => {
      expect(classifyCorporatePattern('NUEVAS NOTICIAS COOPERATIVA DE TRABAJO LIMITADA')).toBe(
        'ONG / Sindicato / Coop'
      );
      expect(
        classifyCorporatePattern('ASOCIACION CIVIL CASA DE LA COMUNIDAD ORGANIZADA ESTEBAN ECHEVERRIA')
      ).toBe('ONG / Sindicato / Coop');
      expect(classifyCorporatePattern('Fundación Imagina Salta')).toBe('ONG / Sindicato / Coop');
      expect(classifyCorporatePattern('Greenpeace Argentina')).toBe('ONG / Sindicato / Coop');
      expect(classifyCorporatePattern('Acción Cívica')).toBe('ONG / Sindicato / Coop');
    });

    it('classifies agencies, media and corporate entities', () => {
      expect(classifyCorporatePattern('Performance Online')).toBe('Agencia / Empresa SRL-SAS-SA');
      expect(classifyCorporatePattern('Quarq SAS')).toBe('Agencia / Empresa SRL-SAS-SA');
      expect(classifyCorporatePattern('Green Consult SRL')).toBe('Agencia / Empresa SRL-SAS-SA');
      expect(classifyCorporatePattern('EL CRONISTA COMERCIAL S.A.')).toBe('Agencia / Empresa SRL-SAS-SA');
      expect(classifyCorporatePattern('Página 31 Comunicación')).toBe('Agencia / Empresa SRL-SAS-SA');
      expect(classifyCorporatePattern('25WATTS S.A.')).toBe('Agencia / Empresa SRL-SAS-SA');
    });

    it('classifies ambiguous or opaque individual/slogan pages as Operador opaco', () => {
      expect(classifyCorporatePattern('Petrun')).toBe('Operador opaco');
      expect(classifyCorporatePattern('Ratio oficial')).toBe('Operador opaco');
      expect(classifyCorporatePattern('Rodrigo Eduardo Aranda')).toBe('Operador opaco');
      expect(classifyCorporatePattern('Los Levantados')).toBe('Operador opaco');
      expect(classifyCorporatePattern('Eligiendo')).toBe('Operador opaco');
    });
  });

  describe('findPendingAliasMatches', () => {
    const mockEntities: EntityData[] = [
      {
        id: 'rodrigo-de-loredo',
        name: 'Rodrigo de Loredo',
        type: 'person',
        aliases: ['Rodrigo de Loredo', 'De Loredo'],
        official_accounts: { google: [], meta: [] },
        cuit_candidates: [],
        metadata: {},
      },
      {
        id: 'pts',
        name: 'Partido de Trabajadores por el Socialismo',
        type: 'party',
        aliases: ['PTS', 'Partido de Trabajadores por el Socialismo Orden Nacional'],
        official_accounts: { google: [], meta: [] },
        cuit_candidates: [],
        metadata: {},
      },
    ];

    it('matches advertiser names or bylines with entity aliases', () => {
      const candidates: RawAdvertiserCandidate[] = [
        {
          platform: 'google',
          platform_id: 'AR12480539788052529153',
          name: 'Rodrigo de Loredo',
          byline: null,
          total_creatives: 98,
          spend_usd: '36203.97',
        },
        {
          platform: 'google',
          platform_id: 'AR17251911659753046017',
          name: 'PARTIDO DE TRABAJADORES POR EL SOCIALISMO ORDEN NACIONAL',
          byline: null,
          total_creatives: 23,
          spend_usd: '21504.68',
        },
        {
          platform: 'google',
          platform_id: 'AR13330527937783398401',
          name: 'Performance Online',
          byline: null,
          total_creatives: 522,
          spend_usd: '313170.99',
        },
      ];

      const { aliasMatches, unmappedAdvertisers } = findPendingAliasMatches(candidates, mockEntities);

      expect(aliasMatches).toHaveLength(2);
      expect(aliasMatches[0]?.entity_id).toBe('rodrigo-de-loredo');
      expect(aliasMatches[0]?.platform_id).toBe('AR12480539788052529153');
      expect(aliasMatches[1]?.entity_id).toBe('pts');
      expect(aliasMatches[1]?.platform_id).toBe('AR17251911659753046017');

      expect(unmappedAdvertisers).toHaveLength(1);
      expect(unmappedAdvertisers[0]?.name).toBe('Performance Online');
      expect(unmappedAdvertisers[0]?.categoria).toBe('Agencia / Empresa SRL-SAS-SA');
    });

    it('matches byline when name does not match directly', () => {
      const candidates: RawAdvertiserCandidate[] = [
        {
          platform: 'meta',
          platform_id: 'meta_123',
          name: 'Página Oficial Cordobesa',
          byline: 'Rodrigo de Loredo',
          total_creatives: 15,
          spend_usd: '4500.00',
        },
      ];

      const { aliasMatches } = findPendingAliasMatches(candidates, mockEntities);
      expect(aliasMatches).toHaveLength(1);
      expect(aliasMatches[0]?.entity_id).toBe('rodrigo-de-loredo');
    });
  });

  describe('suggestEntities execution', () => {
    it('executes database query and prints tables without throwing', async () => {
      const mockDb = {
        execute: vi.fn().mockResolvedValue([
          {
            platform: 'google',
            platform_id: 'AR12480539788052529153',
            name: 'Rodrigo de Loredo',
            byline: null,
            total_creatives: 98,
            spend_usd: '36203.97',
          },
        ]),
      } as unknown as Database;

      const consoleTableSpy = vi.spyOn(console, 'table').mockImplementation(() => {});
      const consoleLogSpy = vi.spyOn(console, 'log').mockImplementation(() => {});

      await suggestEntities(mockDb);

      expect(mockDb.execute).toHaveBeenCalled();
      expect(consoleTableSpy).toHaveBeenCalled();

      consoleTableSpy.mockRestore();
      consoleLogSpy.mockRestore();
    });
  });
});
