import { describe, it, expect } from 'vitest';
import {
  computeCosineSimilarity,
  buildBehavioralClusters,
} from './cosine-similarity.js';

describe('Cosine Similarity & Behavioral Clustering', () => {
  it('computes exact cosine similarity between sparse vectors', () => {
    const vecA = { 'milei:against': 100, 'massa:for': 50 };
    const vecB = { 'milei:against': 200, 'massa:for': 100 };
    const sim = computeCosineSimilarity(vecA, vecB);

    expect(sim).toBeCloseTo(1.0, 5);
  });

  it('computes zero similarity for orthogonal vectors', () => {
    const vecA = { 'milei:against': 100 };
    const vecB = { 'massa:against': 100 };
    const sim = computeCosineSimilarity(vecA, vecB);

    expect(sim).toBe(0);
  });

  it('groups non-official accounts with similarity >= 0.80 and produces metric labels', () => {
    const advertisers = [
      {
        advertiserId: 'page-1',
        advertiserName: 'Cuentas Claros',
        isOfficial: false,
        classifiedAdsCount: 5,
        spendByDimension: { 'javier-milei:against': 1000, 'sergio-massa:for': 100 },
        totalSpendUsd: 1100,
      },
      {
        advertiserId: 'page-2',
        advertiserName: 'Verdad Ahora',
        isOfficial: false,
        classifiedAdsCount: 4,
        spendByDimension: { 'javier-milei:against': 2000, 'sergio-massa:for': 150 },
        totalSpendUsd: 2150,
      },
      {
        advertiserId: 'page-3',
        advertiserName: 'Libertad Ya',
        isOfficial: false,
        classifiedAdsCount: 5,
        spendByDimension: { 'sergio-massa:against': 1500, 'javier-milei:for': 800 },
        totalSpendUsd: 2300,
      },
    ];

    const clusters = buildBehavioralClusters(advertisers, 0.8);

    expect(clusters.length).toBe(1);
    expect(clusters[0]?.advertisersCount).toBe(2);
    expect(clusters[0]?.advertiserIds.sort()).toEqual(['page-1', 'page-2']);
    expect(clusters[0]?.predominantTarget).toBe('javier-milei');
    expect(clusters[0]?.predominantStance).toBe('against');
    expect(clusters[0]?.clusterName).toMatch(/Bloque coordinado no oficial #01 · 2 cuentas · \d+% del gasto en contra de \[javier-milei\]/);
  });
});
