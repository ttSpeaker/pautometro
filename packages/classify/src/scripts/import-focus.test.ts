import { describe, expect, it } from 'vitest';
import { agreedBy, pickAgreed, type Reading } from './import-focus.js';

describe('agreedBy', () => {
  it('needs an independent model that read the same thing', () => {
    expect(agreedBy('favorable', [['a', 'otro'], ['b', 'favorable']])).toEqual(['b']);
    expect(agreedBy('favorable', [['a', 'otro'], ['b', 'otro']])).toEqual([]);
    expect(agreedBy('otro', [['a', undefined], ['b', 'desfavorable']])).toEqual([]);
  });
});

describe('pickAgreed', () => {
  const read = (model: string, focus: Reading['focus'], quote = 'cita'): Reading => ({ model, focus, quote });
  const literal = (q: string) => q === 'cita';

  it('takes the focus shared by two different models', () => {
    const got = pickAgreed([read('a', 'otro'), read('b', 'favorable'), read('c', 'favorable')], literal);
    expect(got).toMatchObject({ model: 'b', focus: 'favorable', agreedBy: ['c'] });
  });
  it('uses the literal quote of the other model that agrees', () => {
    expect(pickAgreed([read('a', 'otro', 'inventada'), read('b', 'otro')], literal)).toMatchObject({ model: 'b', agreedBy: ['a'] });
  });
  it('rejects a lone model, a repeated model, or no literal quote', () => {
    expect(pickAgreed([read('a', 'otro'), read('b', 'favorable')], literal)).toBeNull();
    expect(pickAgreed([read('a', 'otro'), read('a', 'otro')], literal)).toBeNull();
    expect(pickAgreed([read('g/uno', 'otro'), read('g/dos', 'otro')], literal)).toBeNull();
    expect(pickAgreed([read('a', 'otro', 'x'), read('b', 'otro', 'y')], literal)).toBeNull();
  });
});
