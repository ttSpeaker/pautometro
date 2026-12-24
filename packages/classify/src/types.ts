import { z } from 'zod';

export const adCategorySchema = z.enum([
  'campaign',
  'attack',
  'news_coverage',
  'institutional',
  'other',
]);

export const stanceSchema = z.enum(['for', 'against', 'neutral']);

export const targetItemSchema = z.object({
  entity_id: z.string().describe('ID de la entidad según el catálogo cerrado de data/entities.json'),
  evidence: z.string().optional().describe('Frase exacta del aviso que sostiene la postura'),
  voice: z.enum(['advertiser', 'third_party', 'none']).optional().describe('Quién expresa el juicio sobre la entidad'),
  stance: stanceSchema.describe('Postura del anuncio hacia la entidad: for (a favor), against (en contra) o neutral'),
  confidence: z.number().min(0).max(1).describe('Nivel de certeza de la postura (0.0 a 1.0)'),
});

export const unlistedTargetItemSchema = z.object({
  name: z.string().describe('Nombre del actor, candidato o figura política detectada que no está en el catálogo'),
  stance: stanceSchema.describe('Postura del anuncio hacia este actor no catalogado'),
  confidence: z.number().min(0).max(1).describe('Nivel de certeza de la postura (0.0 a 1.0)'),
  reasoning: z.string().optional().describe('Breve justificación de por qué fue identificado'),
});

export const adClassificationSchema = z.object({
  category: adCategorySchema.describe(
    'Categoría principal del anuncio: campaign (proselitismo a favor), attack (crítica u oposición explícita/indirecta/irónica), news_coverage (nota o artículo periodístico informativo), institutional (gestión pública/estatal de gobiernos o municipios), other (sin contenido político claro)'
  ),
  targets: z
    .array(targetItemSchema)
    .default([])
    .describe('Entidades del catálogo oficial hacia las cuales el anuncio adopta una postura'),
  unlisted_targets: z
    .array(unlistedTargetItemSchema)
    .default([])
    .describe('Figuras políticas mencionadas con postura clara que no están en el catálogo oficial'),
  topics: z
    .array(z.string())
    .default([])
    .transform((arr) => arr.slice(0, 3))
    .describe('Hasta 3 temas prioritarios (ej: economia, seguridad, salud, corrupcion, obra_publica, etc.)'),
  evidence_quote: z
    .string()
    .transform((val) => (val.length > 180 ? `${val.slice(0, 177)}...` : val))
    .describe('Cita textual exacta del anuncio (máx. 180 caracteres) que fundamenta la postura asignada'),
  overall_confidence: z
    .number()
    .min(0)
    .max(1)
    .default(1)
    .describe('Confianza global de la clasificación del anuncio (0.0 a 1.0)'),
});

export type AdCategory = z.infer<typeof adCategorySchema>;
export type Stance = z.infer<typeof stanceSchema>;
export type TargetItem = z.infer<typeof targetItemSchema>;
export type UnlistedTargetItem = z.infer<typeof unlistedTargetItemSchema>;
export type AdClassification = z.infer<typeof adClassificationSchema>;

export interface AdToClassify {
  id: string;
  advertiserName: string;
  title?: string | null | undefined;
  body?: string | null | undefined;
  spendUsdHistorical?: number | undefined;
  sourcePlatform?: 'meta' | 'google' | undefined;
}

export interface ClassifiedAdResult {
  ad: AdToClassify;
  classification: AdClassification;
  modelUsed: string;
  executionTier: 'fast' | 'strong' | 'skipped_short_text';
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
}
