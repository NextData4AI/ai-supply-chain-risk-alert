/**
 * Test helper: creates a mock pg.Pool for repository unit tests.
 */
import { vi } from 'vitest';
import type pg from 'pg';

export interface MockPool {
  query: ReturnType<typeof vi.fn>;
}

export function createMockPool(queryResult?: { rows: Record<string, unknown>[]; rowCount?: number }): MockPool {
  return {
    query: vi.fn().mockResolvedValue(queryResult ?? { rows: [], rowCount: 0 }),
  };
}

/** Cast mock pool to pg.Pool for repository constructors */
export function asPool(mock: MockPool): pg.Pool {
  return mock as unknown as pg.Pool;
}
