import { describe, it, expect, vi } from 'vitest';
import { upsertRawAdsInChunks, upsertAdvertisersInChunks } from './upsert.js';
import type { Database } from '@gastos/db/client';
import type { NormalizedAd, NormalizedAdvertiser } from './types.js';

describe('Chunked Database Upsert (500 rows per SQL statement)', () => {
  it('splits raw_ads into chunks of 500 and executes bulk inserts', async () => {
    const insertedChunks: unknown[][] = [];
    const conflictModes: string[] = [];

    const mockDb = {
      insert: vi.fn().mockImplementation(() => ({
        values: vi.fn().mockImplementation((chunkValues: unknown[]) => {
          insertedChunks.push(chunkValues);
          return {
            onConflictDoNothing: vi.fn().mockImplementation(() => {
              conflictModes.push('nothing');
              return Promise.resolve();
            }),
            onConflictDoUpdate: vi.fn().mockImplementation(() => {
              conflictModes.push('update');
              return Promise.resolve();
            }),
          };
        }),
      })),
    } as unknown as Database;

    // Generar 1250 anuncios de prueba
    const testAds: NormalizedAd[] = Array.from({ length: 1250 }, (_, idx) => ({
      id: `google:ad_${idx}`,
      platform: 'google',
      platformAdId: `ad_${idx}`,
      advertiserId: 'google:adv_1',
      spendRangeMinArs: 100,
      spendRangeMaxArs: 200,
      firstServed: new Date('2023-10-01T00:00:00Z'),
    }));

    const total = await upsertRawAdsInChunks(mockDb, testAds, { chunkSize: 500, skipExisting: false });

    expect(total).toBe(1250);
    expect(mockDb.insert).toHaveBeenCalledTimes(3);
    expect(insertedChunks.length).toBe(3);
    expect(insertedChunks[0]?.length).toBe(500);
    expect(insertedChunks[1]?.length).toBe(500);
    expect(insertedChunks[2]?.length).toBe(250);
    expect(conflictModes).toEqual(['update', 'update', 'update']);
  });

  it('uses onConflictDoNothing when skipExisting is true (BACKFILL_SKIP_EXISTING)', async () => {
    const conflictModes: string[] = [];

    const mockDb = {
      insert: vi.fn().mockImplementation(() => ({
        values: vi.fn().mockImplementation(() => ({
          onConflictDoNothing: vi.fn().mockImplementation(() => {
            conflictModes.push('nothing');
            return Promise.resolve();
          }),
          onConflictDoUpdate: vi.fn().mockImplementation(() => {
            conflictModes.push('update');
            return Promise.resolve();
          }),
        })),
      })),
    } as unknown as Database;

    const testAds: NormalizedAd[] = [
      {
        id: 'meta:123',
        platform: 'meta',
        platformAdId: '123',
        advertiserId: 'meta:page_1',
      },
    ];

    await upsertRawAdsInChunks(mockDb, testAds, { skipExisting: true });

    expect(conflictModes).toEqual(['nothing']);
  });

  it('splits advertisers into chunks of 500 rows', async () => {
    const insertedChunks: unknown[][] = [];

    const mockDb = {
      insert: vi.fn().mockImplementation(() => ({
        values: vi.fn().mockImplementation((chunkValues: unknown[]) => {
          insertedChunks.push(chunkValues);
          return {
            onConflictDoNothing: vi.fn().mockResolvedValue(undefined),
            onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
          };
        }),
      })),
    } as unknown as Database;

    const testAdvs: NormalizedAdvertiser[] = Array.from({ length: 600 }, (_, idx) => ({
      id: `meta:page_${idx}`,
      platform: 'meta',
      platformId: `page_${idx}`,
      name: `Page ${idx}`,
      totalCreatives: 1,
      spendArs: 1000,
      spendUsd: 1,
    }));

    const count = await upsertAdvertisersInChunks(mockDb, testAdvs, { chunkSize: 500 });

    expect(count).toBe(600);
    expect(insertedChunks.length).toBe(2);
    expect(insertedChunks[0]?.length).toBe(500);
    expect(insertedChunks[1]?.length).toBe(100);
  });
});
