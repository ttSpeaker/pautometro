import { pgTable, text, numeric, timestamp, index } from 'drizzle-orm/pg-core';
import { clusters } from './clusters.js';
import { advertisers } from './advertisers.js';

export const clusterMembers = pgTable(
  'cluster_members',
  {
    id: text('id').primaryKey(),
    clusterId: text('cluster_id')
      .references(() => clusters.id, { onDelete: 'cascade' })
      .notNull(),
    advertiserId: text('advertiser_id')
      .references(() => advertisers.id, { onDelete: 'cascade' })
      .notNull(),
    confidence: numeric('confidence', { precision: 5, scale: 4 }).default('1.0000').notNull(),
    reason: text('reason'), // Criterio de unión (ej: 'cuit_match', 'name_heuristic', 'manual')
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('cluster_members_cluster_id_idx').on(table.clusterId),
    index('cluster_members_advertiser_id_idx').on(table.advertiserId),
  ]
);

export type ClusterMember = typeof clusterMembers.$inferSelect;
export type NewClusterMember = typeof clusterMembers.$inferInsert;
