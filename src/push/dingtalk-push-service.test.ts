/**
 * Unit tests for DingTalkPushService
 *
 * Tests cover:
 * - HMAC-SHA256 signature computation
 * - Signed URL construction
 * - Daily push (formats + sends + records)
 * - Urgent push for critical briefings
 * - Retry on webhook failure (3 retries via RetryPolicy)
 * - Push record persistence to PUSH_RECORD table
 * - Graceful handling when PushRecordRepository is not configured
 * - DingTalk API error handling (non-zero errcode)
 *
 * Requirements: 7.3, 8.1, 8.3, 8.4, 8.5
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import axios from 'axios';
import {
  DingTalkPushService,
  computeSignature,
  buildSignedUrl,
  type DingTalkConfig,
} from './dingtalk-push-service.js';
import { RiskLevel, type IntelligenceBriefing } from '../analysis/analysis-engine.js';
import type { PushRecordRepository } from '../db/repositories/push-record-repository.js';

// Mock axios
vi.mock('axios', () => ({
  default: {
    post: vi.fn(),
  },
}));

const mockedPost = vi.mocked(axios.post);

// ─── Test Helpers ────────────────────────────────────────────────────────────

function makeBriefing(overrides: Partial<IntelligenceBriefing> = {}): IntelligenceBriefing {
  return {
    id: 'briefing-001',
    rawDataId: 'raw-001',
    facts: '碳酸锂价格本周上涨 5%。市场供给偏紧。',
    judgment: '短期内价格将持续走高',
    basis: '供给端减产叠加需求旺季',
    recommendation: '建议提前锁定采购合同',
    sourceUrl: 'https://example.com/article/123',
    riskLevel: RiskLevel.ATTENTION,
    category: 'battery_material',
    tags: ['lithium', 'price'],
    createdAt: new Date('2024-01-15T08:00:00Z'),
    ...overrides,
  };
}

function makeConfig(overrides: Partial<DingTalkConfig> = {}): DingTalkConfig {
  return {
    webhookUrl: 'https://oapi.dingtalk.com/robot/send?access_token=test-token',
    secret: 'SEC-test-secret-key',
    maxRetries: 3,
    ...overrides,
  };
}

function makeMockRepo(): PushRecordRepository {
  return {
    create: vi.fn().mockResolvedValue({
      id: 'record-001',
      pushedAt: new Date(),
      status: 'success',
      messageSummary: 'test',
      retryCount: 0,
      createdAt: new Date(),
    }),
    updateStatus: vi.fn().mockResolvedValue(true),
    findById: vi.fn(),
    findAll: vi.fn(),
    deleteById: vi.fn(),
  } as unknown as PushRecordRepository;
}

function mockSuccess(): void {
  mockedPost.mockResolvedValue({
    data: { errcode: 0, errmsg: 'ok' },
  } as never);
}

function mockFailure(message = 'Network Error'): void {
  mockedPost.mockRejectedValue(new Error(message));
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('computeSignature', () => {
  it('should produce a base64-encoded HMAC-SHA256 signature', () => {
    const timestamp = 1702000000000;
    const secret = 'SEC-my-secret';
    const sig = computeSignature(timestamp, secret);

    expect(sig).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(sig.length).toBeGreaterThan(0);
  });

  it('should produce different signatures for different timestamps', () => {
    const secret = 'SEC-my-secret';
    const sig1 = computeSignature(1000, secret);
    const sig2 = computeSignature(2000, secret);
    expect(sig1).not.toBe(sig2);
  });

  it('should produce different signatures for different secrets', () => {
    const timestamp = 1702000000000;
    const sig1 = computeSignature(timestamp, 'secret-a');
    const sig2 = computeSignature(timestamp, 'secret-b');
    expect(sig1).not.toBe(sig2);
  });

  it('should be deterministic for same inputs', () => {
    const timestamp = 1702000000000;
    const secret = 'SEC-test';
    expect(computeSignature(timestamp, secret)).toBe(computeSignature(timestamp, secret));
  });
});

describe('buildSignedUrl', () => {
  it('should append timestamp and sign query params', () => {
    const url = buildSignedUrl(
      'https://oapi.dingtalk.com/robot/send?access_token=abc',
      'SEC-secret',
      1702000000000,
    );

    expect(url).toContain('&timestamp=1702000000000');
    expect(url).toContain('&sign=');
  });

  it('should URL-encode the signature', () => {
    const url = buildSignedUrl(
      'https://oapi.dingtalk.com/robot/send?access_token=abc',
      'SEC-secret',
      1702000000000,
    );

    expect(url).toMatch(/&sign=[A-Za-z0-9%+/=]+/);
  });
});

describe('DingTalkPushService', () => {
  let service: DingTalkPushService;
  let mockRepo: PushRecordRepository;

  beforeEach(() => {
    vi.clearAllMocks();
    mockRepo = makeMockRepo();
    service = new DingTalkPushService(makeConfig(), mockRepo);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('pushDaily', () => {
    it('should send a markdown message via webhook on success', async () => {
      mockSuccess();

      const briefings = [makeBriefing(), makeBriefing({ id: 'briefing-002' })];
      const record = await service.pushDaily(briefings);

      expect(record.status).toBe('success');
      expect(mockedPost).toHaveBeenCalledTimes(1);

      const [url, body] = mockedPost.mock.calls[0] as [string, Record<string, unknown>];
      expect(url).toContain('https://oapi.dingtalk.com/robot/send');
      expect(url).toContain('&timestamp=');
      expect(url).toContain('&sign=');
      expect(body.msgtype).toBe('markdown');
      const md = body.markdown as Record<string, string>;
      expect(md.title).toContain('每日供应链情报简报');
      expect(md.text).toContain('每日供应链情报简报');
    });

    it('should include all briefing IDs in the record', async () => {
      mockSuccess();

      const briefings = [
        makeBriefing({ id: 'b1' }),
        makeBriefing({ id: 'b2' }),
        makeBriefing({ id: 'b3' }),
      ];
      const record = await service.pushDaily(briefings);

      expect(record.briefingIds).toEqual(['b1', 'b2', 'b3']);
    });

    it('should persist push record to repository on success', async () => {
      mockSuccess();

      await service.pushDaily([makeBriefing()]);

      expect(mockRepo.create).toHaveBeenCalledTimes(1);
      const createArg = (mockRepo.create as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(createArg.status).toBe('success');
      expect(createArg.retryCount).toBe(0);
      expect(createArg.pushedAt).toBeInstanceOf(Date);
      expect(createArg.messageSummary).toContain('每日供应链情报简报');
    });

    it('should handle empty briefings list', async () => {
      mockSuccess();

      const record = await service.pushDaily([]);

      expect(record.status).toBe('success');
      expect(record.briefingIds).toEqual([]);
      expect(mockedPost).toHaveBeenCalledTimes(1);
    });
  });

  describe('pushUrgent', () => {
    it('should send a single briefing as urgent push', async () => {
      mockSuccess();

      const briefing = makeBriefing({
        id: 'urgent-001',
        riskLevel: RiskLevel.CRITICAL,
        facts: 'TI 宣布关键 IGBT 型号停产',
      });
      const record = await service.pushUrgent(briefing);

      expect(record.status).toBe('success');
      expect(record.briefingIds).toEqual(['urgent-001']);

      const [, body] = mockedPost.mock.calls[0] as [string, Record<string, unknown>];
      const md = body.markdown as Record<string, string>;
      expect(md.title).toContain('高危情报');
      expect(md.title).toContain('TI 宣布关键 IGBT 型号停产');
    });

    it('should persist urgent push record', async () => {
      mockSuccess();

      await service.pushUrgent(makeBriefing({ id: 'urgent-002' }));

      expect(mockRepo.create).toHaveBeenCalledTimes(1);
      const createArg = (mockRepo.create as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(createArg.status).toBe('success');
    });
  });

  describe('retry on failure (Requirement 8.4)', () => {
    it('should retry up to maxRetries times and record as failed', async () => {
      mockFailure('Connection refused');

      const service3 = new DingTalkPushService(
        makeConfig({ maxRetries: 3 }),
        mockRepo,
      );
      const record = await service3.pushDaily([makeBriefing()]);

      expect(record.status).toBe('failed');
      expect(record.retryCount).toBe(3);
      // 1 initial + 3 retries = 4 total calls
      expect(mockedPost).toHaveBeenCalledTimes(4);
    });

    it('should succeed after transient failures', async () => {
      mockedPost
        .mockRejectedValueOnce(new Error('timeout') as never)
        .mockRejectedValueOnce(new Error('timeout') as never)
        .mockResolvedValueOnce({ data: { errcode: 0, errmsg: 'ok' } } as never);

      const record = await service.pushDaily([makeBriefing()]);

      expect(record.status).toBe('success');
      expect(record.retryCount).toBe(2);
      expect(mockedPost).toHaveBeenCalledTimes(3);
    });

    it('should persist failed record to repository', async () => {
      mockFailure();

      const record = await service.pushDaily([makeBriefing()]);

      expect(record.status).toBe('failed');
      expect(mockRepo.create).toHaveBeenCalledTimes(1);
      const createArg = (mockRepo.create as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(createArg.status).toBe('failed');
      expect(createArg.retryCount).toBe(3);
    });
  });

  describe('DingTalk API error handling', () => {
    it('should treat non-zero errcode as failure and retry', async () => {
      mockedPost.mockResolvedValue({
        data: { errcode: 310000, errmsg: 'keywords not in content' },
      } as never);

      const record = await service.pushDaily([makeBriefing()]);

      expect(record.status).toBe('failed');
      // 1 initial + 3 retries = 4 calls
      expect(mockedPost).toHaveBeenCalledTimes(4);
    });
  });

  describe('persistence edge cases', () => {
    it('should work without PushRecordRepository', async () => {
      mockSuccess();

      const serviceNoRepo = new DingTalkPushService(makeConfig());
      const record = await serviceNoRepo.pushDaily([makeBriefing()]);

      expect(record.status).toBe('success');
    });

    it('should not fail push if repository persistence throws', async () => {
      mockSuccess();
      (mockRepo.create as ReturnType<typeof vi.fn>).mockRejectedValue(
        new Error('DB connection lost'),
      );

      const record = await service.pushDaily([makeBriefing()]);

      expect(record.status).toBe('success');
    });
  });

  describe('webhook request format', () => {
    it('should send Content-Type application/json', async () => {
      mockSuccess();

      await service.pushDaily([makeBriefing()]);

      const [, , config] = mockedPost.mock.calls[0] as [string, unknown, Record<string, unknown>];
      const headers = config.headers as Record<string, string>;
      expect(headers['Content-Type']).toBe('application/json');
    });

    it('should set a request timeout', async () => {
      mockSuccess();

      await service.pushDaily([makeBriefing()]);

      const [, , config] = mockedPost.mock.calls[0] as [string, unknown, Record<string, unknown>];
      expect(config.timeout).toBe(10000);
    });

    it('should use msgtype markdown', async () => {
      mockSuccess();

      await service.pushDaily([makeBriefing()]);

      const [, body] = mockedPost.mock.calls[0] as [string, Record<string, unknown>];
      expect(body.msgtype).toBe('markdown');
      expect(body.markdown).toBeDefined();
      const md = body.markdown as Record<string, string>;
      expect(md.title).toBeDefined();
      expect(md.text).toBeDefined();
    });
  });
});
