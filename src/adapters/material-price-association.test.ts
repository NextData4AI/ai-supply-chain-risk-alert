import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MaterialPriceAssociationService } from './material-price-association.js';
import type pg from 'pg';

function createMockPool() {
  return {
    query: vi.fn().mockResolvedValue({ rows: [], rowCount: 0 }),
  } as unknown as pg.Pool;
}

describe('MaterialPriceAssociationService', () => {
  let pool: pg.Pool;
  let service: MaterialPriceAssociationService;

  const materialRow = {
    id: 'mat-001',
    name: 'Copper',
    category: 'commodity',
    unit: 'USD/MT',
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    pool = createMockPool();
    service = new MaterialPriceAssociationService(pool);
  });

  describe('associatePrice', () => {
    it('should find existing material and return association result', async () => {
      // findByName returns existing material
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [materialRow],
        rowCount: 1,
      });

      const result = await service.associatePrice(
        'raw-001',
        { material: 'Copper', price: 9245.5, unit: 'USD/MT', date: '2024-06-15' },
        'reuters-lme',
      );

      expect(result).not.toBeNull();
      expect(result!.rawDataId).toBe('raw-001');
      expect(result!.materialId).toBe('mat-001');
      expect(result!.materialName).toBe('Copper');
      expect(result!.isNewMaterial).toBe(false);
    });

    it('should create new material when not found', async () => {
      // findByName returns empty
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ rows: [], rowCount: 0 });
      // create returns new material
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [materialRow],
        rowCount: 1,
      });

      const result = await service.associatePrice(
        'raw-002',
        { material: 'Copper', price: 9245.5, unit: 'USD/MT' },
        'reuters-lme',
      );

      expect(result).not.toBeNull();
      expect(result!.isNewMaterial).toBe(true);
    });

    it('should return null when metadata has no material field', async () => {
      const result = await service.associatePrice(
        'raw-003',
        { price: 100, unit: 'USD' },
        'reuters-lme',
      );

      expect(result).toBeNull();
    });

    it('should infer commodity category for reuters-lme source', async () => {
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ rows: [], rowCount: 0 });
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [{ ...materialRow, category: 'commodity' }],
        rowCount: 1,
      });

      await service.associatePrice(
        'raw-004',
        { material: 'Aluminum', price: 2380, unit: 'USD/MT' },
        'reuters-lme',
      );

      // The create call should include 'commodity' category
      const createCall = (pool.query as ReturnType<typeof vi.fn>).mock.calls[1];
      expect(createCall[1]).toContain('commodity');
    });

    it('should infer logistics category for freightwaves source', async () => {
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({ rows: [], rowCount: 0 });
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [{ ...materialRow, name: 'Shanghai - LA', category: 'logistics' }],
        rowCount: 1,
      });

      await service.associatePrice(
        'raw-005',
        { material: 'Shanghai - LA', rate: 3250, unit: 'USD/FEU' },
        'freightwaves',
      );

      const createCall = (pool.query as ReturnType<typeof vi.fn>).mock.calls[1];
      expect(createCall[1]).toContain('logistics');
    });
  });

  describe('associateBatch', () => {
    it('should process multiple items and return results', async () => {
      // Two items, both find existing materials
      (pool.query as ReturnType<typeof vi.fn>)
        .mockResolvedValueOnce({ rows: [materialRow], rowCount: 1 })
        .mockResolvedValueOnce({
          rows: [{ ...materialRow, id: 'mat-002', name: 'Aluminum' }],
          rowCount: 1,
        });

      const results = await service.associateBatch([
        { rawDataId: 'raw-001', metadata: { material: 'Copper', price: 9245 }, sourceId: 'reuters-lme' },
        { rawDataId: 'raw-002', metadata: { material: 'Aluminum', price: 2380 }, sourceId: 'reuters-lme' },
      ]);

      expect(results).toHaveLength(2);
    });

    it('should skip items without material field', async () => {
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [materialRow],
        rowCount: 1,
      });

      const results = await service.associateBatch([
        { rawDataId: 'raw-001', metadata: { material: 'Copper', price: 9245 }, sourceId: 'reuters-lme' },
        { rawDataId: 'raw-002', metadata: { price: 100 }, sourceId: 'reuters-lme' },
      ]);

      expect(results).toHaveLength(1);
    });
  });

  describe('queryPriceHistory', () => {
    it('should query price history for a material', async () => {
      (pool.query as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
        rows: [
          { date: '2024-06-15', price: 9245.5, unit: 'USD/MT', source: 'Reuters LME' },
          { date: '2024-06-14', price: 9213.0, unit: 'USD/MT', source: 'Reuters LME' },
        ],
        rowCount: 2,
      });

      const history = await service.queryPriceHistory(pool, 'Copper', 30);

      expect(history).toHaveLength(2);
      expect(history[0].price).toBe(9245.5);
      expect(history[0].unit).toBe('USD/MT');
    });
  });
});
