import { describe, expect, it } from 'vitest';
import { agreedBy } from './import-focus.js';

describe('agreedBy', () => {
  it('needs an independent model that read the same thing', () => {
    expect(agreedBy('favorable', [['a', 'otro'], ['b', 'favorable']])).toEqual(['b']);
    expect(agreedBy('favorable', [['a', 'otro'], ['b', 'otro']])).toEqual([]);
    expect(agreedBy('otro', [['a', undefined], ['b', 'desfavorable']])).toEqual([]);
  });
});
