import { describe, it, expect } from 'vitest';
import { formatCurrencyARS, formatCurrencyUSD, getTopGoogleArgentinaAdvertisers } from './sample-google.js';

describe('Sample Google Script', () => {
  it('formats currency correctly in ARS and USD', () => {
    const ars = formatCurrencyARS(1500000);
    expect(ars).toContain('1.500.000');

    const usd = formatCurrencyUSD(25000);
    expect(usd).toContain('25,000');
  });

  it('reads dataset and returns top 10 advertisers with historical USD conversion', async () => {
    const top10 = await getTopGoogleArgentinaAdvertisers({ limit: 10, rateType: 'oficial' });
    expect(top10.length).toBe(10);
    expect(top10[0]?.spendUsdHistorical).toBeGreaterThan(0);
    expect(top10[0]?.spendUsdHistorical).toBeGreaterThanOrEqual(top10[1]?.spendUsdHistorical ?? 0);
    expect(top10[0]?.platform).toBe('google');
  });
});
