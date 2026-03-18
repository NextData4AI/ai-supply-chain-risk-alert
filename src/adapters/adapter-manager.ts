/**
 * AdapterManager - 适配器管理器
 *
 * 管理所有数据源适配器，统一调度爬取任务。
 * 集成 RetryPolicy 实现爬取失败重试。
 */

import { RetryPolicy, type RetryConfig } from '../utils/retry-policy.js';
import { createLogger } from '../utils/logger.js';
import type {
  DataSourceAdapter,
  CrawlResult,
  CrawlSummary,
  AdapterStatus,
} from './types.js';

export class AdapterManager {
  private readonly adapters = new Map<string, DataSourceAdapter>();
  private readonly adapterStatuses = new Map<string, {
    lastCrawlAt: Date | null;
    lastError: string | null;
    isHealthy: boolean;
  }>();
  private readonly retryPolicy: RetryPolicy;
  private readonly logger = createLogger('AdapterManager');

  constructor(retryConfig?: Partial<RetryConfig>) {
    this.retryPolicy = new RetryPolicy(retryConfig);
  }

  /**
   * 注册适配器。重复 sourceId 会覆盖已有适配器。
   */
  registerAdapter(adapter: DataSourceAdapter): void {
    this.adapters.set(adapter.sourceId, adapter);
    this.adapterStatuses.set(adapter.sourceId, {
      lastCrawlAt: null,
      lastError: null,
      isHealthy: true,
    });
    this.logger.info(`Adapter registered: ${adapter.sourceName}`, {
      sourceId: adapter.sourceId,
      category: adapter.category,
    });
  }

  /**
   * 爬取所有已注册的数据源，使用 RetryPolicy 重试失败的爬取。
   * 单个源失败不影响其他源的爬取。
   */
  async crawlAll(): Promise<CrawlSummary> {
    const startedAt = new Date();
    const allResults: CrawlResult[] = [];
    const errors: Array<{ sourceId: string; error: string }> = [];
    let successCount = 0;
    let failureCount = 0;

    for (const [sourceId, adapter] of this.adapters) {
      try {
        const results = await this.retryPolicy.execute(() => adapter.crawl());
        allResults.push(...results);
        successCount++;
        this.adapterStatuses.set(sourceId, {
          lastCrawlAt: new Date(),
          lastError: null,
          isHealthy: true,
        });
        this.logger.info(`Crawl succeeded: ${adapter.sourceName}`, {
          sourceId,
          resultCount: results.length,
        });
      } catch (err) {
        failureCount++;
        const errorMessage = err instanceof Error ? err.message : String(err);
        errors.push({ sourceId, error: errorMessage });
        this.adapterStatuses.set(sourceId, {
          lastCrawlAt: this.adapterStatuses.get(sourceId)?.lastCrawlAt ?? null,
          lastError: errorMessage,
          isHealthy: false,
        });
        this.logger.logError(err, {
          sourceId,
          sourceName: adapter.sourceName,
        });
      }
    }

    const completedAt = new Date();

    return {
      totalSources: this.adapters.size,
      successCount,
      failureCount,
      results: allResults,
      errors,
      startedAt,
      completedAt,
    };
  }

  /**
   * 按 sourceId 爬取单个数据源。
   * @throws 如果 sourceId 未注册或爬取失败（重试耗尽后）。
   */
  async crawlBySource(sourceId: string): Promise<CrawlResult[]> {
    const adapter = this.adapters.get(sourceId);
    if (!adapter) {
      throw new Error(`Adapter not found: ${sourceId}`);
    }

    try {
      const results = await this.retryPolicy.execute(() => adapter.crawl());
      this.adapterStatuses.set(sourceId, {
        lastCrawlAt: new Date(),
        lastError: null,
        isHealthy: true,
      });
      return results;
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      this.adapterStatuses.set(sourceId, {
        lastCrawlAt: this.adapterStatuses.get(sourceId)?.lastCrawlAt ?? null,
        lastError: errorMessage,
        isHealthy: false,
      });
      throw err;
    }
  }

  /**
   * 获取所有已注册适配器的状态。
   */
  getAdapterStatus(): AdapterStatus[] {
    const statuses: AdapterStatus[] = [];
    for (const [sourceId, adapter] of this.adapters) {
      const status = this.adapterStatuses.get(sourceId);
      statuses.push({
        sourceId,
        sourceName: adapter.sourceName,
        category: adapter.category,
        isHealthy: status?.isHealthy ?? true,
        lastCrawlAt: status?.lastCrawlAt ?? null,
        lastError: status?.lastError ?? null,
      });
    }
    return statuses;
  }

  /**
   * 获取已注册适配器数量。
   */
  get adapterCount(): number {
    return this.adapters.size;
  }

  /**
   * 检查指定 sourceId 是否已注册。
   */
  hasAdapter(sourceId: string): boolean {
    return this.adapters.has(sourceId);
  }
}
