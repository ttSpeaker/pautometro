import { describe, it, expect, vi } from 'vitest';
import { AdClassifier, buildSystemPrompt } from './client.js';
import { adClassificationSchema } from '../types.js';
import type OpenAI from 'openai';

describe('AdClassifier & LLM Schemas', () => {
  it('validates structured classification response with Zod', () => {
    const raw = {
      category: 'attack',
      targets: [
        { entity_id: 'sergio-massa', stance: 'against', confidence: 0.95 },
      ],
      unlisted_targets: [
        { name: 'Gabriel Rubinstein', stance: 'against', confidence: 0.8 },
      ],
      topics: ['economia', 'inflacion'],
      evidence_quote: 'Gracias al ministro Massa por el 140% de inflacion',
      overall_confidence: 0.92,
    };

    const parsed = adClassificationSchema.parse(raw);
    expect(parsed.category).toBe('attack');
    expect(parsed.targets[0]?.entity_id).toBe('sergio-massa');
    expect(parsed.targets[0]?.stance).toBe('against');
    expect(parsed.unlisted_targets[0]?.name).toBe('Gabriel Rubinstein');
  });

  it('automatically skips ads with fewer than 20 characters without calling LLM', async () => {
    const mockClient = {
      chat: {
        completions: {
          create: vi.fn(),
        },
      },
    } as unknown as OpenAI;

    const classifier = new AdClassifier({ client: mockClient });
    const result = await classifier.classifySingle({
      id: 'short-1',
      advertiserName: 'Test',
      title: 'Vota',
      body: 'Hola',
    });

    expect(result.executionTier).toBe('skipped_short_text');
    expect(result.classification.category).toBe('other');
    expect(result.classification.evidence_quote).toBe('Texto insuficiente (<20 caracteres)');
    expect(mockClient.chat.completions.create).not.toHaveBeenCalled();
  });

  it('builds system prompt with closed catalog IDs', () => {
    const prompt = buildSystemPrompt([
      { id: 'javier-milei', name: 'Javier Milei', type: 'person', aliases: ['Milei'] },
    ]);

    expect(prompt).toContain('javier-milei');
    expect(prompt).toContain('campaign');
    expect(prompt).toContain('attack');
    expect(prompt).toContain('news_coverage');
    expect(prompt).toContain('institutional');
  });

  it('calls OpenRouter and returns validated classification', async () => {
    const mockResponse = {
      choices: [
        {
          message: {
            content: JSON.stringify({
              category: 'campaign',
              targets: [
                { entity_id: 'javier-milei', stance: 'for', confidence: 0.98 },
              ],
              unlisted_targets: [],
              topics: ['economia', 'libertad'],
              evidence_quote: 'Votá a Javier Milei para terminar con la inflación',
              overall_confidence: 0.95,
            }),
          },
        },
      ],
      usage: {
        prompt_tokens: 150,
        completion_tokens: 45,
      },
    };

    const mockClient = {
      chat: {
        completions: {
          create: vi.fn().mockResolvedValue(mockResponse),
        },
      },
    } as unknown as OpenAI;

    const classifier = new AdClassifier({ client: mockClient });
    const result = await classifier.classifySingle({
      id: 'ad-long',
      advertiserName: 'La Libertad Avanza',
      title: 'Votá a Javier Milei',
      body: 'Votá a Javier Milei para terminar con la inflación y achicar el Estado.',
    });

    expect(result.executionTier).toBe('fast');
    expect(result.classification.category).toBe('campaign');
    expect(result.classification.targets[0]?.entity_id).toBe('javier-milei');
    expect(result.classification.targets[0]?.stance).toBe('for');
    expect(result.inputTokens).toBe(150);
    expect(result.outputTokens).toBe(45);
  });
});
