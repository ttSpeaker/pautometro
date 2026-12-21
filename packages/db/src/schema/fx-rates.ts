import { pgTable, text, numeric, timestamp } from 'drizzle-orm/pg-core';

export const fxRates = pgTable('fx_rates', {
  rateDate: text('rate_date').primaryKey(), // YYYY-MM-DD
  currency: text('currency').default('ARS').notNull(),
  usdOficial: numeric('usd_oficial', { precision: 12, scale: 4 }).notNull(),
  usdMep: numeric('usd_mep', { precision: 12, scale: 4 }),
  source: text('source').default('dolarapi').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type FxRate = typeof fxRates.$inferSelect;
export type NewFxRate = typeof fxRates.$inferInsert;
