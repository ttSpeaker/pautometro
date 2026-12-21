import { pgTable, text, integer, numeric, timestamp, date, jsonb, index } from 'drizzle-orm/pg-core';
import { advertisers } from './advertisers.js';

export const dailySnapshots = pgTable(
  'daily_snapshots',
  {
    id: text('id').primaryKey(),
    snapshotDate: date('snapshot_date').notNull(),
    platform: text('platform').notNull(), // 'google' | 'meta' | 'all'
    advertiserId: text('advertiser_id').references(() => advertisers.id, { onDelete: 'cascade' }),
    entityId: text('entity_id'),
    totalSpendArs: numeric('total_spend_ars', { precision: 18, scale: 2 }).default('0').notNull(),
    totalSpendUsd: numeric('total_spend_usd', { precision: 18, scale: 2 }).default('0').notNull(),
    activeAdsCount: integer('active_ads_count').default(0).notNull(),
    metrics: jsonb('metrics').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('daily_snapshots_date_idx').on(table.snapshotDate),
    index('daily_snapshots_advertiser_date_idx').on(table.advertiserId, table.snapshotDate),
    index('daily_snapshots_entity_date_idx').on(table.entityId, table.snapshotDate),
  ]
);

export type DailySnapshot = typeof dailySnapshots.$inferSelect;
export type NewDailySnapshot = typeof dailySnapshots.$inferInsert;
