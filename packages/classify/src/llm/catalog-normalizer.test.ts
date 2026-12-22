import { describe, it, expect } from 'vitest';
import { normalizeClassificationTargets } from './catalog-normalizer.js';
import type { AdClassification } from '../types.js';
import type { EntitySummary } from './client.js';

describe('normalizeClassificationTargets', () => {
  const mockEntities: EntitySummary[] = [
    {
      id: 'javier-milei',
      name: 'Javier Milei',
      type: 'person',
      aliases: ['Milei', 'Presidente Milei', 'El Leon'],
    },
    {
      id: 'axel-kicillof',
      name: 'Axel Kicillof',
      type: 'person',
      aliases: ['Kicillof', 'Gobernador Kicillof'],
    },
    {
      id: 'sergio-massa',
      name: 'Sergio Massa',
      type: 'person',
      aliases: ['Massa', 'Ministro Massa'],
    },
    {
      id: 'cristina-kirchner',
      name: 'Cristina Fernández de Kirchner',
      type: 'person',
      aliases: ['CFK', 'Cristina Kirchner', 'Cristina Fernandez'],
    },
    {
      id: 'la-libertad-avanza',
      name: 'La Libertad Avanza',
      type: 'party',
      aliases: ['LLA', 'Libertarios'],
    },
  ];

  it('keeps valid canonical targets unchanged', () => {
    const raw: AdClassification = {
      category: 'campaign',
      targets: [
        {
          entity_id: 'javier-milei',
          stance: 'for',
          confidence: 0.95,
        },
      ],
      unlisted_targets: [],
      topics: ['economia'],
      evidence_quote: 'Vota a Milei',
      overall_confidence: 0.95,
    };

    const res = normalizeClassificationTargets(raw, mockEntities);
    expect(res.targets).toHaveLength(1);
    expect(res.targets[0]?.entity_id).toBe('javier-milei');
    expect(res.unlisted_targets).toHaveLength(0);
  });

  it('demotes non-catalog targets to unlisted_targets (e.g. gobernador-san-juan, maximo-kirchner)', () => {
    const raw: AdClassification = {
      category: 'attack',
      targets: [
        {
          entity_id: 'gobernador-san-juan',
          stance: 'against',
          confidence: 0.9,
        },
        {
          entity_id: 'maximo-kirchner',
          stance: 'against',
          confidence: 0.85,
        },
      ],
      unlisted_targets: [],
      topics: ['politica'],
      evidence_quote: 'Critica a dirigentes',
      overall_confidence: 0.88,
    };

    const res = normalizeClassificationTargets(raw, mockEntities);
    // Neither is in mockEntities catalog
    expect(res.targets).toHaveLength(0);
    expect(res.unlisted_targets).toHaveLength(2);
    expect(res.unlisted_targets.map((u) => u.name)).toContain('Gobernador San Juan');
    expect(res.unlisted_targets.map((u) => u.name)).toContain('Maximo Kirchner');
    expect(res.unlisted_targets[0]?.stance).toBe('against');
  });

  it('corrects target entity_id if provided as alias (e.g. CFK -> cristina-kirchner)', () => {
    const raw: AdClassification = {
      category: 'attack',
      targets: [
        {
          entity_id: 'cfk',
          stance: 'against',
          confidence: 0.92,
        },
        {
          entity_id: 'el-leon',
          stance: 'for',
          confidence: 0.88,
        },
      ],
      unlisted_targets: [],
      topics: ['elecciones'],
      evidence_quote: 'Cita textual',
      overall_confidence: 0.9,
    };

    const res = normalizeClassificationTargets(raw, mockEntities);
    expect(res.targets).toHaveLength(2);
    expect(res.targets[0]?.entity_id).toBe('cristina-kirchner');
    expect(res.targets[1]?.entity_id).toBe('javier-milei');
    expect(res.unlisted_targets).toHaveLength(0);
  });

  it('promotes catalog entities returned in unlisted_targets (e.g. Axel Kicillof, Sergio Massa) to targets', () => {
    const raw: AdClassification = {
      category: 'news_coverage',
      targets: [],
      unlisted_targets: [
        {
          name: 'Axel Kicillof',
          stance: 'neutral',
          confidence: 0.95,
        },
        {
          name: 'Sergio Massa',
          stance: 'neutral',
          confidence: 0.95,
        },
        {
          name: 'Pedro Pesatti',
          stance: 'neutral',
          confidence: 0.95,
        },
      ],
      topics: ['actualidad'],
      evidence_quote: 'Declaraciones de dirigentes',
      overall_confidence: 0.95,
    };

    const res = normalizeClassificationTargets(raw, mockEntities);
    // Kicillof and Massa should be promoted to targets
    expect(res.targets).toHaveLength(2);
    const targetIds = res.targets.map((t) => t.entity_id);
    expect(targetIds).toContain('axel-kicillof');
    expect(targetIds).toContain('sergio-massa');

    // Pesatti is not in catalog and should remain in unlisted_targets
    expect(res.unlisted_targets).toHaveLength(1);
    expect(res.unlisted_targets[0]?.name).toBe('Pedro Pesatti');
  });

  it('deduplicates promoted entity if it was already in targets', () => {
    const raw: AdClassification = {
      category: 'campaign',
      targets: [
        {
          entity_id: 'javier-milei',
          stance: 'for',
          confidence: 0.8,
        },
      ],
      unlisted_targets: [
        {
          name: 'Milei',
          stance: 'for',
          confidence: 0.95,
        },
      ],
      topics: ['campana'],
      evidence_quote: 'Viva la libertad',
      overall_confidence: 0.9,
    };

    const res = normalizeClassificationTargets(raw, mockEntities);
    expect(res.targets).toHaveLength(1);
    expect(res.targets[0]?.entity_id).toBe('javier-milei');
    expect(res.targets[0]?.confidence).toBe(0.95);
    expect(res.unlisted_targets).toHaveLength(0);
  });
});
