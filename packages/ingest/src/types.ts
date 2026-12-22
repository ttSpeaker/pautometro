export interface NormalizedAdvertiser {
  id: string;
  platform: 'google' | 'meta';
  platformId: string;
  name: string;
  byline?: string | undefined;
  publicIdsList?: string[] | undefined;
  regions?: string[] | undefined;
  elections?: string[] | undefined;
  totalCreatives: number;
  spendArs: number;
  spendUsd: number;
  spendUsdHistorical?: number | undefined;
  extraSpend?: Record<string, number> | undefined;
  firstSeen?: Date | undefined;
  lastSeen?: Date | undefined;
}

export interface NormalizedAd {
  id: string;
  platform: 'google' | 'meta';
  platformAdId: string;
  advertiserId: string;
  bodyText?: string | undefined;
  titleText?: string | undefined;
  creativeHash?: string | undefined;
  adUrl?: string | undefined;
  adType?: string | undefined;
  impressionsBucket?: string | undefined;
  spendRangeMinArs?: number | undefined;
  spendRangeMaxArs?: number | undefined;
  spendRangeMinUsd?: number | undefined;
  spendRangeMaxUsd?: number | undefined;
  spendRangeMinUsdHistorical?: number | undefined;
  spendRangeMaxUsdHistorical?: number | undefined;
  fxRateApplied?: number | undefined;
  fxRateDate?: string | undefined;
  firstServed?: Date | undefined;
  lastServed?: Date | undefined;
  numOfDays?: number | undefined;
  ageTargeting?: string[] | undefined;
  genderTargeting?: string[] | undefined;
  geoTargetingIncluded?: string[] | undefined;
  geoTargetingExcluded?: string[] | undefined;
  isFundedByGrants?: boolean | undefined;
  rawPayload?: Record<string, unknown> | undefined;
}

export interface NormalizedWeeklySpend {
  advertiserId: string;
  weekStartDate: string;
  spendArs: number;
  spendUsd: number;
  spendUsdHistorical: number;
  fxRateApplied: number;
}
