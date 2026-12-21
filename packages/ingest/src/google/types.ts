export interface GoogleAdvertiserStatsRow {
  Advertiser_ID: string;
  Advertiser_Name: string;
  Public_IDs_List?: string;
  Regions?: string;
  Elections?: string;
  Total_Creatives?: string;
  Spend_USD?: string;
  Spend_EUR?: string;
  Spend_INR?: string;
  Spend_BGN?: string;
  Spend_CZK?: string;
  Spend_DKK?: string;
  Spend_HUF?: string;
  Spend_PLN?: string;
  Spend_RON?: string;
  Spend_SEK?: string;
  Spend_GBP?: string;
  Spend_NZD?: string;
  Spend_ILS?: string;
  Spend_AUD?: string;
  Spend_TWD?: string;
  Spend_BRL?: string;
  Spend_ARS?: string;
  Spend_ZAR?: string;
  Spend_CLP?: string;
  Spend_MXN?: string;
}

export interface GoogleCreativeStatsRow {
  Ad_ID: string;
  Ad_URL?: string;
  Ad_Type?: string;
  Regions?: string;
  Advertiser_ID: string;
  Advertiser_Name?: string;
  Date_Range_Start?: string;
  Date_Range_End?: string;
  Num_of_Days?: string;
  Impressions?: string;
  First_Served_Timestamp?: string;
  Last_Served_Timestamp?: string;
  Age_Targeting?: string;
  Gender_Targeting?: string;
  Geo_Targeting_Included?: string;
  Geo_Targeting_Excluded?: string;
  Is_Funded_By_Google_Ad_Grants?: string;
  Spend_Range_Min_USD?: string;
  Spend_Range_Max_USD?: string;
  Spend_Range_Min_ARS?: string;
  Spend_Range_Max_ARS?: string;
}

export interface GoogleWeeklySpendRow {
  Advertiser_ID: string;
  Advertiser_Name?: string;
  Election_Cycle?: string;
  Week_Start_Date: string;
  Spend_USD?: string;
  Spend_ARS?: string;
}
