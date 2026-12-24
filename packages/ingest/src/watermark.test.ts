import { describe, it, expect, vi } from 'vitest';
import { getPlatformWatermark, getPlatformWatermarkDateString, formatWatermarkDate } from './watermark.js';
import type { Database } from '@gastos/db/client';

describe('Incremental Watermark', () => {
  it('formats dates as YYYY-MM-DD', () => {
    const d = new Date('2023-11-19T14:30:00.000Z');
    expect(formatWatermarkDate(d)).toBe('2023-11-19');
  });

  it('queries MAX(first_served) - INTERVAL 3 days for specified platform', async () => {
    const mockDb = {
      execute: vi.fn().mockResolvedValue([{ watermark: '2023-10-15T00:00:00.000Z' }]),
    } as unknown as Database;

    const watermark = await getPlatformWatermark('google', mockDb);
    expect(watermark).toBeInstanceOf(Date);
    expect(formatWatermarkDate(watermark!)).toBe('2023-10-15');
    expect(mockDb.execute).toHaveBeenCalled();
  });

  it('queries formatted watermark string YYYY-MM-DD for specified platform', async () => {
    const mockDb = {
      execute: vi.fn().mockResolvedValue([{ watermark: '2026-12-21' }]),
    } as unknown as Database;

    const watermarkStr = await getPlatformWatermarkDateString('meta', mockDb);
    expect(watermarkStr).toBe('2026-12-21');
    expect(mockDb.execute).toHaveBeenCalled();
  });

  it('returns null when no rows or watermark is null', async () => {
    const mockDb = {
      execute: vi.fn().mockResolvedValue([{ watermark: null }]),
    } as unknown as Database;

    const watermark = await getPlatformWatermark('meta', mockDb);
    expect(watermark).toBeNull();

    const watermarkStr = await getPlatformWatermarkDateString('meta', mockDb);
    expect(watermarkStr).toBeNull();
  });
});
