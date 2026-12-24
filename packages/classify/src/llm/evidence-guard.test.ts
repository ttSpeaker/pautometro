import { describe, expect, it } from 'vitest';
import { acceptsTemperature } from './client.js';
import { enforceStanceEvidence, isLiteralQuote, pickPrimaryTarget } from './evidence-guard.js';
import { scoreStances, type GoldAd } from './stance-score.js';
import type { AdClassification, TargetItem } from '../types.js';

const target = (over: Partial<TargetItem>): TargetItem => ({
  entity_id: 'x', evidence: 'no cumplió nada', voice: 'advertiser', stance: 'against', confidence: 0.9, ...over,
});
const classification = (targets: TargetItem[]): AdClassification => ({
  category: 'attack', targets, unlisted_targets: [], topics: [], evidence_quote: '', overall_confidence: 0.9,
});

describe('evidence guard', () => {
  const text = '🔥 El intendente 𝗻𝗼 𝗰𝘂𝗺𝗽𝗹𝗶𝗼́ nada. "Es un desastre", afirmó Pérez.';

  it('matches quotes despite emojis, accents and decorative fonts, but not paraphrases', () => {
    expect(isLiteralQuote('No cumplió nada', text)).toBe(true);
    expect(isLiteralQuote('No hizo nada', text)).toBe(false);
    expect(isLiteralQuote('', text)).toBe(false);
  });

  it('keeps a stance only when the advertiser says it with a literal quote', () => {
    const stanceOf = (t: TargetItem) => enforceStanceEvidence(classification([t]), text).targets[0]!.stance;
    expect(stanceOf(target({}))).toBe('against');
    expect(stanceOf(target({ voice: 'third_party', evidence: 'Es un desastre' }))).toBe('neutral');
    expect(stanceOf(target({ evidence: 'prometió y mintió' }))).toBe('neutral');
  });

  it('picks the most certain stance over neutral mentions', () => {
    const neutral = target({ entity_id: 'a', stance: 'neutral', confidence: 1 });
    expect(pickPrimaryTarget([neutral, target({ entity_id: 'b' })])?.entity_id).toBe('b');
    expect(pickPrimaryTarget([neutral])?.entity_id).toBe('a');
    expect(pickPrimaryTarget([])).toBeUndefined();
  });

  it('sends temperature only to models that accept it', () => {
    expect(acceptsTemperature('google/gemini-2.5-flash-lite')).toBe(true);
    expect(acceptsTemperature('anthropic/claude-haiku-5.5')).toBe(false);
  });
});

describe('scoreStances', () => {
  const ad = (id: string, over: Partial<GoldAd>): GoldAd => ({
    ad_id: id, advertiser: id, title: null, body: null, expected: [], debatable: [], ...over,
  });

  it('counts correct, wrong and missed stances and ignores debatable ones', () => {
    const gold = [
      ad('1', { expected: [{ entities: ['a', 'b'], stance: 'for' }] }),
      ad('2', { expected: [{ entities: ['a'], stance: 'against' }] }),
      ad('3', { debatable: [{ entities: ['a'], stance: 'for' }] }),
      ad('4', {}),
    ];
    const score = scoreStances(gold, new Map([
      ['1', [{ entity_id: 'b', stance: 'for' as const }]],
      ['3', [{ entity_id: 'a', stance: 'for' as const }]],
      ['4', [{ entity_id: 'a', stance: 'for' as const }]],
    ]));
    expect(score).toMatchObject({ correct: 1, precision: 0.5, recall: 0.5 });
    expect(score.wrong).toHaveLength(1);
    expect(score.missed).toHaveLength(1);
  });
});
