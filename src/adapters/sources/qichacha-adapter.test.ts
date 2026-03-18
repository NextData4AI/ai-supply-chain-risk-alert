import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import {
  QiChaChaAdapter,
  QuotaExhaustedError,
  type QiChaChaApiResponse,
  type QiChaChaRiskEvent,
  type QuotaStatus,
} from './qichacha-adapter.js';
import type { Supplier } from '../../db/repositories/supplier-repository.js';
import type { CreateSupplierRiskInput } from '../../db/repositories/supplier-risk-repository.js';

/** Helper: create a mock supplier */
function makeSupplier(overrides?: Partial<Supplier>): Supplier {
  return {
    id: 'supplier-001',
    name: '深圳锂能科技有限公司',
    qichachaId: 'QCC-12345',
    country: 'CN',
    category: 'battery_material',
    isActive: true,
    createdAt: new Date('2024-01-01'),
    ...overrides,
  };
}

/** Helper: create a mock risk event */
function makeRiskEvent(overrides?: Partial<QiChaChaRiskEvent>): QiChaChaRiskEvent {
  return {
    id: 'risk-001',
    riskType: 'business_abnormal',
    title: '列入经营异常名录',
    description: '因未按规定公示年度报告被列入经营异常名录',
    severity: 'high',
    eventDate: '2024-06-15',
    source: '国家企业信用信息公示系统',
    ...overrides,
  };
}

/** Helper: create a successful API response */
function makeApiResponse(events: QiChaChaRiskEvent[]): QiChaChaApiResponse {
  return {
    status: 'OK',
    message: 'success',
    result: { riskEvents: events },
  };
}

describe('QiChaChaAdapter', () => {
  let adapter: QiChaChaAdapter;
  let mockSupplierProvider: Mock<() => Promise<Supplier[]>>;
  let mockOnRiskEventsFound: Mock<(events: CreateSupplierRiskInput[]) => Promise<void>>;
  let mockOnQuotaExhausted: Mock<(status: QuotaStatus) => void>;

  beforeEach(() => {
    mockSupplierProvider = vi.fn<() => Promise<Supplier[]>>().mockResolvedValue([makeSupplier()]);
    mockOnRiskEventsFound = vi.fn<(events: CreateSupplierRiskInput[]) => Promise<void>>().mockResolvedValue(undefined);
    mockOnQuotaExhausted = vi.fn<(status: QuotaStatus) => void>();

    adapter = new QiChaChaAdapter({
      apiKey: 'test-api-key',
      apiSecret: 'test-api-secret',
      cacheTtlMs: 60000, // 1 minute for tests
      supplierProvider: mockSupplierProvider,
      onRiskEventsFound: mockOnRiskEventsFound,
      onQuotaExhausted: mockOnQuotaExhausted,
    });
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('qichacha');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('企查查供应商风险监测');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('supplier_risk');
    });

    it('should have correct apiBaseUrl', () => {
      expect(adapter.apiBaseUrl).toBe('https://api.qichacha.com/v4');
    });
  });

  describe('fetchData', () => {
    it('should return empty array when no active suppliers', async () => {
      mockSupplierProvider.mockResolvedValue([]);

      const results = await adapter.fetchData();
      expect(results).toEqual([]);
    });

    it('should skip suppliers without qichachaId', async () => {
      mockSupplierProvider.mockResolvedValue([
        makeSupplier({ qichachaId: null }),
      ]);

      const getSpy = vi.spyOn((adapter as any).httpClient, 'get');
      const results = await adapter.fetchData();

      expect(results).toEqual([]);
      expect(getSpy).not.toHaveBeenCalled();
    });

    it('should query risk API and return CrawlResults for new events', async () => {
      const events = [
        makeRiskEvent({ id: 'risk-001' }),
        makeRiskEvent({
          id: 'risk-002',
          riskType: 'lawsuit',
          title: '被起诉',
          severity: 'medium',
        }),
      ];

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse(events),
        status: 200,
      });

      const results = await adapter.fetchData();

      expect(results).toHaveLength(2);
      expect(results[0].sourceId).toBe('qichacha');
      expect(results[0].category).toBe('supplier_risk');
      expect(results[0].crawledAt).toBeInstanceOf(Date);

      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.supplierId).toBe('supplier-001');
      expect(parsed.supplierName).toBe('深圳锂能科技有限公司');
      expect(parsed.riskType).toBe('business_abnormal');
      expect(parsed.riskTypeLabel).toBe('工商异常');
    });

    it('should persist risk events via onRiskEventsFound callback', async () => {
      const events = [makeRiskEvent()];

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse(events),
        status: 200,
      });

      await adapter.fetchData();

      expect(mockOnRiskEventsFound).toHaveBeenCalledTimes(1);
      const riskInputs: CreateSupplierRiskInput[] = mockOnRiskEventsFound.mock.calls[0][0];
      expect(riskInputs).toHaveLength(1);
      expect(riskInputs[0].supplierId).toBe('supplier-001');
      expect(riskInputs[0].riskType).toBe('工商异常');
      expect(riskInputs[0].severity).toBe('high');
      expect(riskInputs[0].source).toBe('国家企业信用信息公示系统');
    });

    it('should not call onRiskEventsFound when no new events', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([]),
        status: 200,
      });

      await adapter.fetchData();

      expect(mockOnRiskEventsFound).not.toHaveBeenCalled();
    });

    it('should return empty array when API returns no result', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: { status: 'OK', message: 'success' },
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results).toEqual([]);
    });

    it('should include correct metadata in CrawlResult', async () => {
      const event = makeRiskEvent({
        riskType: 'administrative_penalty',
        severity: 'medium',
        eventDate: '2024-07-01',
      });

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([event]),
        status: 200,
      });

      const results = await adapter.fetchData();
      const result = results[0];

      expect(result.metadata.supplierId).toBe('supplier-001');
      expect(result.metadata.supplierName).toBe('深圳锂能科技有限公司');
      expect(result.metadata.riskType).toBe('administrative_penalty');
      expect(result.metadata.riskTypeLabel).toBe('行政处罚');
      expect(result.metadata.severity).toBe('medium');
      expect(result.metadata.eventDate).toBe('2024-07-01');
    });

    it('should generate correct URL pointing to qichacha firm page', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([makeRiskEvent()]),
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results[0].url).toBe('https://www.qichacha.com/firm_QCC-12345.html');
    });
  });

  describe('incremental query and caching', () => {
    it('should skip API call when cache is valid', async () => {
      const events = [makeRiskEvent()];
      const getSpy = vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse(events),
        status: 200,
      });

      // First call: should hit API
      await adapter.fetchData();
      expect(getSpy).toHaveBeenCalledTimes(1);

      // Second call: cache is valid, should skip API
      const results2 = await adapter.fetchData();
      expect(getSpy).toHaveBeenCalledTimes(1); // No additional call
      expect(results2).toEqual([]);
    });

    it('should filter out already known risk events', async () => {
      const event1 = makeRiskEvent({ id: 'risk-001' });
      const event2 = makeRiskEvent({ id: 'risk-002', title: '新增诉讼' });

      const getSpy = vi.spyOn((adapter as any).httpClient, 'get');

      // First call: returns event1
      getSpy.mockResolvedValueOnce({
        data: makeApiResponse([event1]),
        status: 200,
      });

      await adapter.fetchData();
      expect(adapter.getCachedRiskEventIds('supplier-001').has('risk-001')).toBe(true);

      // Expire cache manually for next query
      const cacheEntry = (adapter as any).cache.get('supplier-001');
      cacheEntry.lastQueryAt = new Date(Date.now() - 120000); // 2 minutes ago (> 1 min TTL)

      // Second call: returns both events, but only event2 should be new
      getSpy.mockResolvedValueOnce({
        data: makeApiResponse([event1, event2]),
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results).toHaveLength(1);

      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.riskEventId).toBe('risk-002');
    });

    it('should report cache status correctly', async () => {
      expect(adapter.hasCachedData('supplier-001')).toBe(false);

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([makeRiskEvent()]),
        status: 200,
      });

      await adapter.fetchData();

      expect(adapter.hasCachedData('supplier-001')).toBe(true);
      expect(adapter.getCacheSize()).toBe(1);
    });

    it('should clean expired cache entries', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([makeRiskEvent()]),
        status: 200,
      });

      await adapter.fetchData();
      expect(adapter.getCacheSize()).toBe(1);

      // Expire the cache entry
      const cacheEntry = (adapter as any).cache.get('supplier-001');
      cacheEntry.lastQueryAt = new Date(Date.now() - 120000);

      const cleaned = adapter.cleanExpiredCache();
      expect(cleaned).toBe(1);
      expect(adapter.getCacheSize()).toBe(0);
    });
  });

  describe('quota exhaustion handling', () => {
    it('should detect HTTP 429 quota exhaustion and stop querying', async () => {
      mockSupplierProvider.mockResolvedValue([
        makeSupplier({ id: 's1', qichachaId: 'QCC-1' }),
        makeSupplier({ id: 's2', qichachaId: 'QCC-2' }),
      ]);

      const getSpy = vi.spyOn((adapter as any).httpClient, 'get');
      getSpy.mockRejectedValueOnce({
        response: { status: 429 },
        message: 'Too Many Requests',
      });

      const results = await adapter.fetchData();

      expect(results).toEqual([]);
      expect(adapter.isQuotaExhausted()).toBe(true);
      expect(mockOnQuotaExhausted).toHaveBeenCalledTimes(1);
      expect(mockOnQuotaExhausted).toHaveBeenCalledWith(
        expect.objectContaining({ isExhausted: true, remaining: 0 }),
      );
      // Second supplier should not be queried
      expect(getSpy).toHaveBeenCalledTimes(1);
    });

    it('should detect business-level quota exhaustion code', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: { status: 'QUOTA_EXHAUSTED', message: '配额已用完' },
        status: 200,
      });

      const results = await adapter.fetchData();

      expect(results).toEqual([]);
      expect(adapter.isQuotaExhausted()).toBe(true);
      expect(mockOnQuotaExhausted).toHaveBeenCalledTimes(1);
    });

    it('should skip all queries when quota is already exhausted', async () => {
      // Manually set quota exhausted
      (adapter as any).quotaExhausted = true;

      const getSpy = vi.spyOn((adapter as any).httpClient, 'get');
      const results = await adapter.fetchData();

      expect(results).toEqual([]);
      expect(getSpy).not.toHaveBeenCalled();
    });

    it('should allow queries after resetQuotaStatus', async () => {
      (adapter as any).quotaExhausted = true;
      expect(adapter.isQuotaExhausted()).toBe(true);

      adapter.resetQuotaStatus();
      expect(adapter.isQuotaExhausted()).toBe(false);

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([makeRiskEvent()]),
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results).toHaveLength(1);
    });
  });

  describe('supplier-risk association', () => {
    it('should correctly associate risk events with supplier ID', async () => {
      const supplier = makeSupplier({ id: 'supplier-xyz' });
      mockSupplierProvider.mockResolvedValue([supplier]);

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([makeRiskEvent()]),
        status: 200,
      });

      await adapter.fetchData();

      const riskInputs: CreateSupplierRiskInput[] = mockOnRiskEventsFound.mock.calls[0][0];
      expect(riskInputs[0].supplierId).toBe('supplier-xyz');
    });

    it('should map all risk types correctly', async () => {
      const events: QiChaChaRiskEvent[] = [
        makeRiskEvent({ id: 'r1', riskType: 'business_abnormal' }),
        makeRiskEvent({ id: 'r2', riskType: 'bankruptcy' }),
        makeRiskEvent({ id: 'r3', riskType: 'lawsuit' }),
        makeRiskEvent({ id: 'r4', riskType: 'administrative_penalty' }),
      ];

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse(events),
        status: 200,
      });

      await adapter.fetchData();

      const riskInputs: CreateSupplierRiskInput[] = mockOnRiskEventsFound.mock.calls[0][0];
      expect(riskInputs.map((r) => r.riskType)).toEqual([
        '工商异常',
        '破产',
        '诉讼',
        '行政处罚',
      ]);
    });

    it('should include event date in risk input', async () => {
      const event = makeRiskEvent({ eventDate: '2024-08-01' });

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([event]),
        status: 200,
      });

      await adapter.fetchData();

      const riskInputs: CreateSupplierRiskInput[] = mockOnRiskEventsFound.mock.calls[0][0];
      expect(riskInputs[0].eventDate).toEqual(new Date('2024-08-01'));
    });

    it('should handle multiple suppliers', async () => {
      const suppliers = [
        makeSupplier({ id: 's1', name: '供应商A', qichachaId: 'QCC-A' }),
        makeSupplier({ id: 's2', name: '供应商B', qichachaId: 'QCC-B' }),
      ];
      mockSupplierProvider.mockResolvedValue(suppliers);

      const getSpy = vi.spyOn((adapter as any).httpClient, 'get');
      getSpy
        .mockResolvedValueOnce({
          data: makeApiResponse([makeRiskEvent({ id: 'r1' })]),
          status: 200,
        })
        .mockResolvedValueOnce({
          data: makeApiResponse([makeRiskEvent({ id: 'r2' })]),
          status: 200,
        });

      const results = await adapter.fetchData();

      expect(results).toHaveLength(2);
      expect(getSpy).toHaveBeenCalledTimes(2);

      const riskInputs: CreateSupplierRiskInput[] = mockOnRiskEventsFound.mock.calls[0][0];
      expect(riskInputs).toHaveLength(2);
      expect(riskInputs[0].supplierId).toBe('s1');
      expect(riskInputs[1].supplierId).toBe('s2');
    });
  });

  describe('error handling', () => {
    it('should continue with other suppliers when one fails (non-quota error)', async () => {
      const suppliers = [
        makeSupplier({ id: 's1', name: '供应商A', qichachaId: 'QCC-A' }),
        makeSupplier({ id: 's2', name: '供应商B', qichachaId: 'QCC-B' }),
      ];
      mockSupplierProvider.mockResolvedValue(suppliers);

      const getSpy = vi.spyOn((adapter as any).httpClient, 'get');
      getSpy
        .mockRejectedValueOnce(new Error('Network error'))
        .mockResolvedValueOnce({
          data: makeApiResponse([makeRiskEvent({ id: 'r2' })]),
          status: 200,
        });

      const results = await adapter.fetchData();

      expect(results).toHaveLength(1);
      expect(adapter.isQuotaExhausted()).toBe(false);
    });

    it('should handle onRiskEventsFound failure gracefully', async () => {
      mockOnRiskEventsFound.mockRejectedValue(new Error('DB error'));

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: makeApiResponse([makeRiskEvent()]),
        status: 200,
      });

      // Should not throw
      const results = await adapter.fetchData();
      expect(results).toHaveLength(1);
    });
  });

  describe('healthCheck', () => {
    it('should return true on successful API response', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        status: 200,
        data: { status: 'OK' },
      });

      const result = await adapter.healthCheck();
      expect(result).toBe(true);
    });

    it('should return false on API error', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockRejectedValue(
        new Error('Connection refused'),
      );

      const result = await adapter.healthCheck();
      expect(result).toBe(false);
    });
  });

  describe('QuotaExhaustedError', () => {
    it('should have correct name and message', () => {
      const error = new QuotaExhaustedError('配额已耗尽');
      expect(error.name).toBe('QuotaExhaustedError');
      expect(error.message).toBe('配额已耗尽');
      expect(error).toBeInstanceOf(Error);
    });
  });
});
