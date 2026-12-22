import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  evaluateTokenData,
  writeGithubOutput,
  type MetaTokenDebugResponse,
} from './check-meta-token.js';

describe('check-meta-token', () => {
  const BASE_TIME_MS = 1700000000000; // Fixed reference time (sec: 1700000000)
  const SECONDS_PER_DAY = 24 * 3600;

  it('evaluates a healthy token (> 10 days remaining) correctly', () => {
    const expiresAt = 1700000000 + 45 * SECONDS_PER_DAY; // 45 days remaining
    const mockResponse: MetaTokenDebugResponse = {
      data: {
        app_id: '123456789',
        application: 'Pautometro App',
        expires_at: expiresAt,
        is_valid: true,
        scopes: ['ads_read', 'pages_read_engagement'],
        type: 'USER',
      },
    };

    const result = evaluateTokenData(mockResponse, BASE_TIME_MS);
    expect(result.isValid).toBe(true);
    expect(result.daysRemaining).toBe(45);
    expect(result.needsRenewal).toBe(false);
    expect(result.applicationName).toBe('Pautometro App');
    expect(result.scopes).toContain('ads_read');
  });

  it('evaluates a token near expiration (<= 10 days remaining) as needing renewal', () => {
    const expiresAt = 1700000000 + 8 * SECONDS_PER_DAY; // 8 days remaining
    const mockResponse: MetaTokenDebugResponse = {
      data: {
        app_id: '123456789',
        application: 'Pautometro App',
        expires_at: expiresAt,
        is_valid: true,
        scopes: ['ads_read'],
        type: 'USER',
      },
    };

    const result = evaluateTokenData(mockResponse, BASE_TIME_MS);
    expect(result.isValid).toBe(true);
    expect(result.daysRemaining).toBe(8);
    expect(result.needsRenewal).toBe(true);
  });

  it('evaluates an expired token (diffSec <= 0) as invalid and needing renewal', () => {
    const expiresAt = 1700000000 - 3600; // Expired 1 hour ago
    const mockResponse: MetaTokenDebugResponse = {
      data: {
        app_id: '123456789',
        expires_at: expiresAt,
        is_valid: true,
        scopes: ['ads_read'],
      },
    };

    const result = evaluateTokenData(mockResponse, BASE_TIME_MS);
    expect(result.isValid).toBe(false);
    expect(result.daysRemaining).toBe(0);
    expect(result.needsRenewal).toBe(true);
  });

  it('evaluates an invalid token (is_valid: false or OAuth error)', () => {
    const mockResponse: MetaTokenDebugResponse = {
      data: {
        is_valid: false,
        error: {
          code: 190,
          message: 'Error validating access token: Session has expired.',
        },
      },
    };

    const result = evaluateTokenData(mockResponse, BASE_TIME_MS);
    expect(result.isValid).toBe(false);
    expect(result.daysRemaining).toBe(0);
    expect(result.needsRenewal).toBe(true);
    expect(result.errorMessage).toContain('Session has expired');
  });

  it('evaluates a permanent token (expires_at: 0) as healthy without renewal', () => {
    const mockResponse: MetaTokenDebugResponse = {
      data: {
        app_id: '123456789',
        expires_at: 0,
        is_valid: true,
        scopes: ['ads_read'],
      },
    };

    const result = evaluateTokenData(mockResponse, BASE_TIME_MS);
    expect(result.isValid).toBe(true);
    expect(result.needsRenewal).toBe(false);
    expect(result.daysRemaining).toBeGreaterThan(365);
  });

  it('writes outputs properly to a GITHUB_OUTPUT file', () => {
    const tempFile = path.join(os.tmpdir(), `test-gh-output-${Date.now()}.txt`);
    try {
      writeGithubOutput(
        {
          isValid: true,
          daysRemaining: 15,
          needsRenewal: false,
          expiresAtIso: '2027-01-01T00:00:00.000Z',
          applicationName: 'Test',
          scopes: [],
        },
        tempFile
      );

      const content = fs.readFileSync(tempFile, 'utf8');
      expect(content).toContain('is_valid=true');
      expect(content).toContain('days_remaining=15');
      expect(content).toContain('needs_renewal=false');
    } finally {
      if (fs.existsSync(tempFile)) {
        fs.unlinkSync(tempFile);
      }
    }
  });
});
