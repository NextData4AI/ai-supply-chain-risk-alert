import { describe, it, expect, vi, beforeEach } from 'vitest';
import { AdapterManager } from './adapter-manager.js';
import type { DataSourceAdapter, CrawlResult, Category } from './types.js';

/**
 * Helper: create a mock adapter with configurable crawl/healthCheck behavior.
 */
function createMockAdapter(
  overrides: Partial<DataSourceAdapter> & { sourceId: string; sourceName: string; category: Category },
): DataSourceAdapter {
  return {
    crawl: vi.fn().mockResolvedValue([]),
    healthCheck: vi.fn().mockResolvedValue(true),
    ...overrides,
  };
}

function makeCrawlResult(sourceId: string, partial?: Partial<CrawlResult>): CrawlResult {
  return {
    sourceId,
    sourceName: 'Test Source',
    rawContent: 'test content',
    url: 'https://example.com',
    crawledAt: new Date(),
    category: 'component_pcn',
    metadata: {},
    ...partial,
  };
}

describe('AdapterManager', () => {
  let manager: AdapterManager;

  beforeEach(() => {
    // Use minimal retry delays for fast tests
    manager = new AdapterManager({ maxRetries: 2, baseDelayMs: 1, maxDelayMs: 10 });
  });

  describe('registerAdapter', () => {
    it('should register an adapter and make it queryable', () => {
      const adapter = createMockAdapter({
        sourceId: 'ti-pcn',
        sourceName: 'TI PCN',
        category: 'component_pcn',
      });

      manager.registerAdapter(adapter);

      expect(manager.hasAdapter('ti-pcn')).toBe(true);
      expect(manager.adapterCount).toBe(1);
    });

    it('should overwrite adapter with same sourceId', () => {
      const adapter1 = createMockAdapter({
        sourceId: 'ti-pcn',
        sourceName: 'TI PCN v1',
        category: 'component_pcn',
      });
      const adapter2 = createMockAdapter({
        sourceId: 'ti-pcn',
        sourceName: 'TI PCN v2',
        category: 'component_pcn',
      });

      manager.registerAdapter(adapter1);
      manager.registerAdapter(adapter2);

      expect(manager.adapterCount).toBe(1);
      const statuses = manager.getAdapterStatus();
      expect(statuses[0].sourceName).toBe('TI PCN v2');
    });

    it('should register multiple adapters with different sourceIds', () => {
      manager.registerAdapter(createMockAdapter({ sourceId: 'a', sourceName: 'A', category: 'component_pcn' }));
      manager.registerAdapter(createMockAdapter({ sourceId: 'b', sourceName: 'B', category: 'battery_material' }));
      manager.registerAdapter(createMockAdapter({ sourceId: 'c', sourceName: 'C', category: 'compliance' }));

      expect(manager.adapterCount).toBe(3);
      expect(manager.hasAdapter('a')).toBe(true);
      expect(manager.hasAdapter('b')).toBe(true);
      expect(manager.hasAdapter('c')).toBe(true);
    });
  });

  describe('crawlAll', () => {
    it('should return empty summary when no adapters registered', async () => {
      const summary = await manager.crawlAll();

      expect(summary.totalSources).toBe(0);
      expect(summary.successCount).toBe(0);
      expect(summary.failureCount).toBe(0);
      expect(summary.results).toEqual([]);
      expect(summary.errors).toEqual([]);
    });

    it('should collect results from all successful adapters', async () => {
      const result1 = makeCrawlResult('src-1');
      const result2 = makeCrawlResult('src-2');

      manager.registerAdapter(createMockAdapter({
        sourceId: 'src-1',
        sourceName: 'Source 1',
        category: 'component_pcn',
        crawl: vi.fn().mockResolvedValue([result1]),
      }));
      manager.registerAdapter(createMockAdapter({
        sourceId: 'src-2',
        sourceName: 'Source 2',
        category: 'battery_material',
        crawl: vi.fn().mockResolvedValue([result2]),
      }));

      const summary = await manager.crawlAll();

      expect(summary.totalSources).toBe(2);
      expect(summary.successCount).toBe(2);
      expect(summary.failureCount).toBe(0);
      expect(summary.results).toHaveLength(2);
      expect(summary.errors).toEqual([]);
    });

    it('should continue crawling other sources when one fails', async () => {
      const goodResult = makeCrawlResult('good');

      manager.registerAdapter(createMockAdapter({
        sourceId: 'bad',
        sourceName: 'Bad Source',
        category: 'compliance',
        crawl: vi.fn().mockRejectedValue(new Error('network error')),
      }));
      manager.registerAdapter(createMockAdapter({
        sourceId: 'good',
        sourceName: 'Good Source',
        category: 'component_pcn',
        crawl: vi.fn().mockResolvedValue([goodResult]),
      }));

      const summary = await manager.crawlAll();

      expect(summary.successCount).toBe(1);
      expect(summary.failureCount).toBe(1);
      expect(summary.results).toHaveLength(1);
      expect(summary.errors).toHaveLength(1);
      expect(summary.errors[0].sourceId).toBe('bad');
      expect(summary.errors[0].error).toBe('network error');
    });

    it('should retry failed crawls before marking as failure', async () => {
      const crawlFn = vi.fn()
        .mockRejectedValueOnce(new Error('transient'))
        .mockResolvedValue([makeCrawlResult('retry-src')]);

      manager.registerAdapter(createMockAdapter({
        sourceId: 'retry-src',
        sourceName: 'Retry Source',
        category: 'logistics',
        crawl: crawlFn,
      }));

      const summary = await manager.crawlAll();

      expect(summary.successCount).toBe(1);
      expect(summary.failureCount).toBe(0);
      expect(crawlFn).toHaveBeenCalledTimes(2); // 1 initial + 1 retry
    });

    it('should record timestamps in summary', async () => {
      const before = new Date();
      const summary = await manager.crawlAll();
      const after = new Date();

      expect(summary.startedAt.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(summary.completedAt.getTime()).toBeLessThanOrEqual(after.getTime());
      expect(summary.completedAt.getTime()).toBeGreaterThanOrEqual(summary.startedAt.getTime());
    });

    it('should update adapter status on success', async () => {
      manager.registerAdapter(createMockAdapter({
        sourceId: 'src-ok',
        sourceName: 'OK Source',
        category: 'commodity',
        crawl: vi.fn().mockResolvedValue([]),
      }));

      await manager.crawlAll();

      const statuses = manager.getAdapterStatus();
      const status = statuses.find(s => s.sourceId === 'src-ok')!;
      expect(status.isHealthy).toBe(true);
      expect(status.lastCrawlAt).toBeInstanceOf(Date);
      expect(status.lastError).toBeNull();
    });

    it('should update adapter status on failure', async () => {
      manager.registerAdapter(createMockAdapter({
        sourceId: 'src-fail',
        sourceName: 'Fail Source',
        category: 'disaster',
        crawl: vi.fn().mockRejectedValue(new Error('boom')),
      }));

      await manager.crawlAll();

      const statuses = manager.getAdapterStatus();
      const status = statuses.find(s => s.sourceId === 'src-fail')!;
      expect(status.isHealthy).toBe(false);
      expect(status.lastError).toBe('boom');
    });
  });

  describe('crawlBySource', () => {
    it('should crawl a single source by sourceId', async () => {
      const result = makeCrawlResult('single');
      manager.registerAdapter(createMockAdapter({
        sourceId: 'single',
        sourceName: 'Single Source',
        category: 'component_price',
        crawl: vi.fn().mockResolvedValue([result]),
      }));

      const results = await manager.crawlBySource('single');

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('single');
    });

    it('should throw when sourceId is not registered', async () => {
      await expect(manager.crawlBySource('nonexistent'))
        .rejects.toThrow('Adapter not found: nonexistent');
    });

    it('should retry on failure and return results on success', async () => {
      const crawlFn = vi.fn()
        .mockRejectedValueOnce(new Error('temp fail'))
        .mockResolvedValue([makeCrawlResult('retry')]);

      manager.registerAdapter(createMockAdapter({
        sourceId: 'retry',
        sourceName: 'Retry',
        category: 'supplier_risk',
        crawl: crawlFn,
      }));

      const results = await manager.crawlBySource('retry');

      expect(results).toHaveLength(1);
      expect(crawlFn).toHaveBeenCalledTimes(2);
    });

    it('should throw after retries exhausted', async () => {
      manager.registerAdapter(createMockAdapter({
        sourceId: 'always-fail',
        sourceName: 'Always Fail',
        category: 'competitor',
        crawl: vi.fn().mockRejectedValue(new Error('persistent')),
      }));

      await expect(manager.crawlBySource('always-fail'))
        .rejects.toThrow('persistent');
    });

    it('should update status to unhealthy after failure', async () => {
      manager.registerAdapter(createMockAdapter({
        sourceId: 'fail-status',
        sourceName: 'Fail Status',
        category: 'logistics',
        crawl: vi.fn().mockRejectedValue(new Error('down')),
      }));

      await expect(manager.crawlBySource('fail-status')).rejects.toThrow();

      const statuses = manager.getAdapterStatus();
      const status = statuses.find(s => s.sourceId === 'fail-status')!;
      expect(status.isHealthy).toBe(false);
      expect(status.lastError).toBe('down');
    });
  });

  describe('getAdapterStatus', () => {
    it('should return empty array when no adapters registered', () => {
      expect(manager.getAdapterStatus()).toEqual([]);
    });

    it('should return initial status for newly registered adapter', () => {
      manager.registerAdapter(createMockAdapter({
        sourceId: 'new',
        sourceName: 'New Adapter',
        category: 'component_pcn',
      }));

      const statuses = manager.getAdapterStatus();
      expect(statuses).toHaveLength(1);
      expect(statuses[0]).toEqual({
        sourceId: 'new',
        sourceName: 'New Adapter',
        category: 'component_pcn',
        isHealthy: true,
        lastCrawlAt: null,
        lastError: null,
      });
    });

    it('should return statuses for all registered adapters', () => {
      manager.registerAdapter(createMockAdapter({ sourceId: 'a', sourceName: 'A', category: 'component_pcn' }));
      manager.registerAdapter(createMockAdapter({ sourceId: 'b', sourceName: 'B', category: 'battery_material' }));

      const statuses = manager.getAdapterStatus();
      expect(statuses).toHaveLength(2);
      expect(statuses.map(s => s.sourceId)).toEqual(['a', 'b']);
    });
  });
});
