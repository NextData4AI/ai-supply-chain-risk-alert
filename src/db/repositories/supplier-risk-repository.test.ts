import { describe, it, expect, beforeEach } from 'vitest';
import { SupplierRiskRepository } from './supplier-risk-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('SupplierRiskRepository', () => {
  let mockPool: MockPool;
  let repo: SupplierRiskRepository;

  const sampleRow = {
    id: 'risk-001',
    supplier_id: 'sup-001',
    risk_type: 'litigation',
    description: '供应商涉及专利诉讼',
    severity: 'high',
    source: 'qichacha',
    event_date: '2024-01-10T00:00:00.000Z',
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new SupplierRiskRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.create({
        supplierId: 'sup-001',
        riskType: 'litigation',
        description: '供应商涉及专利诉讼',
        severity: 'high',
        source: 'qichacha',
        eventDate: new Date('2024-01-10'),
      });

      expect(result.id).toBe('risk-001');
      expect(result.supplierId).toBe('sup-001');
      expect(result.riskType).toBe('litigation');
      expect(result.severity).toBe('high');
    });

    it('should handle optional fields as null', async () => {
      const minimalRow = { ...sampleRow, description: null, severity: null, source: null, event_date: null };
      mockPool.query.mockResolvedValueOnce({ rows: [minimalRow], rowCount: 1 });

      const result = await repo.create({
        supplierId: 'sup-001',
        riskType: 'bankruptcy',
      });

      expect(result.description).toBeNull();
      expect(result.severity).toBeNull();
      expect(result.eventDate).toBeNull();
    });
  });

  describe('findBySupplierId', () => {
    it('should return risk events for a supplier', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.findBySupplierId('sup-001');
      expect(results).toHaveLength(1);
      expect(results[0].supplierId).toBe('sup-001');

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('supplier_id = $1');
      expect(call[1]).toEqual(['sup-001']);
    });

    it('should return empty array when no risks found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const results = await repo.findBySupplierId('sup-999');
      expect(results).toHaveLength(0);
    });
  });
});
