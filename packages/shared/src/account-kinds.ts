import { z } from 'zod';

/** Cómo se presenta una cuenta que todavía no está en el catálogo. No dice quién está detrás. */
export const ACCOUNT_KINDS = [
  'media',
  'person',
  'survey',
  'public_body',
  'support_page',
  'party',
  'organization',
  'unidentified',
] as const;
export type AccountKind = (typeof ACCOUNT_KINDS)[number];

/** `unreviewed`: nadie la miró todavía. `unidentified`: se revisó y sus avisos no aclaran de quién es. */
export const OUTSIDE_KINDS = [...ACCOUNT_KINDS, 'unreviewed'] as const;
export type OutsideKind = (typeof OUTSIDE_KINDS)[number];

/** data/tipos-de-cuenta.json */
export const AccountKindsFileSchema = z.object({
  reviewed_at: z.string(),
  scope: z.string(),
  accounts: z.record(
    z.object({
      name: z.string(),
      kind: z.enum(ACCOUNT_KINDS),
      /** Texto literal de un aviso de la cuenta. null: el tipo surge del nombre. */
      quote: z.string().nullable(),
    })
  ),
});
export type AccountKindsFile = z.infer<typeof AccountKindsFileSchema>;
