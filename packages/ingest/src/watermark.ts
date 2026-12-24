import { sql } from 'drizzle-orm';
import { getDb, type Database } from '@gastos/db/client';

export async function getPlatformWatermark(
  platform: 'google' | 'meta',
  db: Database = getDb()
): Promise<Date | null> {
  try {
    const result = await db.execute(sql`
      SELECT (MAX(first_served) - INTERVAL '3 days') as watermark
      FROM raw_ads
      WHERE platform = ${platform} AND first_served IS NOT NULL
    `);

    const rows = result as unknown as Array<{ watermark: string | Date | null }>;
    const row = rows[0];
    if (row?.watermark) {
      return new Date(row.watermark);
    }
  } catch (err) {
    console.warn(`[Watermark] No se pudo obtener watermark para ${platform}:`, err);
  }
  return null;
}

export async function getPlatformWatermarkDateString(
  platform: 'google' | 'meta',
  db: Database = getDb()
): Promise<string | null> {
  try {
    const result = await db.execute(sql`
      SELECT TO_CHAR((MAX(first_served) - INTERVAL '3 days')::date, 'YYYY-MM-DD') AS watermark
      FROM raw_ads
      WHERE platform = ${platform} AND first_served IS NOT NULL
    `);

    const rows = result as unknown as Array<{ watermark: string | null }>;
    const row = rows[0];
    if (row?.watermark) {
      return String(row.watermark);
    }
  } catch (err) {
    console.warn(`[Watermark] No se pudo obtener watermark date string para ${platform}:`, err);
  }
  return null;
}

export function formatWatermarkDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}
