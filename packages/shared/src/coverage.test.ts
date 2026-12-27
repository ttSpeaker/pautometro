import { describe, expect, it } from 'vitest';
import { META_PUBLISHED_FROM, publishedAdsSql } from './coverage.js';

describe('publishedAdsSql', () => {
  it('leaves out only Meta ads that started before the published period', () => {
    const condition = publishedAdsSql('r');
    expect(condition).toContain("r.platform <> 'meta'");
    expect(condition).toContain('r.first_served IS NULL');
    expect(condition).toContain(`r.first_served >= '${META_PUBLISHED_FROM}'`);
  });
});
