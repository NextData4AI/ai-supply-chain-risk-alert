import { describe, it, expect, beforeEach } from 'vitest';
import { SupplierRepository } from './supplier-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('SupplierRepository', () => {
  let mockPool: MockPool;
  let repo: SupplierRepository;

  const sampleRow = {
    id: 'sup-001',
    name: 'Texas Instruments',
    qichacha_id: 'qcc-123',
    country: 'US',
    category: 'component',
    is_active: true,
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new SupplierRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.create({
        name: 'Texas Instruments',
        qichachaId: 'qcc-123',
        country: 'US',
        category: 'component',
      });

      expect(result.id).toBe('sup-001');
      expect(result.name).toBe('Texas Instruments');
      expect(result.isActive).toBe(true);
    });
  });

  describe('update', () => {
    it('should update specified fields only', async () => {
      const updatedRow = { ...sampleRow, name: 'TI Updated' };
      mockPool.query.mockResolvedValueOnce({ rows: [updatedRow], rowCount: 1 });

      const result = await repo.update('sup-001', { name: 'TI Updated' });
      expect(result).not.toBeNull();
      expect(result!.name).toBe('TI Updated');

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('name = $1');
    });

    it('should return null when id not found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await repo.update('missing', { name: 'test' });
      expect(result).toBeNull();
    });

    it('should return current entity when no fields provided', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.update('sup-001', {});
      expect(result).not.toBeNull();
      // Should call findById instead of UPDATE
      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('SELECT');
    });
  });

  describe('findActive', () => {
    it('should return only active suppliers', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.findActive();
      expect(results).toHaveLength(1);
      expect(results[0].isActive).toBe(true);

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('is_active = true');
    });
  });
});
