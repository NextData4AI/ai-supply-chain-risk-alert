import { describe, it, expect, beforeEach } from 'vitest';
import { IntelligenceRepository, type CreateIntelligenceInput } from './intelligence-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('IntelligenceRepository', () => {
  let mockPool: MockPool;
  let repo: IntelligenceRepository;

  const sampleRow = {
    id: 'intel-001',
    raw_data_id: 'raw-001',
    title: '碳酸锂价格上涨',
    facts: '碳酸锂现货价格上涨 5%',
    judgment: '短期供应紧张',
    basis: 'SMM 数据显示库存下降',
    recommendation: '建议提前锁定采购量',
    source_url: 'https://smm.cn/price/123',
    risk_level: 'attention',
    category: 'battery_material',
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new IntelligenceRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const input: CreateIntelligenceInput = {
        rawDataId: 'raw-001',
        title: '碳酸锂价格上涨',
        facts: '碳酸锂现货价格上涨 5%',
        judgment: '短期供应紧张',
        basis: 'SMM 数据显示库存下降',
        recommendation: '建议提前锁定采购量',
        sourceUrl: 'https://smm.cn/price/123',
        riskLevel: 'attention',
        category: 'battery_material',
      };

      const result = await repo.create(input);
      expect(result.id).toBe('intel-001');
      expect(result.riskLevel).toBe('attention');
      expect(result.title).toBe('碳酸锂价格上涨');
    });
  });

  describe('fullTextSearch', () => {
    it('should query with plainto_tsquery and return results', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.fullTextSearch('碳酸锂');
      expect(results).toHaveLength(1);
      expect(results[0].title).toContain('碳酸锂');

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('plainto_tsquery');
      expect(call[1]).toEqual(['碳酸锂']);
    });

    it('should return empty array when no matches', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const results = await repo.fullTextSearch('nonexistent');
      expect(results).toHaveLength(0);
    });
  });

  describe('findByDateRange', () => {
    it('should query with date range parameters', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const start = new Date('2024-01-01');
      const end = new Date('2024-01-31');
      const results = await repo.findByDateRange(start, end);

      expect(results).toHaveLength(1);
      const call = mockPool.query.mock.calls[0];
      expect(call[1]).toEqual([start, end]);
    });
  });

  describe('findByRiskLevel', () => {
    it('should filter by risk level', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.findByRiskLevel('attention');
      expect(results).toHaveLength(1);
      expect(results[0].riskLevel).toBe('attention');
    });
  });

  describe('findByDateAndRiskLevel', () => {
    it('should combine date range and risk level filters', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const start = new Date('2024-01-01');
      const end = new Date('2024-01-31');
      const results = await repo.findByDateAndRiskLevel(start, end, 'attention');

      expect(results).toHaveLength(1);
      const call = mockPool.query.mock.calls[0];
      expect(call[1]).toEqual([start, end, 'attention']);
    });
  });
});
