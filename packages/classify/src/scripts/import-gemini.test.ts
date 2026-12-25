import { describe, expect, it } from 'vitest';
import { reviewReason, toClassification, type GeminiAnswer } from './import-gemini.js';

const ad = { id: 'meta:1', anunciante: 'Página', titulo: 'Rutas', texto: 'Gracias Pullaro! La Nación mira para otro lado.' };
const catalog = new Set(['maximiliano-pullaro', 'gobierno-nacional']);
const answer = (over: Partial<GeminiAnswer> = {}): GeminiAnswer => ({
  id: 'meta:1',
  categoria: 'campaign',
  temas: ['obra_publica', 'gestion'],
  actores: [
    { entity_id: 'gobierno-nacional', nombre: 'Nación', postura: 'neutral', cita: 'La Nación' },
    { entity_id: 'maximiliano-pullaro', nombre: 'Pullaro', postura: 'a_favor', cita: 'Gracias Pullaro!' },
  ],
  dudoso: false,
  ...over,
});

describe('toClassification', () => {
  it('uses the actor with a stance as the main one and keeps its quote and model', () => {
    const row = toClassification(answer(), ad, catalog, 'gemini-x');
    expect(row).toMatchObject({
      id: 'class:meta:1', entityId: 'maximiliano-pullaro', stance: 'for', topic: 'obra_publica', confidence: null,
      metadata: { evidenceQuote: 'Gracias Pullaro!', modelVersion: 'gemini-x', importedFrom: 'gemini-cli' },
    });
  });

  it('applies a review decision to neutralise the stance', () => {
    expect(toClassification(answer(), ad, catalog, 'gemini-x', 'neutral').stance).toBe('neutral');
  });

  it('does not take a bare hashtag as a stance', () => {
    const actor = { entity_id: 'maximiliano-pullaro', nombre: 'Pullaro', postura: 'a_favor' as const, cita: '#Pullaro' };
    expect(toClassification(answer({ actores: [actor] }), { ...ad, texto: 'Obras #Pullaro' }, catalog, 'x').stance).toBe('neutral');
  });

  it('rejects invented quotes, unknown entities and misplaced answers', () => {
    const actor = { entity_id: 'maximiliano-pullaro', nombre: 'Pullaro', postura: 'a_favor' as const, cita: 'Pullaro es el mejor' };
    expect(() => toClassification(answer({ actores: [actor] }), ad, catalog, 'x')).toThrow(/textual/);
    expect(() => toClassification(answer({ actores: [{ ...actor, entity_id: 'otro' }] }), ad, catalog, 'x')).toThrow(/catálogo/);
    expect(() => toClassification(answer({ id: 'meta:2' }), ad, catalog, 'x')).toThrow(/se esperaba/);
  });
});

describe('reviewReason', () => {
  it('sends doubtful stances, news and reported speech to review', () => {
    const quote = (cita: string) =>
      answer({ actores: [{ entity_id: 'gobierno-nacional', nombre: 'Nación', postura: 'en_contra', cita }] });
    expect(reviewReason(answer())).toBeNull();
    expect(reviewReason(answer({ dudoso: true }))).not.toBeNull();
    expect(reviewReason(answer({ categoria: 'news_coverage' }))).not.toBeNull();
    expect(reviewReason(quote('el intendente cuestionó al Gobierno'))).not.toBeNull();
    expect(reviewReason(quote('Gray acusó de brutos'))).not.toBeNull();
    expect(reviewReason(answer({ categoria: 'news_coverage', actores: [] }))).toBeNull();
  });
});
