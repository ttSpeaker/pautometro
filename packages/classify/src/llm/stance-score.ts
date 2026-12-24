import type { Stance } from '../types.js';

export interface StanceLabel {
  /** Entidades equivalentes: acertar cualquiera alcanza (p. ej. dirigente y su gobierno). */
  entities: string[];
  stance: Stance;
}

export interface GoldAd {
  ad_id: string;
  advertiser: string;
  title: string | null;
  body: string | null;
  expected: StanceLabel[];
  /** Posturas discutibles: no suman ni restan. */
  debatable: StanceLabel[];
}

export interface StancePrediction {
  entity_id: string;
  stance: Stance;
}

export interface StanceScore {
  correct: number;
  wrong: Array<{ ad_id: string; entity_id: string; stance: Stance }>;
  missed: Array<{ ad_id: string; entities: string[]; stance: Stance }>;
  /** De las posturas asignadas, cuántas son correctas. */
  precision: number;
  /** De las posturas reales, cuántas se detectaron. */
  recall: number;
}

export function scoreStances(gold: GoldAd[], predictions: Map<string, StancePrediction[]>): StanceScore {
  const matches = (label: StanceLabel, p: StancePrediction) =>
    label.stance === p.stance && label.entities.includes(p.entity_id);
  const wrong: StanceScore['wrong'] = [];
  const missed: StanceScore['missed'] = [];
  let correct = 0;
  let expected = 0;

  for (const ad of gold) {
    const assigned = (predictions.get(ad.ad_id) ?? []).filter((p) => p.stance !== 'neutral');
    for (const label of ad.expected) {
      expected += 1;
      if (assigned.some((p) => matches(label, p))) correct += 1;
      else missed.push({ ad_id: ad.ad_id, ...label });
    }
    for (const p of assigned) {
      if (![...ad.expected, ...ad.debatable].some((label) => matches(label, p))) {
        wrong.push({ ad_id: ad.ad_id, ...p });
      }
    }
  }

  return {
    correct,
    wrong,
    missed,
    precision: correct + wrong.length > 0 ? correct / (correct + wrong.length) : 1,
    recall: expected > 0 ? correct / expected : 1,
  };
}
