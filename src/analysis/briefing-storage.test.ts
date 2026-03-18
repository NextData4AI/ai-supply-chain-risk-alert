/**
 * Unit tests for BriefingStorageService
 *
 * Tests cover:
 * - Storing a valid briefing to INTELLIGENCE table
 * - Creating INTELLIGENCE_TAG records for each tag
 * - Discarding invalid briefings (validation failure)
 * - Batch storage with mixed valid/invalid briefings
 * - Handling empty tags array
 * - Database error propagation
 *
 * Requirements: 6.8
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BriefingStorageService, type StorageResult } from './briefing-storage.js';
import { BriefingValidator, type ValidationResult } from './briefing-validator.js';
import { RiskLevel, type IntelligenceBriefing } from './analysis-engine.js';
import type { Intelligence, IntelligenceRepository, CreateIntelligenceInput } from '../db/repositories/intelligence-repository.js';
import type pg from 'pg';

// ─── Test Helpers ────────────────────────────────────────────────────────────

function makeValidBriefing(overrides: Partial<IntelligenceBriefing> = {}): IntelligenceBriefing {
  return {
    id: 'briefing-001',
    rawDataId: 'raw-data-001',
    facts: '碳酸锂价格本周上涨 5%，达到每吨 12 万元。',
    judgment: '短期内价格将持续走高，影响电芯采购成本',
    basis: '供给端减产叠加需求旺季，库存处于低位',
    recommendation: '建议提前锁定采购合同，考虑替代供应商',
    sourceUrl: 'https://example.com/article/123',
    riskLevel: RiskLevel.ATTENTION,
    category: 'battery_material',
    tags: ['lithium', '碳酸锂', 'price'],
    createdAt: new Date(),
    ...overrides,
  };
}

function makeIntelligenceRecord(input: CreateIntelligenceInput): Intelligence {
  return {
    id: 'intel-uuid-001',
    rawDataId: input.rawDataId ?? null,
    title: input.title,
    facts: input.facts,
    judgment: input.judgment,
    basis: input.basis,
    recommendation: input.recommendation,
    sourceUrl: input.sourceUrl,
    riskLevel: input.riskLevel,
    category: input.category,
    createdAt: new Date(),
  };
}

function createMockPool(): pg.Pool {
  let tagCounter = 0;
  return {
    query: vi.fn().mockImplementation((_sql: string, params: unknown[]) => {
      tagCounter++;
      return Promise.resolve({
        rows: [{
          id: `tag-uuid-${tagCounter}`,
          intelligence_id: params[0],
          tag: params[1],
        }],
      });
    }),
  } as unknown as pg.Pool;
}

function createMockRepo(createFn?: (input: CreateIntelligenceInput) => Promise<Intelligence>) {
  return {
    create: vi.fn().mockImplementation(
      createFn ?? ((input: CreateIntelligenceInput) => Promise.resolve(makeIntelligenceRecord(input))),
    ),
    findById: vi.fn(),
    findAll: vi.fn(),
    deleteById: vi.fn(),
    fullTextSearch: vi.fn(),
    findByDateRange: vi.fn(),
    findByRiskLevel: vi.fn(),
    findByDateAndRiskLevel: vi.fn(),
  } as unknown as IntelligenceRepository;
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('BriefingStorageService', () => {
  let mockRepo: IntelligenceRepository;
  let mockPool: pg.Pool;
  let service: BriefingStorageService;

  beforeEach(() => {
    mockRepo = createMockRepo();
    mockPool = createMockPool();
    service = new BriefingStorageService(mockRepo, mockPool);
  });

  describe('store', () => {
    it('should store a valid briefing and return stored intelligence', async () => {
      const briefing = makeValidBriefing();
      const result = await service.store(briefing);

      expect(result.stored).toBe(true);
      expect(result.intelligence).not.toBeNull();
      expect(result.intelligence!.facts).toBe(briefing.facts);
      expect(result.intelligence!.riskLevel).toBe(briefing.riskLevel);
      expect(result.intelligence!.category).toBe(briefing.category);
      expect(result.errors).toHaveLength(0);
    });

    it('should pass rawDataId to the repository', async () => {
      const briefing = makeValidBriefing({ rawDataId: 'my-raw-id' });
      await service.store(briefing);

      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ rawDataId: 'my-raw-id' }),
      );
    });

    it('should create INTELLIGENCE_TAG records for each tag', async () => {
      const briefing = makeValidBriefing({ tags: ['tag-a', 'tag-b', 'tag-c'] });
      const result = await service.store(briefing);

      expect(result.tags).toHaveLength(3);
      expect(result.tags.map((t) => t.tag)).toEqual(['tag-a', 'tag-b', 'tag-c']);
      expect(mockPool.query).toHaveBeenCalledTimes(3);
    });

    it('should handle empty tags array', async () => {
      const briefing = makeValidBriefing({ tags: [] });
      const result = await service.store(briefing);

      expect(result.stored).toBe(true);
      expect(result.tags).toHaveLength(0);
      expect(mockPool.query).not.toHaveBeenCalled();
    });

    it('should discard invalid briefing and return validation errors', async () => {
      const briefing = makeValidBriefing({
        facts: '',
        sourceUrl: 'not-a-url',
      });
      const result = await service.store(briefing);

      expect(result.stored).toBe(false);
      expect(result.intelligence).toBeNull();
      expect(result.tags).toHaveLength(0);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(mockRepo.create).not.toHaveBeenCalled();
    });

    it('should discard briefing with invalid risk level', async () => {
      const briefing = makeValidBriefing({ riskLevel: 'unknown' as RiskLevel });
      const result = await service.store(briefing);

      expect(result.stored).toBe(false);
      expect(result.errors.some((e) => e.includes('riskLevel'))).toBe(true);
    });

    it('should propagate database errors from repository', async () => {
      const failingRepo = createMockRepo(() => Promise.reject(new Error('DB connection lost')));
      const svc = new BriefingStorageService(failingRepo, mockPool);

      await expect(svc.store(makeValidBriefing())).rejects.toThrow('DB connection lost');
    });

    it('should generate a title from the first sentence of facts', async () => {
      const briefing = makeValidBriefing({
        facts: '碳酸锂价格上涨。后续可能继续走高。',
      });
      await service.store(briefing);

      expect(mockRepo.create).toHaveBeenCalledWith(
        expect.objectContaining({ title: '碳酸锂价格上涨' }),
      );
    });

    it('should use a custom validator when provided', async () => {
      const customValidator = new BriefingValidator();
      const validateSpy = vi.spyOn(customValidator, 'validate').mockReturnValue({
        isValid: true,
        errors: [],
      });

      const svc = new BriefingStorageService(mockRepo, mockPool, customValidator);
      await svc.store(makeValidBriefing());

      expect(validateSpy).toHaveBeenCalledOnce();
    });
  });

  describe('storeBatch', () => {
    it('should store all valid briefings', async () => {
      const briefings = [
        makeValidBriefing({ id: 'b1', rawDataId: 'r1' }),
        makeValidBriefing({ id: 'b2', rawDataId: 'r2' }),
      ];
      const results = await service.storeBatch(briefings);

      expect(results).toHaveLength(2);
      expect(results.every((r) => r.stored)).toBe(true);
    });

    it('should skip invalid briefings and continue with valid ones', async () => {
      const briefings = [
        makeValidBriefing({ id: 'valid-1' }),
        makeValidBriefing({ id: 'invalid', facts: '' }),
        makeValidBriefing({ id: 'valid-2' }),
      ];
      const results = await service.storeBatch(briefings);

      expect(results).toHaveLength(3);
      expect(results[0].stored).toBe(true);
      expect(results[1].stored).toBe(false);
      expect(results[2].stored).toBe(true);
    });

    it('should handle database errors without stopping the batch', async () => {
      let callCount = 0;
      const flakyRepo = createMockRepo((input) => {
        callCount++;
        if (callCount === 2) return Promise.reject(new Error('Transient DB error'));
        return Promise.resolve(makeIntelligenceRecord(input));
      });
      const svc = new BriefingStorageService(flakyRepo, mockPool);

      const briefings = [
        makeValidBriefing({ id: 'b1' }),
        makeValidBriefing({ id: 'b2' }),
        makeValidBriefing({ id: 'b3' }),
      ];
      const results = await svc.storeBatch(briefings);

      expect(results).toHaveLength(3);
      expect(results[0].stored).toBe(true);
      expect(results[1].stored).toBe(false);
      expect(results[1].errors).toContain('Transient DB error');
      expect(results[2].stored).toBe(true);
    });

    it('should return empty array for empty input', async () => {
      const results = await service.storeBatch([]);
      expect(results).toHaveLength(0);
    });
  });
});
