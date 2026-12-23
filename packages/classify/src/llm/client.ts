import fs from 'node:fs';
import path from 'node:path';
import OpenAI from 'openai';
import { isPlatformBoilerplateText } from '@gastos/shared';
import {
  adClassificationSchema,
  type AdClassification,
  type AdToClassify,
  type ClassifiedAdResult,
} from '../types.js';
import { normalizeClassificationTargets } from './catalog-normalizer.js';

export interface EntitySummary {
  id: string;
  name: string;
  type: string;
  aliases: string[];
}

export function loadCatalogEntities(customPath?: string): EntitySummary[] {
  const candidates = [
    customPath,
    path.resolve(process.cwd(), 'data/entities.json'),
    path.resolve(process.cwd(), '../../data/entities.json'),
    path.resolve(process.cwd(), '../data/entities.json'),
  ].filter(Boolean) as string[];

  const foundPath = candidates.find((p) => fs.existsSync(p));
  if (!foundPath) {
    return [];
  }

  try {
    const raw = fs.readFileSync(foundPath, 'utf-8');
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed)
      ? (parsed as Array<{ id: string; name: string; type: string; aliases?: string[] }>)
      : ((parsed.entities ?? []) as Array<{ id: string; name: string; type: string; aliases?: string[] }>);

    return list.map((e) => ({
      id: e.id,
      name: e.name,
      type: e.type,
      aliases: e.aliases ?? [],
    }));
  } catch {
    return [];
  }
}

export function buildSystemPrompt(entities: EntitySummary[]): string {
  const entitiesCatalogText = entities
    .map((e) => `- ID: "${e.id}" | Nombre: "${e.name}" (${e.type}) | Alias/Variantes: [${e.aliases.join(', ')}]`)
    .join('\n');

  return `Eres el motor de auditoría y clasificación cívica del "Monitor de Pauta Política Digital de Argentina" (pautometro.com.ar).
Tu tarea es analizar el texto de un anuncio político digital y determinar su categoría, postura, actores y temas con objetividad quirúrgica, cero sesgo editorial y estricta adhesión a la evidencia textual.

### CATÁLOGO OFICIAL DE ENTIDADES CERRADAS:
Solo puedes usar como "entity_id" en la lista de "targets" los IDs exactos listados a continuación:
${entitiesCatalogText}

### REGLAS DE CLASIFICACIÓN Y AUDITORÍA:
1. CATEGORÍAS DISPONIBLES:
   - "campaign": Propaganda o proselitismo activo promoviendo una candidatura, partido o propuesta electoral.
   - "attack": Crítica directa, oposición, denuncias o ataques (incluyendo ironía o sarcasmo criollo argentino).
   - "news_coverage": Notas o artículos periodísticos informativos promocionados por medios de prensa donde no hay militancia partidaria del anunciante.
   - "institutional": Gestión y difusión de actos de gobierno, municipios, servicios públicos o trámites estatales sin fin electoralista explícito.
   - "other": Sin contenido político discernible o publicidad comercial/personal desvinculada.

2. PRIORIDAD DE CRÓNICA PERIODÍSTICA ("news_coverage"):
   - Si el texto está redactado como titular o copete informativo en tercera persona reportando un cruce, medida o reclamo político (ej. "X reclama fondos a Y", "Causa judicial: declaraciones de Z") sin tono propagandístico ni llamado a la acción electoral, clasifícalo como "news_coverage" con postura "neutral".

3. DETECCIÓN DE SARCASMO E IRONÍA:
   - En la política argentina es muy común la ironía (ej.: "¿Viste qué barato está el asado? Gracias...", "Votálos de nuevo para seguir comiendo polenta", "La casta tiene empleo").
   - Si el anuncio usa sarcasmo para burlarse o criticar a un dirigente o gobierno, clasifícalo como "attack" hacia esa figura con postura "against".

4. NO FORZAR JURISDICCIONES:
   - Si el anuncio refiere a un gobierno provincial o municipal que NO existe en el catálogo cerrado (ej. Córdoba, Santa Fe, Mendoza, Salta u otros municipios), NUNCA lo asignes a "gobierno-caba", "gobierno-pba" ni "gobierno-nacional" por cercanía territorial o administrativa.
   - Deja "targets" vacío (o solo con las entidades que sí aparezcan explícitamente en el catálogo) y coloca la jurisdicción u organismo en "unlisted_targets".

5. SEPARAR MUNICIPIO DE PROVINCIA:
   - No asignes obras o anuncios de intendentes o municipios bonaerenses a "gobierno-pba" salvo que el texto mencione explícitamente al "Gobierno de la Provincia de Buenos Aires" o a su gobernador. Los municipios sin ID de entidad van a "unlisted_targets".

6. UNLISTED TARGETS (ACTORES FUERA DEL CATÁLOGO):
   - Si el aviso ataca, elogia o refiere a un político u organismo argentino prominente que NO está en el catálogo oficial (por ejemplo: ministros, voceros, intendentes o gobernadores sin ID), agrégalo en "unlisted_targets" con su nombre propio legible, postura y nivel de confianza.

7. POSTURAS PERMITIDAS:
   - "for": El anuncio beneficia o promueve explícitamente a la entidad.
   - "against": El anuncio ataca, critica o ridiculiza a la entidad.
   - "neutral": La entidad es mencionada solo en contexto descriptivo o sin juicio de valor.

8. EVIDENCE QUOTE:
   - Extrae una frase textual EXACTA del anuncio de hasta 180 caracteres que justifique sin ambigüedades la clasificación. Prohibido inventar o parafrasear.

Responde ÚNICAMENTE en el formato JSON estructurado solicitado.`.trim();
}

export const OPENROUTER_JSON_SCHEMA = {
  type: 'object',
  properties: {
    category: {
      type: 'string',
      enum: ['campaign', 'attack', 'news_coverage', 'institutional', 'other'],
      description: 'Categoría principal del anuncio',
    },
    targets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          entity_id: { type: 'string', description: 'ID exacto del catálogo' },
          stance: { type: 'string', enum: ['for', 'against', 'neutral'] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
        },
        required: ['entity_id', 'stance', 'confidence'],
        additionalProperties: false,
      },
    },
    unlisted_targets: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          stance: { type: 'string', enum: ['for', 'against', 'neutral'] },
          confidence: { type: 'number', minimum: 0, maximum: 1 },
          reasoning: { type: 'string' },
        },
        required: ['name', 'stance', 'confidence'],
        additionalProperties: false,
      },
    },
    topics: {
      type: 'array',
      items: { type: 'string' },
      maxItems: 3,
    },
    evidence_quote: {
      type: 'string',
      maxLength: 180,
    },
    overall_confidence: {
      type: 'number',
      minimum: 0,
      maximum: 1,
    },
  },
  required: [
    'category',
    'targets',
    'unlisted_targets',
    'topics',
    'evidence_quote',
    'overall_confidence',
  ],
  additionalProperties: false,
};

export interface ClassifierOptions {
  client?: OpenAI | undefined;
  fastModel?: string | undefined;
  strongModel?: string | undefined;
  entitiesCatalog?: EntitySummary[] | undefined;
  confidenceThreshold?: number | undefined;
  highSpendThresholdUsd?: number | undefined;
  forceStrongFallbackForLowConfidence?: boolean | undefined;
  maxRetries?: number | undefined;
  initialBackoffMs?: number | undefined;
}

export class AdClassifier {
  private client: OpenAI;
  private fastModel: string;
  private strongModel: string;
  private entitiesCatalog: EntitySummary[];
  private confidenceThreshold: number;
  private highSpendThresholdUsd: number;
  private forceStrongFallbackForLowConfidence: boolean;
  private maxRetries: number;
  private initialBackoffMs: number;

  constructor(options: ClassifierOptions = {}) {
    const baseURL = process.env['LLM_BASE_URL'] || 'https://openrouter.ai/api/v1';
    const apiKey = process.env['LLM_API_KEY'] || 'mock-key';

    this.client =
      options.client ??
      new OpenAI({
        baseURL,
        apiKey,
        defaultHeaders: {
          'HTTP-Referer': 'https://pautometro.com.ar',
          'X-Title': 'Pautometro Monitor Civico',
        },
      });

    this.maxRetries = options.maxRetries ?? 3;
    this.initialBackoffMs = options.initialBackoffMs ?? 1000;

    this.fastModel =
      options.fastModel ||
      process.env['LLM_MODEL_FAST'] ||
      'google/gemini-2.5-flash-lite';

    const envStrong = process.env['LLM_MODEL_STRONG'];
    this.strongModel =
      options.strongModel ||
      (envStrong && envStrong !== 'google/gemini-2.5-flash'
        ? envStrong
        : 'openai/gpt-4o-mini');

    this.entitiesCatalog = options.entitiesCatalog ?? loadCatalogEntities();
    this.confidenceThreshold = options.confidenceThreshold ?? 0.75;
    this.highSpendThresholdUsd = options.highSpendThresholdUsd ?? 500;
    this.forceStrongFallbackForLowConfidence =
      options.forceStrongFallbackForLowConfidence ?? true;
  }

  getFastModel(): string {
    return this.fastModel;
  }

  getStrongModel(): string {
    return this.strongModel;
  }

  async classifySingle(ad: AdToClassify): Promise<ClassifiedAdResult> {
    const combinedText = `${ad.title ?? ''} ${ad.body ?? ''}`.trim();

    // 1. REGLA ESTRICTA: Salto automático si tiene < 20 caracteres analizables o es boilerplate de plataforma
    const isBoilerplate =
      isPlatformBoilerplateText(combinedText) ||
      isPlatformBoilerplateText(ad.body) ||
      isPlatformBoilerplateText(ad.title);

    if (combinedText.length < 20 || isBoilerplate) {
      return {
        ad,
        classification: {
          category: 'other',
          targets: [],
          unlisted_targets: [],
          topics: [],
          evidence_quote: isBoilerplate
            ? 'Aviso institucional de plataforma / perfil sin copy político'
            : 'Texto insuficiente (<20 caracteres)',
          overall_confidence: 1.0,
        },
        modelUsed: 'none',
        executionTier: 'skipped_short_text',
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
      };
    }

    const systemPrompt = buildSystemPrompt(this.entitiesCatalog);
    const userPrompt = `ANUNCIANTE: "${ad.advertiserName}"\n${
      ad.title ? `TÍTULO: "${ad.title}"\n` : ''
    }CUERPO DEL ANUNCIO:\n"""\n${ad.body ?? ''}\n"""\n\nAnaliza y clasifica este anuncio:`;

    const startFast = Date.now();
    let resFast = await this.callOpenRouter(this.fastModel, systemPrompt, userPrompt);
    let latency = Date.now() - startFast;

    let modelUsed = this.fastModel;
    let tier: 'fast' | 'strong' = 'fast';

    // Check if confidence requires fallback to strong model
    const minTargetConfidence =
      resFast.parsed.targets.length > 0
        ? Math.min(...resFast.parsed.targets.map((t) => t.confidence))
        : 1.0;

    const isLowConfidence =
      resFast.parsed.overall_confidence < this.confidenceThreshold ||
      minTargetConfidence < this.confidenceThreshold;

    const isHighSpend = (ad.spendUsdHistorical ?? 0) >= this.highSpendThresholdUsd;

    if (
      isLowConfidence &&
      (isHighSpend || this.forceStrongFallbackForLowConfidence) &&
      this.strongModel !== this.fastModel
    ) {
      try {
        const startStrong = Date.now();
        const resStrong = await this.callOpenRouter(
          this.strongModel,
          systemPrompt,
          userPrompt
        );
        latency += Date.now() - startStrong;
        resFast = resStrong;
        modelUsed = this.strongModel;
        tier = 'strong';
      } catch (err) {
        console.warn(`[AdClassifier] Fallback a modelo fuerte falló, conservando modelo rápido:`, err);
      }
    }

    const normalizedClassification = normalizeClassificationTargets(
      resFast.parsed,
      this.entitiesCatalog
    );

    return {
      ad,
      classification: normalizedClassification,
      modelUsed,
      executionTier: tier,
      inputTokens: resFast.inputTokens,
      outputTokens: resFast.outputTokens,
      costUsd: this.estimateCost(modelUsed, resFast.inputTokens, resFast.outputTokens),
      latencyMs: latency,
    };
  }

  private async callOpenRouter(
    model: string,
    systemPrompt: string,
    userPrompt: string
  ): Promise<{
    parsed: AdClassification;
    inputTokens: number;
    outputTokens: number;
  }> {
    let attempt = 0;

    while (true) {
      try {
        const response = await this.client.chat.completions.create({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt },
          ],
          response_format: {
            type: 'json_schema',
            json_schema: {
              name: 'ad_classification',
              strict: true,
              schema: OPENROUTER_JSON_SCHEMA,
            },
          },
          // OpenRouter provider routing parameter as mandated in AGENTS.md
          // @ts-expect-error OpenRouter custom parameter
          provider: {
            require_parameters: true,
          },
          temperature: 0.1,
        });

        const choice = response.choices[0];
        const rawContent = choice?.message?.content ?? '{}';
        const json = JSON.parse(rawContent);
        const parsed = adClassificationSchema.parse(json);

        return {
          parsed,
          inputTokens: response.usage?.prompt_tokens ?? 0,
          outputTokens: response.usage?.completion_tokens ?? 0,
        };
      } catch (err: unknown) {
        const isRateLimit =
          (typeof err === 'object' &&
            err !== null &&
            ('status' in err || 'statusCode' in err) &&
            (Number((err as { status?: number; statusCode?: number }).status) === 429 ||
              Number((err as { status?: number; statusCode?: number }).statusCode) === 429)) ||
          (err instanceof Error &&
            (err.message.includes('429') || err.message.toLowerCase().includes('rate limit')));

        if (isRateLimit && attempt < this.maxRetries) {
          attempt++;
          const backoff = this.initialBackoffMs * Math.pow(2, attempt - 1);
          const jitter = Math.floor(Math.random() * 50);
          console.warn(
            `[AdClassifier] OpenRouter rate limit 429 detectado. Esperando ${backoff + jitter}ms antes del reintento ${attempt}/${this.maxRetries}...`
          );
          await new Promise((resolve) => setTimeout(resolve, backoff + jitter));
          continue;
        }

        throw err;
      }
    }
  }

  private estimateCost(model: string, inTokens: number, outTokens: number): number {
    // Tarifas orientativas por millón de tokens en OpenRouter
    if (model.includes('gpt-4o-mini') || model.includes('mini')) {
      return (inTokens * 0.15 + outTokens * 0.6) / 1_000_000;
    }
    if (model.includes('gemini-2.5-flash') || model.includes('flash')) {
      return (inTokens * 0.15 + outTokens * 0.6) / 1_000_000;
    }
    if (model.includes('sonnet') || model.includes('claude')) {
      return (inTokens * 3.0 + outTokens * 15.0) / 1_000_000;
    }
    return (inTokens * 0.5 + outTokens * 1.5) / 1_000_000;
  }
}
