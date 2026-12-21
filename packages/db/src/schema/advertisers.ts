import { pgTable, text, integer, numeric, timestamp, jsonb, index } from 'drizzle-orm/pg-core';

export const advertisers = pgTable(
  'advertisers',
  {
    id: text('id').primaryKey(),
    platform: text('platform').notNull(), // 'google' | 'meta'
    platformId: text('platform_id').notNull(),
    name: text('name').notNull(),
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
    index('advertisers_platform_platform_id_idx').on(table.platform, table.platformId),
    index('advertisers_name_idx').on(table.name),
  ]
);

export type Advertiser = typeof advertisers.$inferSelect;
export type NewAdvertiser = typeof advertisers.$inferInsert;
