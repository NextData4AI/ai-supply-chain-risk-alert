import { describe, it, expect, beforeEach } from 'vitest';
import { PushRecordRepository } from './push-record-repository.js';
import { createMockPool, asPool, type MockPool } from './__test-helpers.js';

describe('PushRecordRepository', () => {
  let mockPool: MockPool;
  let repo: PushRecordRepository;

  const sampleRow = {
    id: 'push-001',
    pushed_at: '2024-01-15T08:00:00.000Z',
    status: 'success',
    message_summary: '每日情报推送 - 3 条简报',
    retry_count: 0,
    created_at: '2024-01-15T08:00:00.000Z',
  };

  beforeEach(() => {
    mockPool = createMockPool();
    repo = new PushRecordRepository(asPool(mockPool));
  });

  describe('create', () => {
    it('should insert and return mapped entity', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [sampleRow], rowCount: 1 });

      const result = await repo.create({
        pushedAt: new Date('2024-01-15T08:00:00.000Z'),
        status: 'success',
        messageSummary: '每日情报推送 - 3 条简报',
      });

      expect(result.id).toBe('push-001');
      expect(result.status).toBe('success');
      expect(result.retryCount).toBe(0);
    });
  });

  describe('updateStatus', () => {
    it('should update status only', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const result = await repo.updateStatus('push-001', 'failed');
      expect(result).toBe(true);

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('status = $1');
      expect(call[0]).not.toContain('retry_count');
    });

    it('should update status and retry count together', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 1 });

      const result = await repo.updateStatus('push-001', 'failed', 2);
      expect(result).toBe(true);

      const call = mockPool.query.mock.calls[0];
      expect(call[0]).toContain('status = $1');
      expect(call[0]).toContain('retry_count = $2');
      expect(call[1]).toEqual(['failed', 2, 'push-001']);
    });

    it('should return false when record not found', async () => {
      mockPool.query.mockResolvedValueOnce({ rows: [], rowCount: 0 });

      const result = await repo.updateStatus('missing', 'failed');
      expect(result).toBe(false);
    });
  });
});
