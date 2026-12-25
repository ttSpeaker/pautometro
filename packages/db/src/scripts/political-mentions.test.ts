import { describe, expect, it } from 'vitest';
import { buildMentionFilter } from './political-mentions.js';

describe('buildMentionFilter', () => {
  const mentions = buildMentionFilter(['Fundación Faro', 'PRO']);

  it('finds catalog names and offices regardless of accents, case or punctuation', () => {
    expect(mentions('La FUNDACION FARO presentó un informe')).toBe(true);
    expect(mentions('Diputados: así votaron')).toBe(true);
    expect(mentions('#Milei habló anoche')).toBe(true);
  });

  it('only matches at the start of a word', () => {
    expect(mentions('Compromiso con la educación')).toBe(false);
    expect(mentions('Sumate a la campaña por los océanos')).toBe(false);
  });
});
