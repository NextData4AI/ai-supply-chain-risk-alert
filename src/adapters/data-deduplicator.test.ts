/**
 * Unit tests for DataDeduplicator
 *
 * Tests cover:
 * - isDuplicate returns true when content_hash exists in repository
 * - isDuplicate returns false when content_hash does not exist
 * - markProcessed stores data via repository
 * - markProcessed sets status to 'pending_review' for "待人工审核" data
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { DataDeduplicator } from './data-deduplicator.js';
import type { CleanedData } from './data-cleaner.js';
import type { RawDataRepository, RawData } from '../db/repositories/raw-data-repository.js';

function makeCleanedData(overrides: Partial<CleanedData> = {}): CleanedData {
  return {
    sourceId: 'src-1',
    title: 'Test Title',
    content: 'Test content',
    url: 'https://example.com',
    category: 'component_pcn',
    crawledAt: new Date('2024-01-15'),
    contentHash: 'abc123hash',
    metadata: {},
    ...overrides,
  };
}

function makeMockRepository() {
  return {
    findByContentHash: vi.fn(),
    create: vi.fn(),
    findById: vi.fn(),
    findAll: vi.fn(),
    deleteById: vi.fn(),
    upsertByHash: vi.fn(),
    findByStatus: vi.fn(),
    updateStatus: vi.fn(),
  } as unknown as RawDataRepository & {
    findByContentHash: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
  };
}

describe('DataDeduplicator', () => {
  let repo: ReturnType<typeof makeMockRepository>;
  let deduplicator: DataDeduplicator;

  beforeEach(() => {
    repo = makeMockRepository();
    deduplicator = new DataDeduplicator(repo);
  });

  describe('isDuplicate()', () => {
    it('should return true when content_hash already exists', async () => {
      repo.findByContentHash.mockResolvedValue({
        id: 'existing-id',
        contentHash: 'abc123hash',
      } as RawData);

      const data = makeCleanedData();
      const result = await deduplicator.isDuplicate(data);

      expect(result).toBe(true);
      expect(repo.findByContentHash).toHaveBeenCalledWith('abc123hash');
    });

    it('should return false when content_hash does not exist', async () => {
      repo.findByContentHash.mockResolvedValue(null);

      const data = makeCleanedData();
      const result = await deduplicator.isDuplicate(data);

      expect(result).toBe(false);
      expect(repo.findByContentHash).toHaveBeenCalledWith('abc123hash');
    });
  });

  describe('markProcessed()', () => {
    it('should store data via repository with pending status', async () => {
      repo.create.mockResolvedValue({} as RawData);

      const data = makeCleanedData();
      await deduplicator.markProcessed(data);

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceId: 'src-1',
          title: 'Test Title',
          content: 'Test content',
          url: 'https://example.com',
          contentHash: 'abc123hash',
          category: 'component_pcn',
          status: 'pending',
          crawledAt: new Date('2024-01-15'),
        }),
      );
    });

    it('should set status to pending_review for "待人工审核" data', async () => {
      repo.create.mockResolvedValue({} as RawData);

      const data = makeCleanedData({
        metadata: { reviewStatus: '待人工审核' },
      });
      await deduplicator.markProcessed(data);

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'pending_review',
        }),
      );
    });

    it('should pass metadata to repository', async () => {
      repo.create.mockResolvedValue({} as RawData);

      const data = makeCleanedData({
        metadata: { priceValue: 95000, priceUnit: '吨' },
      });
      await deduplicator.markProcessed(data);

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          metadata: { priceValue: 95000, priceUnit: '吨' },
        }),
      );
    });
  });
});
