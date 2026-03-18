import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Pipeline, type PipelineDependencies } from './pipeline.js';
import type { CrawlSummary, CrawlResult } from '../adapters/types.js';
import type { CleanedData } from '../adapters/data-cleaner.js';
import { RiskLevel, type IntelligenceBriefing } from '../analysis/analysis-engine.js';

// ─── Helpers ─────────────────────────────────────────────────────────────────

function makeCrawlResult(overrides?: Partial<CrawlResult>): CrawlResult {
  return {
    sourceId: 'src-1',
    sourceName: 'Test Source',
    rawContent: '<p>Test content</p>',
    url: 'https://example.com/article',
    crawledAt: new Date('2024-01-15'),
    category: 'component_pcn',
    metadata: {},
    ...overrides,
  };
}

function makeBriefing(overrides?: Partial<IntelligenceBriefing>): IntelligenceBriefing {
  return {
    id: 'briefing-1',
    rawDataId: 'raw-1',
    facts: '事实陈述',
    judgment: '研判分析',
    basis: '判断依据',
    recommendation: '行动建议',
    sourceUrl: 'https://example.com',
    riskLevel: RiskLevel.ATTENTION,
    category: 'component_pcn',
    tags: ['tag1'],
    createdAt: new Date('2024-01-15'),
    ...overrides,
  };
}

function makeIntelligenceRecord(overrides?: Record<string, unknown>) {
  return {
    id: 'intel-1',
    rawDataId: 'raw-1',
    title: 'Test',
    facts: '事实陈述',
    judgment: '研判分析',
    basis: '判断依据',
    recommendation: '行动建议',
    sourceUrl: 'https://example.com',
    riskLevel: 'attention',
    category: 'component_pcn',
    createdAt: new Date(),
    ...overrides,
  };
}

function createMockDeps(): PipelineDependencies {
  return {
    adapterManager: {
      crawlAll: vi.fn().mockResolvedValue({
        totalSources: 0,
        successCount: 0,
        failureCount: 0,
        results: [],
        errors: [],
        startedAt: new Date(),
        completedAt: new Date(),
      } satisfies CrawlSummary),
    } as any,
    dataCleaner: {
      clean: vi.fn().mockImplementation((raw: CrawlResult): CleanedData => ({
        sourceId: raw.sourceId,
        title: 'Cleaned title',
        content: 'Cleaned content',
        url: raw.url,
        category: raw.category,
        crawledAt: raw.crawledAt,
        contentHash: 'hash-' + raw.sourceId,
        metadata: raw.metadata,
      })),
      normalize: vi.fn().mockImplementation((data: CleanedData) => data),
    } as any,
    dataDeduplicator: {
      isDuplicate: vi.fn().mockResolvedValue(false),
      markProcessed: vi.fn().mockResolvedValue(undefined),
    } as any,
    rawDataRepository: {
      findByStatus: vi.fn().mockResolvedValue([]),
      updateStatus: vi.fn().mockResolvedValue(true),
    } as any,
    intelligenceRepository: {
      findByDateRange: vi.fn().mockResolvedValue([]),
    } as any,
    analysisEngine: {
      analyzeBatch: vi.fn().mockResolvedValue([]),
    } as any,
    briefingValidator: {
      validate: vi.fn().mockReturnValue({ isValid: true, errors: [] }),
    } as any,
    briefingStorage: {
      store: vi.fn().mockResolvedValue({ stored: true, intelligence: {}, tags: [], errors: [] }),
    } as any,
    dingTalkPushService: {
      pushDaily: vi.fn().mockResolvedValue({ id: 'push-1', status: 'success' }),
    } as any,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('Pipeline', () => {
  let deps: PipelineDependencies;
  let pipeline: Pipeline;

  beforeEach(() => {
    deps = createMockDeps();
    pipeline = new Pipeline(deps);
  });

  describe('runCrawlStage', () => {
    it('should process crawl results through clean → deduplicate → store', async () => {
      const results = [makeCrawlResult({ sourceId: 'a' }), makeCrawlResult({ sourceId: 'b' })];
      (deps.adapterManager.crawlAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        totalSources: 2, successCount: 2, failureCount: 0,
        results, errors: [], startedAt: new Date(), completedAt: new Date(),
      });

      const result = await pipeline.runCrawlStage();

      expect(result.totalCrawled).toBe(2);
      expect(result.cleaned).toBe(2);
      expect(result.stored).toBe(2);
      expect(result.duplicatesSkipped).toBe(0);
      expect(deps.dataCleaner.clean).toHaveBeenCalledTimes(2);
      expect(deps.dataCleaner.normalize).toHaveBeenCalledTimes(2);
      expect(deps.dataDeduplicator.isDuplicate).toHaveBeenCalledTimes(2);
      expect(deps.dataDeduplicator.markProcessed).toHaveBeenCalledTimes(2);
    });

    it('should skip duplicate data', async () => {
      const results = [makeCrawlResult()];
      (deps.adapterManager.crawlAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        totalSources: 1, successCount: 1, failureCount: 0,
        results, errors: [], startedAt: new Date(), completedAt: new Date(),
      });
      (deps.dataDeduplicator.isDuplicate as ReturnType<typeof vi.fn>).mockResolvedValue(true);

      const result = await pipeline.runCrawlStage();

      expect(result.duplicatesSkipped).toBe(1);
      expect(result.stored).toBe(0);
      expect(deps.dataDeduplicator.markProcessed).not.toHaveBeenCalled();
    });

    it('should collect crawl errors from adapter manager', async () => {
      (deps.adapterManager.crawlAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        totalSources: 2, successCount: 1, failureCount: 1,
        results: [makeCrawlResult()],
        errors: [{ sourceId: 'bad-src', error: 'timeout' }],
        startedAt: new Date(), completedAt: new Date(),
      });

      const result = await pipeline.runCrawlStage();

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('bad-src');
      expect(result.errors[0]).toContain('timeout');
    });

    it('should handle clean/store errors gracefully and continue', async () => {
      const results = [makeCrawlResult({ sourceId: 'a' }), makeCrawlResult({ sourceId: 'b' })];
      (deps.adapterManager.crawlAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        totalSources: 2, successCount: 2, failureCount: 0,
        results, errors: [], startedAt: new Date(), completedAt: new Date(),
      });
      (deps.dataCleaner.clean as ReturnType<typeof vi.fn>)
        .mockImplementationOnce(() => { throw new Error('parse error'); })
        .mockImplementation((raw: CrawlResult) => ({
          sourceId: raw.sourceId, title: 'T', content: 'C', url: raw.url,
          category: raw.category, crawledAt: raw.crawledAt, contentHash: 'h', metadata: {},
        }));

      const result = await pipeline.runCrawlStage();

      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('parse error');
      expect(result.stored).toBe(1);
    });

    it('should return empty result when no crawl results', async () => {
      const result = await pipeline.runCrawlStage();

      expect(result.totalCrawled).toBe(0);
      expect(result.cleaned).toBe(0);
      expect(result.stored).toBe(0);
    });
  });

  describe('runAnalysisStage', () => {
    it('should read pending data, analyze, validate, and store', async () => {
      const pendingRaw = [{
        id: 'raw-1', sourceId: 'src-1', title: 'Test', content: 'Content',
        url: 'https://example.com', contentHash: 'h1', category: 'component_pcn',
        metadata: {}, status: 'pending', crawledAt: new Date(), createdAt: new Date(),
      }];
      (deps.rawDataRepository.findByStatus as ReturnType<typeof vi.fn>).mockResolvedValue(pendingRaw);

      const briefing = makeBriefing();
      (deps.analysisEngine.analyzeBatch as ReturnType<typeof vi.fn>).mockResolvedValue([briefing]);

      const result = await pipeline.runAnalysisStage();

      expect(result.pendingCount).toBe(1);
      expect(result.analyzedCount).toBe(1);
      expect(result.validCount).toBe(1);
      expect(result.storedCount).toBe(1);
      expect(deps.briefingValidator.validate).toHaveBeenCalledWith(briefing);
      expect(deps.briefingStorage.store).toHaveBeenCalledWith(briefing);
      expect(deps.rawDataRepository.updateStatus).toHaveBeenCalledWith('raw-1', 'analyzed');
    });

    it('should return early when no pending data', async () => {
      const result = await pipeline.runAnalysisStage();

      expect(result.pendingCount).toBe(0);
      expect(deps.analysisEngine.analyzeBatch).not.toHaveBeenCalled();
    });

    it('should discard invalid briefings', async () => {
      const pendingRaw = [{
        id: 'raw-1', sourceId: 'src-1', title: 'T', content: 'C',
        url: 'https://example.com', contentHash: 'h1', category: 'component_pcn',
        metadata: {}, status: 'pending', crawledAt: new Date(), createdAt: new Date(),
      }];
      (deps.rawDataRepository.findByStatus as ReturnType<typeof vi.fn>).mockResolvedValue(pendingRaw);

      const briefing = makeBriefing();
      (deps.analysisEngine.analyzeBatch as ReturnType<typeof vi.fn>).mockResolvedValue([briefing]);
      (deps.briefingValidator.validate as ReturnType<typeof vi.fn>).mockReturnValue({
        isValid: false, errors: ['missing facts'],
      });

      const result = await pipeline.runAnalysisStage();

      expect(result.analyzedCount).toBe(1);
      expect(result.validCount).toBe(0);
      expect(result.storedCount).toBe(0);
      expect(deps.briefingStorage.store).not.toHaveBeenCalled();
    });

    it('should handle store errors gracefully', async () => {
      const pendingRaw = [{
        id: 'raw-1', sourceId: 'src-1', title: 'T', content: 'C',
        url: 'https://example.com', contentHash: 'h1', category: 'component_pcn',
        metadata: {}, status: 'pending', crawledAt: new Date(), createdAt: new Date(),
      }];
      (deps.rawDataRepository.findByStatus as ReturnType<typeof vi.fn>).mockResolvedValue(pendingRaw);

      const briefing = makeBriefing();
      (deps.analysisEngine.analyzeBatch as ReturnType<typeof vi.fn>).mockResolvedValue([briefing]);
      (deps.briefingStorage.store as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('db error'));

      const result = await pipeline.runAnalysisStage();

      expect(result.validCount).toBe(1);
      expect(result.storedCount).toBe(0);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('db error');
    });

    it('should still mark raw data as analyzed even if some briefings fail', async () => {
      const pendingRaw = [
        { id: 'raw-1', sourceId: 's1', title: 'T', content: 'C', url: 'https://example.com', contentHash: 'h1', category: 'component_pcn', metadata: {}, status: 'pending', crawledAt: new Date(), createdAt: new Date() },
        { id: 'raw-2', sourceId: 's2', title: 'T', content: 'C', url: 'https://example.com', contentHash: 'h2', category: 'component_pcn', metadata: {}, status: 'pending', crawledAt: new Date(), createdAt: new Date() },
      ];
      (deps.rawDataRepository.findByStatus as ReturnType<typeof vi.fn>).mockResolvedValue(pendingRaw);
      (deps.analysisEngine.analyzeBatch as ReturnType<typeof vi.fn>).mockResolvedValue([]);

      await pipeline.runAnalysisStage();

      expect(deps.rawDataRepository.updateStatus).toHaveBeenCalledTimes(2);
      expect(deps.rawDataRepository.updateStatus).toHaveBeenCalledWith('raw-1', 'analyzed');
      expect(deps.rawDataRepository.updateStatus).toHaveBeenCalledWith('raw-2', 'analyzed');
    });
  });

  describe('runPushStage', () => {
    it('should read today\'s intelligence and push via DingTalk', async () => {
      const intel = [makeIntelligenceRecord()];
      (deps.intelligenceRepository.findByDateRange as ReturnType<typeof vi.fn>).mockResolvedValue(intel);

      const result = await pipeline.runPushStage();

      expect(result.briefingCount).toBe(1);
      expect(result.pushed).toBe(true);
      expect(deps.dingTalkPushService.pushDaily).toHaveBeenCalledTimes(1);
      const pushArg = (deps.dingTalkPushService.pushDaily as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(pushArg).toHaveLength(1);
      expect(pushArg[0].id).toBe('intel-1');
    });

    it('should return pushed=false when no briefings today', async () => {
      const result = await pipeline.runPushStage();

      expect(result.briefingCount).toBe(0);
      expect(result.pushed).toBe(false);
      expect(deps.dingTalkPushService.pushDaily).not.toHaveBeenCalled();
    });

    it('should handle push errors gracefully', async () => {
      const intel = [makeIntelligenceRecord()];
      (deps.intelligenceRepository.findByDateRange as ReturnType<typeof vi.fn>).mockResolvedValue(intel);
      (deps.dingTalkPushService.pushDaily as ReturnType<typeof vi.fn>).mockRejectedValue(new Error('webhook failed'));

      const result = await pipeline.runPushStage();

      expect(result.pushed).toBe(false);
      expect(result.errors).toHaveLength(1);
      expect(result.errors[0]).toContain('webhook failed');
    });

    it('should query today\'s date range', async () => {
      await pipeline.runPushStage();

      const call = (deps.intelligenceRepository.findByDateRange as ReturnType<typeof vi.fn>).mock.calls[0];
      const [startDate, endDate] = call;
      expect(startDate.getHours()).toBe(0);
      expect(startDate.getMinutes()).toBe(0);
      expect(endDate.getTime()).toBeGreaterThan(startDate.getTime());
    });
  });

  describe('runDaily', () => {
    it('should execute all three stages in order', async () => {
      const callOrder: string[] = [];
      (deps.adapterManager.crawlAll as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        callOrder.push('crawl');
        return { totalSources: 0, successCount: 0, failureCount: 0, results: [], errors: [], startedAt: new Date(), completedAt: new Date() };
      });
      (deps.rawDataRepository.findByStatus as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        callOrder.push('analysis');
        return [];
      });
      (deps.intelligenceRepository.findByDateRange as ReturnType<typeof vi.fn>).mockImplementation(async () => {
        callOrder.push('push');
        return [];
      });

      const result = await pipeline.runDaily();

      expect(callOrder).toEqual(['crawl', 'analysis', 'push']);
      expect(result.crawl).toBeDefined();
      expect(result.analysis).toBeDefined();
      expect(result.push).toBeDefined();
      expect(result.startedAt).toBeInstanceOf(Date);
      expect(result.completedAt).toBeInstanceOf(Date);
      expect(result.completedAt.getTime()).toBeGreaterThanOrEqual(result.startedAt.getTime());
    });

    it('should return combined results from all stages', async () => {
      const results = [makeCrawlResult()];
      (deps.adapterManager.crawlAll as ReturnType<typeof vi.fn>).mockResolvedValue({
        totalSources: 1, successCount: 1, failureCount: 0,
        results, errors: [], startedAt: new Date(), completedAt: new Date(),
      });

      const result = await pipeline.runDaily();

      expect(result.crawl.totalCrawled).toBe(1);
      expect(result.crawl.stored).toBe(1);
      expect(result.analysis.pendingCount).toBe(0);
      expect(result.push.pushed).toBe(false);
    });
  });
});
