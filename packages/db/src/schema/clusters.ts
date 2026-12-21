import { pgTable, text, timestamp, index } from 'drizzle-orm/pg-core';

export const clusters = pgTable(
  'clusters',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    description: text('description'),
    entityId: text('entity_id'), // Relación con la entidad política principal (e.g. 'javier-milei')
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('clusters_entity_id_idx').on(table.entityId),
  ]
);

export type Cluster = typeof clusters.$inferSelect;
export type NewCluster = typeof clusters.$inferInsert;
