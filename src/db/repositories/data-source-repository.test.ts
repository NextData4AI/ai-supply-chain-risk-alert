import { describe, it, expect, beforeEach } from 'vitest';
import { DataSourceRepository } from './data-source-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('DataSourceRepository', () => {
  let mockPool: MockPool;
  let repo: DataSourceRepository;

  const sampleRow = {
    id: 'ds-001',
    name: 'TI PCN',
    url: 'https://ti.com/pcn',
    adapter_type: 'headless_browser',
    category: 'component_pcn',
    is_active: true,
    last_crawl_at: '2024-01-14T04:00:00.000Z',
    consecutive_failures: 0,
    created_at: '2024-01-01T00:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new DataSourceRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.create({
        name: 'TI PCN',
        url: 'https://ti.com/pcn',
        adapterType: 'headless_browser',
        category: 'component_pcn',
      });

      expect(result.id).toBe('ds-001');
      expect(result.name).toBe('TI PCN');
      expect(result.adapterType).toBe('headless_browser');
      expect(result.consecutiveFailures).toBe(0);
    });
  });

  describe('recordSuccess', () => {
    it('should reset consecutive_failures and update last_crawl_at', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const result = await repo.recordSuccess('ds-001');
      expect(result).toBe(true);

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('consecutive_failures = 0');
      expect(call[0]).toContain('last_crawl_at = NOW()');
    });
  });

  describe('incrementFailures', () => {
    it('should increment and return new failure count', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [{ consecutive_failures: 3 }], rowCount: 1 });

      const count = await repo.incrementFailures('ds-001');
      expect(count).toBe(3);

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('consecutive_failures + 1');
    });

    it('should return 0 when id not found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const count = await repo.incrementFailures('missing');
      expect(count).toBe(0);
    });
  });

  describe('findActive', () => {
    it('should return only active data sources', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.findActive();
      expect(results).toHaveLength(1);
      expect(results[0].isActive).toBe(true);

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('is_active = true');
    });
  });

  describe('mapRow', () => {
    it('should handle null last_crawl_at', async () => {
      const rowWithNullCrawl = { ...sampleRow, last_crawl_at: null };
      mockPool.query.mockResolvedValueOnce({ rows: [rowWithNullCrawl], rowCount: 1 });

      const result = await repo.findById('ds-001');
      expect(result).not.toBeNull();
      expect(result!.lastCrawlAt).toBeNull();
    });
  });
});
