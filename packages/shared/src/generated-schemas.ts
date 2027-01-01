import { z } from 'zod';
import { ACCOUNT_KINDS, OUTSIDE_KINDS, ShownAdSchema } from './account-kinds.js';

export const SpendRangeValuesSchema = z.object({
  ars_min: z.number().default(0),
  ars_max: z.number().default(0),
  ars_midpoint: z.number().default(0),
  usd_min: z.number().default(0),
  usd_max: z.number().default(0),
  usd_midpoint: z.number().default(0),
});

export type SpendRangeValues = z.infer<typeof SpendRangeValuesSchema>;

export const TopAdvertiserSchema = z.object({
  id: z.string(),
  name: z.string(),
  spend_ars_min: z.number().default(0),
  spend_ars_max: z.number().default(0),
  spend_ars_midpoint: z.number(),
  spend_usd_min: z.number().default(0),
  spend_usd_max: z.number().default(0),
  spend_usd_midpoint: z.number(),
  ad_count: z.number(),
  entity_id: z.string().nullable().optional(),
  parent_entity_id: z.string().nullable().optional(),
  match_source: z.string().nullable().optional(),
  platform: z.string().default('all'),
  official_url: z.string().nullable().optional(),
  kind: z.enum(OUTSIDE_KINDS).optional(),
});

export type TopAdvertiser = z.infer<typeof TopAdvertiserSchema>;

const StanceSpendSchema = SpendRangeValuesSchema.extend({ ad_count: z.number().default(0) });

/** Pauta de terceros sobre un actor. Quien gobierna y su gobierno comparten fila (`members`). */
export const ThirdPartyActorSchema = z.object({
  id: z.string(),
  name: z.string(),
  members: z.array(z.object({ entity_id: z.string(), name: z.string() })),
  against: StanceSpendSchema,
  for: StanceSpendSchema,
  neutral: StanceSpendSchema,
  /** Reparto de `neutral` según si la noticia deja bien o mal parado al actor. `unread`: sin analizar o sin acuerdo entre modelos. */
  neutral_focus: z.object({
    favourable: StanceSpendSchema,
    unfavourable: StanceSpendSchema,
    other: StanceSpendSchema,
    unread: StanceSpendSchema,
  }),
});

export type ThirdPartyActor = z.infer<typeof ThirdPartyActorSchema>;

export const FUNDER_KINDS = ['identified', 'own_name', 'other_name', 'undeclared'] as const;
export type FunderKind = (typeof FUNDER_KINDS)[number];

/** Gasto de Meta según el financiador que declara cada aviso. */
export const FunderSpendSchema = SpendRangeValuesSchema.extend({
  kind: z.enum(FUNDER_KINDS),
  ad_count: z.number(),
  account_count: z.number(),
});

export type FunderSpend = z.infer<typeof FunderSpendSchema>;

export const TimeWindowStatsSchema = z.object({
  spend_ars_min: z.number(),
  spend_ars_max: z.number(),
  spend_ars_midpoint: z.number(),
  spend_usd_min: z.number(),
  spend_usd_max: z.number(),
  spend_usd_midpoint: z.number(),
  unverified_spend_ars_midpoint: z.number(),
  unverified_spend_usd_midpoint: z.number(),
  /** El mismo gasto sin verificar, según cómo se presenta cada cuenta. */
  unverified_kinds: z
    .array(z.object({ kind: z.enum(OUTSIDE_KINDS), ars_midpoint: z.number(), usd_midpoint: z.number() }))
    .default([]),
  total_ads: z.number(), // Universo total de anuncios en plataformas
  total_creatives: z.number(), // Creatividades auditadas en base de datos
});

export type TimeWindowStats = z.infer<typeof TimeWindowStatsSchema>;

export const WindowDataSetSchema = z.object({
  stats: TimeWindowStatsSchema,
  top_advertisers: z.object({
    political: z.array(TopAdvertiserSchema),
    media: z.array(TopAdvertiserSchema),
    state_org: z.array(TopAdvertiserSchema),
    unverified: z.array(TopAdvertiserSchema),
  }),
  third_party_actors: z.array(ThirdPartyActorSchema),
  funders: z.array(FunderSpendSchema),
});

export type WindowDataSet = z.infer<typeof WindowDataSetSchema>;

export const OverviewSchema = z.object({
  last_updated: z.string(),
  windows: z.object({
    '7d': TimeWindowStatsSchema,
    '30d': TimeWindowStatsSchema,
    '90d': TimeWindowStatsSchema,
    'all': TimeWindowStatsSchema,
  }),
  by_window: z.object({
    '7d': WindowDataSetSchema.optional(),
    '30d': WindowDataSetSchema.optional(),
    '90d': WindowDataSetSchema.optional(),
    'all': WindowDataSetSchema.optional(),
  }).optional(),
  top_advertisers: z.object({
    political: z.array(TopAdvertiserSchema),
    media: z.array(TopAdvertiserSchema),
    state_org: z.array(TopAdvertiserSchema),
    unverified: z.array(TopAdvertiserSchema),
  }),
  third_party_actors: z.array(ThirdPartyActorSchema),
  funders: z.array(FunderSpendSchema),
});

export type OverviewData = z.infer<typeof OverviewSchema>;

export const AdSnapshotSchema = z.object({
  id: z.string(),
  platform: z.enum(['google', 'meta']),
  snapshot_url: z.string(),
  evidence_quote: z.string().nullable(),
  spend_ars_min: z.number().default(0),
  spend_ars_max: z.number().default(0),
  spend_ars_midpoint: z.number(),
  spend_usd_min: z.number().default(0),
  spend_usd_max: z.number().default(0),
  spend_usd_midpoint: z.number(),
  stance: z.enum(['for', 'against', 'neutral']).nullable(),
  format: z.string().nullable(),
  category: z.string().nullable().optional(),
  model_version: z.string().nullable().optional(),
});

export type AdSnapshot = z.infer<typeof AdSnapshotSchema>;

export const EntityDetailSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: z.string(),
  parent_entity_id: z.string().nullable().optional(),
  parent_entity_name: z.string().nullable().optional(),
  official_accounts: z.any(),
  evidence_url: z.string().nullable().optional(),
  campaign_accounts: z
    .array(
      z.object({
        platform: z.enum(['google', 'meta']),
        name: z.string(),
        official_url: z.string(),
        evidence_url: z.string(),
        evidence_note: z.string(),
        ad_count: z.number(),
        spend: SpendRangeValuesSchema,
      })
    )
    .default([]),
  total_spend_ars_midpoint: z.number(),
  total_spend_usd_midpoint: z.number(),
  kpis: z.object({
    own_official_spend: SpendRangeValuesSchema,
    third_party_for: SpendRangeValuesSchema,
    third_party_against: SpendRangeValuesSchema,
    third_party_neutral: SpendRangeValuesSchema,
  }).optional(),
  by_window: z.object({
    '7d': z.object({
      kpis: z.object({
        own_official_spend: SpendRangeValuesSchema,
        third_party_for: SpendRangeValuesSchema,
        third_party_against: SpendRangeValuesSchema,
        third_party_neutral: SpendRangeValuesSchema,
      }),
      top_ads: z.array(AdSnapshotSchema),
    }).optional(),
    '30d': z.object({
      kpis: z.object({
        own_official_spend: SpendRangeValuesSchema,
        third_party_for: SpendRangeValuesSchema,
        third_party_against: SpendRangeValuesSchema,
        third_party_neutral: SpendRangeValuesSchema,
      }),
      top_ads: z.array(AdSnapshotSchema),
    }).optional(),
    '90d': z.object({
      kpis: z.object({
        own_official_spend: SpendRangeValuesSchema,
        third_party_for: SpendRangeValuesSchema,
        third_party_against: SpendRangeValuesSchema,
        third_party_neutral: SpendRangeValuesSchema,
      }),
      top_ads: z.array(AdSnapshotSchema),
    }).optional(),
    'all': z.object({
      kpis: z.object({
        own_official_spend: SpendRangeValuesSchema,
        third_party_for: SpendRangeValuesSchema,
        third_party_against: SpendRangeValuesSchema,
        third_party_neutral: SpendRangeValuesSchema,
      }),
      top_ads: z.array(AdSnapshotSchema),
    }).optional(),
  }).optional(),
  weekly_series: z.array(
    z.object({
      week_start: z.string(),
      own_spend_ars: z.number(),
      third_party_for_ars: z.number(),
      third_party_against_ars: z.number(),
      third_party_neutral_ars: z.number().default(0),
      own_spend_usd: z.number().default(0),
      third_party_for_usd: z.number().default(0),
      third_party_against_usd: z.number().default(0),
      third_party_neutral_usd: z.number().default(0),
    })
  ),
  distribution: z.object({
    platforms: z.object({
      meta: z.number(),
      google: z.number(),
    }),
    demographics: z.record(z.number()),
    regions: z.record(z.number()),
  }),
  top_ads: z.array(AdSnapshotSchema),
});

export type EntityDetailData = z.infer<typeof EntityDetailSchema>;

export const ProvinceDataSchema = z.object({
  province_id: z.string(),
  name: z.string().default(''),
  spend_ars_min: z.number().default(0),
  spend_ars_max: z.number().default(0),
  spend_ars_midpoint: z.number(),
  spend_usd_min: z.number().default(0),
  spend_usd_max: z.number().default(0),
  spend_usd_midpoint: z.number(),
  top_advertisers: z.array(TopAdvertiserSchema).default([]),
});

export type ProvinceData = z.infer<typeof ProvinceDataSchema>;

export const ProvincesSchema = z.object({
  last_updated: z.string(),
  provinces: z.array(ProvinceDataSchema),
  by_window: z.object({
    '7d': z.object({ provinces: z.array(ProvinceDataSchema) }).optional(),
    '30d': z.object({ provinces: z.array(ProvinceDataSchema) }).optional(),
    '90d': z.object({ provinces: z.array(ProvinceDataSchema) }).optional(),
    'all': z.object({ provinces: z.array(ProvinceDataSchema) }).optional(),
  }).optional(),
});

export type ProvincesData = z.infer<typeof ProvincesSchema>;

export const ClusterMemberSchema = z.object({
  advertiser_id: z.string(),
  name: z.string(),
  similarity_score: z.number(),
  reason: z.string().nullable(),
  spend_ars_midpoint: z.number().default(0),
  spend_usd_midpoint: z.number().default(0),
  is_official: z.boolean().default(false),
});

export const ClusterSchema = z.object({
  id: z.string(),
  label: z.string(),
  primary_stance: z.string().nullable(),
  metrics: z.record(z.any()).nullable(),
  members: z.array(ClusterMemberSchema),
});

const StanceGroupAccountSchema = z.object({
  id: z.string(),
  name: z.string(),
  /** Solo los avisos con esta postura sobre el espacio. */
  spend: StanceSpendSchema,
  /** Aviso de mayor gasto con cita. */
  example: z.object({ url: z.string(), quote: z.string(), model_version: z.string().nullable() }).nullable(),
});

export type StanceGroupAccount = z.infer<typeof StanceGroupAccountSchema>;

const StanceSideSchema = StanceSpendSchema.extend({ accounts: z.array(StanceGroupAccountSchema) });

/** Cuentas fuera del catálogo a favor y en contra de un espacio, con todos sus actores juntos. */
export const StanceGroupSchema = z.object({
  id: z.string(),
  name: z.string(),
  members: z.array(z.object({ entity_id: z.string(), name: z.string(), ad_count: z.number() })),
  for: StanceSideSchema,
  against: StanceSideSchema,
  neutral: StanceSpendSchema.extend({ account_count: z.number() }),
});

export type StanceGroup = z.infer<typeof StanceGroupSchema>;

export const ClustersSchema = z.object({
  last_updated: z.string(),
  layer_a: z.array(ClusterSchema),
  layer_c: z.array(ClusterSchema),
  stance_groups: z.array(StanceGroupSchema).default([]),
  unverified_top_20: z.array(TopAdvertiserSchema).default([]),
  by_window: z.object({
    '7d': z.object({ unverified_top_20: z.array(TopAdvertiserSchema) }).optional(),
    '30d': z.object({ unverified_top_20: z.array(TopAdvertiserSchema) }).optional(),
    '90d': z.object({ unverified_top_20: z.array(TopAdvertiserSchema) }).optional(),
    'all': z.object({ unverified_top_20: z.array(TopAdvertiserSchema) }).optional(),
  }).optional(),
});

export type ClustersData = z.infer<typeof ClustersSchema>;

export const MetaStatsSchema = z.object({
  last_updated: z.string(),
  total_creatives: z.number(),
  models_used: z.array(z.string()),
});

export type MetaStatsData = z.infer<typeof MetaStatsSchema>;

/** Posición de un aviso frente al actor del que habla; las neutrales se abren según cómo lo deja la noticia. */
export const ACCOUNT_STANCES = ['for', 'against', 'favourable', 'unfavourable', 'other', 'unread'] as const;
export type AccountStance = (typeof ACCOUNT_STANCES)[number];

export const AccountAdSchema = z.object({
  id: z.string(),
  url: z.string(),
  text: z.string().nullable(),
  /** Primer aviso con este texto. */
  date: z.string().nullable(),
  ad_count: z.number(),
  spend: SpendRangeValuesSchema,
  /** Lectura automática del aviso. null: sin analizar, o no nombra a un actor del catálogo. */
  reading: z
    .object({
      entity_id: z.string(),
      entity_name: z.string(),
      stance: z.enum(ACCOUNT_STANCES),
      quote: z.string().nullable(),
      model_version: z.string().nullable(),
    })
    .nullable(),
});

/** Ficha pública de una cuenta anunciante. */
export const AccountDetailSchema = z.object({
  id: z.string(),
  platform: z.enum(['google', 'meta']),
  platform_id: z.string(),
  name: z.string(),
  official_url: z.string(),
  entity: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** Tipo asignado en la revisión de cuentas fuera del catálogo. */
  kind: z.object({ kind: z.enum(ACCOUNT_KINDS), quote: z.string().nullable() }).nullable(),
  /** Avisos de Google mirados en su biblioteca, porque la fuente oficial no publica el contenido. */
  shown: z
    .object({
      summary: z.string().nullable(),
      reviewed_at: z.string(),
      model_version: z.string(),
      ads: z.array(ShownAdSchema),
    })
    .nullable(),
  spend: SpendRangeValuesSchema,
  ad_count: z.number(),
  first_ad: z.string().nullable(),
  last_ad: z.string().nullable(),
  /** Financiadores que declaran sus avisos. name null: el aviso no lo informa. Solo Meta. */
  funders: z.array(SpendRangeValuesSchema.extend({ name: z.string().nullable(), ad_count: z.number() })),
  months: z.array(SpendRangeValuesSchema.extend({ month: z.string(), ad_count: z.number() })),
  /** Avisos analizados, nombren o no a un actor del catálogo. */
  analysed: SpendRangeValuesSchema.extend({ ad_count: z.number() }),
  actors: z.array(
    SpendRangeValuesSchema.extend({
      entity_id: z.string(),
      name: z.string(),
      ad_count: z.number(),
      stances: z.array(SpendRangeValuesSchema.extend({ stance: z.enum(ACCOUNT_STANCES), ad_count: z.number() })),
    })
  ),
  top_ads: z.array(AccountAdSchema),
});

export type AccountAd = z.infer<typeof AccountAdSchema>;
export type AccountDetail = z.infer<typeof AccountDetailSchema>;

/** Quién gasta, según el catálogo de actores. */
export const WEEKLY_GROUPS = ['politics', 'state', 'media_and_foundations', 'unlinked'] as const;
export type WeeklyGroup = (typeof WEEKLY_GROUPS)[number];

export const WeeklyIssueSchema = z.object({
  name: z.string(),
  spend: SpendRangeValuesSchema,
  account_count: z.number(),
  accounts: z.array(z.object({ id: z.string(), name: z.string(), spend: SpendRangeValuesSchema })),
  /** Punto medio por semana, desde la primera publicada hasta la que se muestra. */
  history: z.array(z.object({ ars_midpoint: z.number(), usd_midpoint: z.number() })),
  examples: z.array(z.object({ account: z.string(), evidence_quote: z.string(), url: z.string() })),
});

export type WeeklyIssue = z.infer<typeof WeeklyIssueSchema>;

export const WeeklySchema = z.object({
  last_updated: z.string(),
  /** Fechas oficiales que se marcan sobre el gráfico. */
  milestones: z.array(z.object({ date: z.string(), label: z.string() })).default([]),
  models: z.array(z.string()),
  weeks: z.array(
    z.object({
      start: z.string(),
      end: z.string(),
      spend: SpendRangeValuesSchema,
      ad_count: z.number(),
      groups: z.array(z.object({ group: z.enum(WEEKLY_GROUPS), spend: SpendRangeValuesSchema, ad_count: z.number() })),
      /** Detalle del grupo `unlinked`, según cómo se presenta cada cuenta. */
      unlinked_kinds: z.array(z.object({ kind: z.enum(OUTSIDE_KINDS), spend: SpendRangeValuesSchema })),
      /** Parte del gasto de la semana cuyos avisos se leyeron. */
      read_share: z.number(),
      /** Parte de lo leído que trata un asunto concreto. */
      issue_share: z.number(),
      issue_count: z.number(),
      growing: z.array(WeeklyIssueSchema),
      top: z.array(WeeklyIssueSchema),
      /** Asuntos cuyo gasto viene en su mayoría de organismos públicos. */
      top_public: z.array(WeeklyIssueSchema),
    })
  ),
});

export type WeeklyData = z.infer<typeof WeeklySchema>;
export type WeeklyWeek = WeeklyData['weeks'][number];
