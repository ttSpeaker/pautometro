import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import {
  computeCreativeHash,
  normalizeText,
  computeSpendRange,
  sumSpendRanges,
  normalizeByline,
  entitiesArraySchema,
} from './index.js';

describe('@gastos/shared utilities', () => {
  describe('Text normalization & hashing', () => {
    it('normalizes whitespace and casing', () => {
      expect(normalizeText('  VOTA A   MILEI \n\n 2023  ')).toBe('vota a milei 2023');
      expect(normalizeText(null)).toBe('');
    });

    it('computes deterministic sha256 hash for creative body and title', () => {
      const hash1 = computeCreativeHash('Vota a Milei', 'Elecciones 2023');
      const hash2 = computeCreativeHash('  vota a   milei  ', '  elecciones   2023  ');
      expect(hash1).toBe(hash2);
      expect(hash1).toMatch(/^[a-f0-9]{64}$/);
    });
  });

  describe('Range calculation', () => {
    it('computes lower, upper and midpoint accurately', () => {
      const range = computeSpendRange(100, 500);
      expect(range.lower).toBe(100);
      expect(range.upper).toBe(500);
      expect(range.midpoint).toBe(300);
    });

    it('handles inverted or invalid boundaries conservatively', () => {
      const range = computeSpendRange(500, 100);
      expect(range.lower).toBe(500);
      expect(range.upper).toBe(500);
      expect(range.midpoint).toBe(500);
    });

    it('sums spend ranges correctly', () => {
      const total = sumSpendRanges([
        { lower: 100, upper: 200, midpoint: 150 },
        { lower: 300, upper: 400, midpoint: 350 },
      ]);
      expect(total.lower).toBe(400);
      expect(total.upper).toBe(600);
      expect(total.midpoint).toBe(500);
    });
  });

  describe('Byline normalization', () => {
    it('removes disclaimer prefixes cleanly', () => {
      expect(normalizeByline('Pagado por La Libertad Avanza')).toBe('la libertad avanza');
      expect(normalizeByline('PAID FOR BY UNION POR LA PATRIA')).toBe('union por la patria');
      expect(normalizeByline('Financiado por Juntos por el Cambio')).toBe('juntos por el cambio');
      expect(normalizeByline('Gobierno de la Ciudad')).toBe('gobierno de la ciudad');
    });
  });

  describe('Entities schema validation', () => {
    it('successfully validates data/entities.json with Zod schema', () => {
      const entitiesPath = path.resolve(process.cwd(), 'data/entities.json');
      const raw = fs.readFileSync(entitiesPath, 'utf8');
      const parsed = JSON.parse(raw);
      const result = entitiesArraySchema.safeParse(parsed);
      if (!result.success) {
        console.error('Entities Zod validation error:', JSON.stringify(result.error.issues, null, 2));
      }
      expect(result.success).toBe(true);
      if (result.success) {
        expect(result.data.length).toBeGreaterThanOrEqual(20);
        const milei = result.data.find((e) => e.id === 'javier-milei');
        expect(milei).toBeDefined();
        expect(milei?.type).toBe('person');
      }
    });
  });
});
