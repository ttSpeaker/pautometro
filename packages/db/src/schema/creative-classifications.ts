import { pgTable, text, numeric, timestamp, jsonb, index } from 'drizzle-orm/pg-core';
import { rawAds } from './raw-ads.js';

export const creativeClassifications = pgTable(
  'creative_classifications',
  {
    id: text('id').primaryKey(),
    rawAdId: text('raw_ad_id')
      .references(() => rawAds.id, { onDelete: 'cascade' })
      .notNull(),
    entityId: text('entity_id'), // Slug/ID de la entidad política asociada
    topic: text('topic'), // Tema principal (e.g. 'economia', 'seguridad', 'educacion')
    tone: text('tone'), // 'positive' | 'negative' | 'attack' | 'informative'
    stance: text('stance'), // Postura respecto al tema o candidato
    classificationSource: text('classification_source').notNull(), // 'manual' | 'llm' | 'rule'
    confidence: numeric('confidence', { precision: 5, scale: 4 }),
    unlistedTargetsJson: jsonb('unlisted_targets_json')
      .$type<Array<{ name: string; stance: 'for' | 'against' | 'neutral' }>>()
      .default([])
      .notNull(),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('creative_classifications_raw_ad_id_idx').on(table.rawAdId),
    index('creative_classifications_entity_id_idx').on(table.entityId),
    index('creative_classifications_topic_idx').on(table.topic),
  ]
);

export type CreativeClassification = typeof creativeClassifications.$inferSelect;
export type NewCreativeClassification = typeof creativeClassifications.$inferInsert;
