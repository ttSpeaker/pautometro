import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

export const entityTypeSchema = z.enum([
  'person',
  'party',
  'coalition',
  'state_org',
  'government',
  'media',
  'agency',
  'organization',
]);

/** Cuenta que pautó para una campaña según una fuente pública, sin ser cuenta oficial del espacio. */
export const campaignAccountSchema = z.object({
  platform: z.enum(['google', 'meta']),
  id: z.string().min(1),
  name: z.string().min(1),
  evidence_url: z.string().url(),
  evidence_note: z.string().min(1),
});

export const officialAccountsSchema = z.union([
  z.array(z.string()),
  z.object({
    meta: z.array(z.string()).default([]),
    google: z.array(z.string()).default([]),
  }),
]);

export const entitySchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: entityTypeSchema,
  affiliation: z.string().optional(),
  current_role: z.string().optional(),
  aliases: z.array(z.string()).default([]),
  official_accounts: officialAccountsSchema.default([]),
  cuit_candidates: z.array(z.string()).default([]),
  parent_entity_id: z.string().nullable().optional(),
  /** Gobierno que encabeza la persona; los rankings los muestran en una sola fila. */
  governs_entity_id: z.string().optional(),
  campaign_accounts: z.array(campaignAccountSchema).optional(),
  evidence_url: z.string().optional(),
  metadata: z.record(z.unknown()).default({}),
});

export const entitiesArraySchema = z.union([
  z.array(entitySchema),
  z
    .object({
      schema_version: z.string().optional(),
      country: z.string().optional(),
      entities: z.array(entitySchema),
    })
    .transform((val) => val.entities),
]);

export type EntityType = z.infer<typeof entityTypeSchema>;
export type EntityData = z.infer<typeof entitySchema>;

export function loadEntitiesJson(customPath?: string): EntityData[] {
  if (customPath && fs.existsSync(customPath)) {
    const content = fs.readFileSync(customPath, 'utf8');
    return entitiesArraySchema.parse(JSON.parse(content));
  }

  const candidates = [
    path.resolve(process.cwd(), 'data/entities.json'),
    path.resolve(process.cwd(), '../../data/entities.json'),
    path.resolve(process.cwd(), '../data/entities.json'),
  ];

  for (const cand of candidates) {
    if (fs.existsSync(cand)) {
      const content = fs.readFileSync(cand, 'utf8');
      return entitiesArraySchema.parse(JSON.parse(content));
    }
  }

  return [];
}

