import { describe, it, expect, vi, beforeEach } from 'vitest';
import { RawDataRepository, type CreateRawDataInput } from './raw-data-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('RawDataRepository', () => {
  let mockPool: MockPool;
  let repo: RawDataRepository;

  const sampleRow = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    source_id: 'src-1',
    title: 'TI PCN Notice',
    content: 'Component EOL',
    url: 'https://ti.com/pcn/123',
    content_hash: 'abc123hash',
    category: 'component_pcn',
    metadata: { key: 'value' },
    status: 'pending',
    crawled_at: '2024-01-15T08:00:00.000Z',
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new RawDataRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const input: CreateRawDataInput = {
        sourceId: 'src-1',
        title: 'TI PCN Notice',
        content: 'Component EOL',
        url: 'https://ti.com/pcn/123',
        contentHash: 'abc123hash',
        category: 'component_pcn',
        metadata: { key: 'value' },
        crawledAt: new Date('2024-01-15T08:00:00.000Z'),
      };

      const result = await repo.create(input);

      expect(mockPool.query).toHaveBeenCalledOnce();
      expect(result.id).toBe(sampleRow.id);
      expect(result.contentHash).toBe('abc123hash');
      expect(result.category).toBe('component_pcn');
      expect(result.sourceId).toBe('src-1');
    });
  });

  describe('findByContentHash', () => {
    it('should return entity when hash exists', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.findByContentHash('abc123hash');
      expect(result).not.toBeNull();
      expect(result!.contentHash).toBe('abc123hash');
    });

    it('should return null when hash does not exist', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await repo.findByContentHash('nonexistent');
      expect(result).toBeNull();
    });
  });

  describe('upsertByHash', () => {
    it('should return existing record with isNew=false when hash exists', async () => {
      // findByContentHash returns existing
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const input: CreateRawDataInput = {
        contentHash: 'abc123hash',
        category: 'component_pcn',
        crawledAt: new Date(),
      };

      const { data, isNew } = await repo.upsertByHash(input);
      expect(isNew).toBe(false);
      expect(data.id).toBe(sampleRow.id);
      // Should only call query once (for findByContentHash)
      expect(mockPool.query).toHaveBeenCalledOnce();
    });

    it('should create new record with isNew=true when hash does not exist', async () => {
      // findByContentHash returns nothing
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
      // create returns new row
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const input: CreateRawDataInput = {
        contentHash: 'abc123hash',
        category: 'component_pcn',
        crawledAt: new Date(),
      };

      const { data, isNew } = await repo.upsertByHash(input);
      expect(isNew).toBe(true);
      expect(data.id).toBe(sampleRow.id);
      expect(mockPool.query).toHaveBeenCalledTimes(2);
    });
  });

  describe('findByStatus', () => {
    it('should return records matching status', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const results = await repo.findByStatus('pending');
      expect(results).toHaveLength(1);
      expect(results[0].status).toBe('pending');
    });
  });

  describe('updateStatus', () => {
    it('should return true when row is updated', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const result = await repo.updateStatus(sampleRow.id, 'processed');
      expect(result).toBe(true);
    });

    it('should return false when no row matches', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await repo.updateStatus('nonexistent', 'processed');
      expect(result).toBe(false);
    });
  });

  describe('findById', () => {
    it('should return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.findById(sampleRow.id);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(sampleRow.id);
      expect(result!.crawledAt).toBeInstanceOf(Date);
    });

    it('should return null for missing id', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await repo.findById('missing');
      expect(result).toBeNull();
    });
  });

  describe('deleteById', () => {
    it('should return true when deleted', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });
      expect(await repo.deleteById(sampleRow.id)).toBe(true);
    });

    it('should return false when not found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });
      expect(await repo.deleteById('missing')).toBe(false);
    });
  });
});
