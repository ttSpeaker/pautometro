import { pgTable, text, integer, numeric, timestamp, jsonb, boolean, index, uniqueIndex } from 'drizzle-orm/pg-core';
import { entities } from './entities.js';

export const advertisers = pgTable(
  'advertisers',
  {
    id: text('id').primaryKey(),
    platform: text('platform').notNull(), // 'google' | 'meta'
    platformId: text('platform_id').notNull(),
    name: text('name').notNull(),
    byline: text('byline'),
    bylineNormalized: text('byline_normalized'),
    entityId: text('entity_id').references(() => entities.id, { onDelete: 'set null' }),
    isOfficial: boolean('is_official').default(false).notNull(),
    matchSource: text('match_source').$type<'verified' | 'rule' | null>(),
    inferredType: text('inferred_type').$type<'state_org' | 'party' | 'media' | 'agency' | null>(),
    publicIdsList: jsonb('public_ids_list').$type<string[]>(),
    regions: jsonb('regions').$type<string[]>(),
    elections: jsonb('elections').$type<string[]>(),
    totalCreatives: integer('total_creatives').default(0).notNull(),
    spendArs: numeric('spend_ars', { precision: 18, scale: 2 }).default('0').notNull(),
    spendUsd: numeric('spend_usd', { precision: 18, scale: 2 }).default('0').notNull(),
    extraSpend: jsonb('extra_spend').$type<Record<string, number>>(),
    firstSeen: timestamp('first_seen', { withTimezone: true }),
    lastSeen: timestamp('last_seen', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('advertisers_platform_platform_id_unique_idx').on(table.platform, table.platformId),
    index('advertisers_name_idx').on(table.name),
    index('advertisers_entity_id_idx').on(table.entityId),
    index('advertisers_match_source_idx').on(table.matchSource),
    index('advertisers_inferred_type_idx').on(table.inferredType),
  ]
);

export type Advertiser = typeof advertisers.$inferSelect;
export type NewAdvertiser = typeof advertisers.$inferInsert;
