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

/** Qué se ve hoy de un aviso de Google en su biblioteca. */
export const SHOWN_AD_STATES = ['visible', 'no_text', 'removed', 'unavailable'] as const;
export type ShownAdState = (typeof SHOWN_AD_STATES)[number];

export const ShownAdSchema = z.object({
  url: z.string().url(),
  /** `no_text`: se ve, pero sin título ni texto. `removed`: Google lo retiró por incumplir sus políticas. */
  state: z.enum(SHOWN_AD_STATES),
  /** Título del video o texto literal de la pieza. */
  text: z.string().nullable(),
});

/** data/avisos-google.json: BigQuery no trae el contenido, así que se mira aviso por aviso en la biblioteca. */
export const GoogleShownFileSchema = z.object({
  reviewed_at: z.string(),
  scope: z.string(),
  model_version: z.string(),
  accounts: z.record(
    z.object({
      name: z.string(),
      kind: z.enum(ACCOUNT_KINDS),
      /** Qué muestran los avisos vistos. null: no alcanza para saberlo. No dice quién los paga. */
      summary: z.string().nullable(),
      ads: z
        .array(ShownAdSchema.refine((ad) => (ad.state === 'visible') === (ad.text !== null), 'Solo un aviso visible lleva texto'))
        .min(1),
    })
  ),
});
export type GoogleShownFile = z.infer<typeof GoogleShownFileSchema>;
