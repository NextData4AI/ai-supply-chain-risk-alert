import { describe, it, expect, beforeEach } from 'vitest';
import { MaterialRepository } from './material-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('MaterialRepository', () => {
  let mockPool: MockPool;
  let repo: MaterialRepository;

  const sampleRow = {
    id: 'mat-001',
    name: 'Copper',
    category: 'commodity',
    unit: 'USD/MT',
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new MaterialRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.create({
        name: 'Copper',
        category: 'commodity',
        unit: 'USD/MT',
      });

      expect(result.id).toBe('mat-001');
      expect(result.name).toBe('Copper');
      expect(result.category).toBe('commodity');
      expect(result.unit).toBe('USD/MT');
      expect(result.createdAt).toBeInstanceOf(Date);
    });
  });

  describe('findByName', () => {
    it('should return material when found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.findByName('Copper');
      expect(result).not.toBeNull();
      expect(result!.name).toBe('Copper');

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('LOWER(name) = LOWER($1)');
    });

    it('should return null when not found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await repo.findByName('Unknown');
      expect(result).toBeNull();
    });
  });

  describe('findByCategory', () => {
    it('should return materials for given category', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.findByCategory('commodity');
      expect(results).toHaveLength(1);
      expect(results[0].category).toBe('commodity');
    });
  });

  describe('findOrCreate', () => {
    it('should return existing material when found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const { material, isNew } = await repo.findOrCreate({ name: 'Copper', category: 'commodity' });
      expect(material.name).toBe('Copper');
      expect(isNew).toBe(false);
    });

    it('should create new material when not found', async () => {
      // findByName returns empty
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
      // create returns new row
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const { material, isNew } = await repo.findOrCreate({ name: 'Copper', category: 'commodity' });
      expect(material.name).toBe('Copper');
      expect(isNew).toBe(true);
      expect(mockPool.query).toHaveBeenCalledTimes(2);
    });
  });
});
