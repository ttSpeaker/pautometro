import { pgTable, text, timestamp, jsonb, index } from 'drizzle-orm/pg-core';

export const entities = pgTable(
  'entities',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    type: text('type').notNull(), // 'person' | 'party' | 'coalition' | 'state_org' | 'government' | 'media'
    affiliation: text('affiliation'),
    currentRole: text('current_role'),
    aliases: jsonb('aliases').$type<string[]>().default([]).notNull(),
    officialAccounts: jsonb('official_accounts')
      .$type<string[] | { meta?: string[]; google?: string[] }>()
      .default([])
      .notNull(),
    cuitCandidates: jsonb('cuit_candidates').$type<string[]>().default([]).notNull(),
    parentEntityId: text('parent_entity_id'),
    evidenceUrl: text('evidence_url'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('entities_type_idx').on(table.type),
    index('entities_name_idx').on(table.name),
  ]
);

export type Entity = typeof entities.$inferSelect;
export type NewEntity = typeof entities.$inferInsert;
