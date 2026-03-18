/**
 * Pipeline - 每日流水线编排
 *
 * 编排三个阶段的每日工作流：
 * 1. 爬取阶段：AdapterManager.crawlAll() → DataCleaner → DataDeduplicator → 存储 RAW_DATA
 * 2. 分析阶段：读取待分析数据 → AnalysisEngine.analyzeBatch() → BriefingValidator → 存储 INTELLIGENCE
 * 3. 推送阶段：读取当日情报 → MarkdownFormatter → DingTalkPushService.pushDaily()
 *
 * 所有依赖通过构造函数注入，便于测试。
 *
 * Requirements: 6.1, 8.1
 */

import type { AdapterManager } from '../adapters/adapter-manager.js';
import type { DataCleaner, CleanedData } from '../adapters/data-cleaner.js';
import type { DataDeduplicator } from '../adapters/data-deduplicator.js';
import type { RawDataRepository } from '../db/repositories/raw-data-repository.js';
import type { IntelligenceRepository } from '../db/repositories/intelligence-repository.js';
import type { AnalysisEngine, IntelligenceBriefing } from '../analysis/analysis-engine.js';
import type { BriefingValidator } from '../analysis/briefing-validator.js';
import type { BriefingStorageService } from '../analysis/briefing-storage.js';
import type { DingTalkPushService } from '../push/dingtalk-push-service.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('Pipeline');

export interface PipelineDependencies {
  adapterManager: AdapterManager;
  dataCleaner: DataCleaner;
  dataDeduplicator: DataDeduplicator;
  rawDataRepository: RawDataRepository;
  intelligenceRepository: IntelligenceRepository;
  analysisEngine: AnalysisEngine;
  briefingValidator: BriefingValidator;
  briefingStorage: BriefingStorageService;
  dingTalkPushService: DingTalkPushService;
}

export interface CrawlStageResult {
  totalCrawled: number;
  cleaned: number;
  duplicatesSkipped: number;
  stored: number;
  errors: string[];
}

export interface AnalysisStageResult {
  pendingCount: number;
  analyzedCount: number;
  validCount: number;
  storedCount: number;
  errors: string[];
}

export interface PushStageResult {
  briefingCount: number;
  pushed: boolean;
  errors: string[];
}

export interface PipelineResult {
  crawl: CrawlStageResult;
  analysis: AnalysisStageResult;
  push: PushStageResult;
  startedAt: Date;
  completedAt: Date;
}

export class Pipeline {
  private readonly deps: PipelineDependencies;

  constructor(deps: PipelineDependencies) {
    this.deps = deps;
  }

  /**
   * 执行完整的每日流水线：爬取 → 分析 → 推送
   */
  async runDaily(): Promise<PipelineResult> {
    const startedAt = new Date();
    logger.info('Daily pipeline started');

    const crawlResult = await this.runCrawlStage();
    const analysisResult = await this.runAnalysisStage();
    const pushResult = await this.runPushStage();

    const completedAt = new Date();
    const durationMs = completedAt.getTime() - startedAt.getTime();

    logger.info('Daily pipeline completed', {
      durationMs,
      crawled: crawlResult.stored,
      analyzed: analysisResult.storedCount,
      pushed: pushResult.pushed,
    });

    return { crawl: crawlResult, analysis: analysisResult, push: pushResult, startedAt, completedAt };
  }

  /**
   * 爬取阶段：AdapterManager.crawlAll() → DataCleaner → DataDeduplicator → 存储 RAW_DATA
   */
  async runCrawlStage(): Promise<CrawlStageResult> {
    logger.info('Crawl stage started');
    const errors: string[] = [];
    let cleaned = 0;
    let duplicatesSkipped = 0;
    let stored = 0;

    const crawlSummary = await this.deps.adapterManager.crawlAll();
    const totalCrawled = crawlSummary.results.length;

    for (const crawlError of crawlSummary.errors) {
      errors.push(`${crawlError.sourceId}: ${crawlError.error}`);
    }

    for (const result of crawlSummary.results) {
      try {
        // Clean and normalize
        const cleanedData = this.deps.dataCleaner.normalize(
          this.deps.dataCleaner.clean(result),
        );
        cleaned++;

        // Deduplicate
        const isDuplicate = await this.deps.dataDeduplicator.isDuplicate(cleanedData);
        if (isDuplicate) {
          duplicatesSkipped++;
          continue;
        }

        // Store
        await this.deps.dataDeduplicator.markProcessed(cleanedData);
        stored++;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`clean/store error: ${msg}`);
        logger.logError(err, { sourceId: result.sourceId });
      }
    }

    logger.info('Crawl stage completed', { totalCrawled, cleaned, duplicatesSkipped, stored });
    return { totalCrawled, cleaned, duplicatesSkipped, stored, errors };
  }

  /**
   * 分析阶段：读取待分析数据 → AnalysisEngine.analyzeBatch() → BriefingValidator → 存储 INTELLIGENCE
   */
  async runAnalysisStage(): Promise<AnalysisStageResult> {
    logger.info('Analysis stage started');
    const errors: string[] = [];

    // Read pending raw data
    const pendingData = await this.deps.rawDataRepository.findByStatus('pending');
    const pendingCount = pendingData.length;

    if (pendingCount === 0) {
      logger.info('No pending data to analyze');
      return { pendingCount: 0, analyzedCount: 0, validCount: 0, storedCount: 0, errors: [] };
    }

    // Convert RawData to CleanedData for the analysis engine
    const cleanedDataList: CleanedData[] = pendingData.map((raw) => ({
      sourceId: raw.sourceId ?? '',
      title: raw.title ?? '',
      content: raw.content ?? '',
      url: raw.url ?? '',
      category: raw.category as CleanedData['category'],
      crawledAt: raw.crawledAt,
      contentHash: raw.contentHash,
      metadata: raw.metadata,
    }));

    // Run AI analysis
    const briefings = await this.deps.analysisEngine.analyzeBatch(cleanedDataList);
    const analyzedCount = briefings.length;

    // Validate and store
    let validCount = 0;
    let storedCount = 0;

    for (const briefing of briefings) {
      try {
        const validation = this.deps.briefingValidator.validate(briefing);
        if (validation.isValid) {
          validCount++;
          const result = await this.deps.briefingStorage.store(briefing);
          if (result.stored) {
            storedCount++;
          }
        } else {
          logger.warn('Briefing validation failed, discarding', {
            briefingId: briefing.id,
            errors: validation.errors,
          });
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`analysis/store error: ${msg}`);
        logger.logError(err, { briefingId: briefing.id });
      }
    }

    // Mark processed raw data as analyzed
    for (const raw of pendingData) {
      try {
        await this.deps.rawDataRepository.updateStatus(raw.id, 'analyzed');
      } catch (err) {
        logger.logError(err, { rawDataId: raw.id, context: 'updateStatus' });
      }
    }

    logger.info('Analysis stage completed', { pendingCount, analyzedCount, validCount, storedCount });
    return { pendingCount, analyzedCount, validCount, storedCount, errors };
  }

  /**
   * 推送阶段：读取当日情报 → DingTalkPushService.pushDaily()
   */
  async runPushStage(): Promise<PushStageResult> {
    logger.info('Push stage started');
    const errors: string[] = [];

    // Read today's intelligence briefings
    const now = new Date();
    const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const endOfDay = new Date(startOfDay.getTime() + 24 * 60 * 60 * 1000 - 1);

    const todayIntelligence = await this.deps.intelligenceRepository.findByDateRange(startOfDay, endOfDay);
    const briefingCount = todayIntelligence.length;

    if (briefingCount === 0) {
      logger.info('No intelligence briefings to push today');
      return { briefingCount: 0, pushed: false, errors: [] };
    }

    // Convert Intelligence records to IntelligenceBriefing format for push service
    const briefings: IntelligenceBriefing[] = todayIntelligence.map((intel) => ({
      id: intel.id,
      rawDataId: intel.rawDataId ?? '',
      facts: intel.facts,
      judgment: intel.judgment,
      basis: intel.basis,
      recommendation: intel.recommendation,
      sourceUrl: intel.sourceUrl,
      riskLevel: intel.riskLevel as IntelligenceBriefing['riskLevel'],
      category: intel.category as IntelligenceBriefing['category'],
      tags: [],
      createdAt: intel.createdAt,
    }));

    try {
      await this.deps.dingTalkPushService.pushDaily(briefings);
      logger.info('Push stage completed', { briefingCount });
      return { briefingCount, pushed: true, errors: [] };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`push error: ${msg}`);
      logger.logError(err, { context: 'pushStage' });
      return { briefingCount, pushed: false, errors };
    }
  }
}
