/**
 * QiChaChaAdapter - 企查查 API 供应商风险适配器
 *
 * 通过企查查企业 API 增量查询 SUPPLIER 表中所有活跃供应商的最新风险信息
 * （工商异常、破产、诉讼、行政处罚），并将风险事件写入 SUPPLIER_RISK 表。
 *
 * 功能：
 * - 增量查询：仅查询自上次查询以来的新增风险事件
 * - 本地缓存：避免重复查询同一供应商的已知风险事件
 * - 配额管理：检测 API 配额耗尽并推送告警，下一周期继续
 * - 供应商关联：将风险事件与 SUPPLIER 表记录关联
 *
 * Requirements: 5.1, 5.2, 5.3, 5.4
 */

import type { CrawlResult } from '../types.js';
import { HttpApiAdapter } from '../base/http-api-adapter.js';
import type { Supplier } from '../../db/repositories/supplier-repository.js';
import type { CreateSupplierRiskInput } from '../../db/repositories/supplier-risk-repository.js';

/** 企查查 API 返回的风险事件 */
export interface QiChaChaRiskEvent {
  id: string;
  riskType: 'business_abnormal' | 'bankruptcy' | 'lawsuit' | 'administrative_penalty';
  title: string;
  description: string;
  severity: 'high' | 'medium' | 'low';
  eventDate: string;
  source: string;
}

/** 企查查 API 响应 */
export interface QiChaChaApiResponse {
  status: string;
  message: string;
  result?: {
    riskEvents: QiChaChaRiskEvent[];
  };
}

/** 供应商风险缓存条目 */
export interface SupplierRiskCacheEntry {
  supplierId: string;
  qichachaId: string;
  lastQueryAt: Date;
  knownRiskEventIds: Set<string>;
}

/** 配额状态 */
export interface QuotaStatus {
  remaining: number;
  total: number;
  isExhausted: boolean;
  resetAt: Date | null;
}

/** 适配器配置 */
export interface QiChaChaConfig {
  apiKey: string;
  apiSecret: string;
  /** 缓存过期时间（毫秒），默认 24 小时 */
  cacheTtlMs?: number;
  /** 配额告警回调 */
  onQuotaExhausted?: (status: QuotaStatus) => void;
  /** 供应商数据提供者 */
  supplierProvider?: () => Promise<Supplier[]>;
  /** 风险事件持久化回调 */
  onRiskEventsFound?: (events: CreateSupplierRiskInput[]) => Promise<void>;
}

/** 风险类型中文映射 */
const RISK_TYPE_LABELS: Record<string, string> = {
  business_abnormal: '工商异常',
  bankruptcy: '破产',
  lawsuit: '诉讼',
  administrative_penalty: '行政处罚',
};

/** 默认缓存 TTL: 24 小时 */
const DEFAULT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/** 企查查 API 配额耗尽的 HTTP 状态码 */
const QUOTA_EXHAUSTED_STATUS = 429;
/** 企查查 API 配额耗尽的业务状态码 */
const QUOTA_EXHAUSTED_CODE = 'QUOTA_EXHAUSTED';

export class QiChaChaAdapter extends HttpApiAdapter {
  readonly sourceId = 'qichacha';
  readonly sourceName = '企查查供应商风险监测';
  readonly category = 'supplier_risk' as const;
  readonly apiBaseUrl = 'https://api.qichacha.com/v4';

  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly cacheTtlMs: number;
  private readonly onQuotaExhausted?: (status: QuotaStatus) => void;
  private readonly supplierProvider?: () => Promise<Supplier[]>;
  private readonly onRiskEventsFound?: (events: CreateSupplierRiskInput[]) => Promise<void>;

  /** 本地缓存：supplierId -> 缓存条目 */
  private readonly cache: Map<string, SupplierRiskCacheEntry> = new Map();

  /** 配额是否已耗尽 */
  private quotaExhausted = false;

  constructor(config: QiChaChaConfig) {
    super({
      baseURL: 'https://api.qichacha.com/v4',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    this.apiKey = config.apiKey;
    this.apiSecret = config.apiSecret;
    this.cacheTtlMs = config.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS;
    this.onQuotaExhausted = config.onQuotaExhausted;
    this.supplierProvider = config.supplierProvider;
    this.onRiskEventsFound = config.onRiskEventsFound;
  }

  /**
   * 获取当前配额耗尽状态
   */
  isQuotaExhausted(): boolean {
    return this.quotaExhausted;
  }

  /**
   * 重置配额耗尽状态（用于下一个调度周期）
   */
  resetQuotaStatus(): void {
    this.quotaExhausted = false;
  }

  /**
   * 获取缓存大小
   */
  getCacheSize(): number {
    return this.cache.size;
  }

  /**
   * 清除过期缓存条目
   */
  cleanExpiredCache(): number {
    const now = Date.now();
    let cleaned = 0;
    for (const [key, entry] of this.cache) {
      if (now - entry.lastQueryAt.getTime() > this.cacheTtlMs) {
        this.cache.delete(key);
        cleaned++;
      }
    }
    return cleaned;
  }

  /**
   * 检查供应商是否有有效缓存
   */
  hasCachedData(supplierId: string): boolean {
    const entry = this.cache.get(supplierId);
    if (!entry) return false;
    return Date.now() - entry.lastQueryAt.getTime() <= this.cacheTtlMs;
  }

  /**
   * 获取缓存中已知的风险事件 ID
   */
  getCachedRiskEventIds(supplierId: string): Set<string> {
    return this.cache.get(supplierId)?.knownRiskEventIds ?? new Set();
  }

  async fetchData(): Promise<CrawlResult[]> {
    // 如果配额已耗尽，跳过本次查询
    if (this.quotaExhausted) {
      this.logger.warn('企查查 API 配额已耗尽，跳过本次查询，将在下一个调度周期继续');
      return [];
    }

    // 获取活跃供应商列表
    const suppliers = await this.getActiveSuppliers();
    if (suppliers.length === 0) {
      this.logger.info('无活跃供应商需要查询');
      return [];
    }

    this.logger.info(`开始查询 ${suppliers.length} 个活跃供应商的风险信息`);

    const allResults: CrawlResult[] = [];
    const allRiskInputs: CreateSupplierRiskInput[] = [];

    for (const supplier of suppliers) {
      if (this.quotaExhausted) {
        this.logger.warn(`配额耗尽，停止查询。已完成 ${allResults.length} 个供应商`);
        break;
      }

      if (!supplier.qichachaId) {
        this.logger.debug(`供应商 ${supplier.name} 无企查查 ID，跳过`);
        continue;
      }

      try {
        const { results, riskInputs } = await this.querySupplierRisk(supplier);
        allResults.push(...results);
        allRiskInputs.push(...riskInputs);
      } catch (error) {
        if (this.isQuotaError(error)) {
          this.handleQuotaExhausted();
          break;
        }
        this.logger.logError(error, {
          supplierId: supplier.id,
          supplierName: supplier.name,
        });
      }
    }

    // 持久化风险事件
    if (allRiskInputs.length > 0 && this.onRiskEventsFound) {
      try {
        await this.onRiskEventsFound(allRiskInputs);
        this.logger.info(`已持久化 ${allRiskInputs.length} 条风险事件`);
      } catch (error) {
        this.logger.logError(error, { context: '风险事件持久化失败' });
      }
    }

    this.logger.info(`企查查查询完成，共获取 ${allResults.length} 条风险数据`);
    return allResults;
  }

  /**
   * 查询单个供应商的风险信息（增量查询 + 缓存过滤）
   */
  async querySupplierRisk(supplier: Supplier): Promise<{
    results: CrawlResult[];
    riskInputs: CreateSupplierRiskInput[];
  }> {
    const cacheEntry = this.cache.get(supplier.id);
    const isCacheValid = cacheEntry && (Date.now() - cacheEntry.lastQueryAt.getTime() <= this.cacheTtlMs);

    // 如果缓存有效，不发起 API 调用
    if (isCacheValid) {
      this.logger.debug(`供应商 ${supplier.name} 缓存有效，跳过 API 查询`);
      return { results: [], riskInputs: [] };
    }

    // 构建增量查询参数
    const since = cacheEntry?.lastQueryAt ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000); // 默认查询最近 30 天

    const response = await this.callRiskApi(supplier.qichachaId!, since);

    if (!response.result?.riskEvents) {
      // 更新缓存时间戳（即使没有新事件）
      this.updateCache(supplier.id, supplier.qichachaId!, []);
      return { results: [], riskInputs: [] };
    }

    // 过滤已知事件（增量）
    const knownIds = cacheEntry?.knownRiskEventIds ?? new Set<string>();
    const newEvents = response.result.riskEvents.filter(
      (event) => !knownIds.has(event.id),
    );

    if (newEvents.length === 0) {
      this.updateCache(supplier.id, supplier.qichachaId!, []);
      return { results: [], riskInputs: [] };
    }

    this.logger.info(
      `供应商 ${supplier.name} 发现 ${newEvents.length} 条新增风险事件`,
    );

    // 更新缓存
    this.updateCache(supplier.id, supplier.qichachaId!, newEvents);

    // 转换为 CrawlResult
    const results = newEvents.map((event) => this.toCrawlResult(supplier, event));

    // 转换为 SupplierRisk 输入（关联供应商）
    const riskInputs = newEvents.map((event) => this.toSupplierRiskInput(supplier.id, event));

    return { results, riskInputs };
  }

  /**
   * 调用企查查风险 API
   */
  private async callRiskApi(
    qichachaId: string,
    since: Date,
  ): Promise<QiChaChaApiResponse> {
    const response = await this.httpClient.get(
      `${this.apiBaseUrl}/enterprise/risk`,
      {
        params: {
          key: this.apiKey,
          enterpriseId: qichachaId,
          since: since.toISOString().split('T')[0],
          riskTypes: 'business_abnormal,bankruptcy,lawsuit,administrative_penalty',
        },
        headers: this.buildAuthHeaders(),
      },
    );

    // 检查业务层配额耗尽
    if (response.data?.status === QUOTA_EXHAUSTED_CODE) {
      throw new QuotaExhaustedError('企查查 API 配额已耗尽');
    }

    return response.data as QiChaChaApiResponse;
  }

  /**
   * 构建认证请求头
   */
  private buildAuthHeaders(): Record<string, string> {
    const timestamp = Math.floor(Date.now() / 1000).toString();
    return {
      'Token': this.apiKey,
      'Timespan': timestamp,
      'Secret': this.apiSecret,
    };
  }

  /**
   * 更新本地缓存
   */
  private updateCache(
    supplierId: string,
    qichachaId: string,
    newEvents: QiChaChaRiskEvent[],
  ): void {
    const existing = this.cache.get(supplierId);
    const knownIds = existing?.knownRiskEventIds ?? new Set<string>();

    for (const event of newEvents) {
      knownIds.add(event.id);
    }

    this.cache.set(supplierId, {
      supplierId,
      qichachaId,
      lastQueryAt: new Date(),
      knownRiskEventIds: knownIds,
    });
  }

  /**
   * 将风险事件转换为 CrawlResult
   */
  private toCrawlResult(supplier: Supplier, event: QiChaChaRiskEvent): CrawlResult {
    const riskTypeLabel = RISK_TYPE_LABELS[event.riskType] ?? event.riskType;

    return {
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify({
        supplierId: supplier.id,
        supplierName: supplier.name,
        qichachaId: supplier.qichachaId,
        riskEventId: event.id,
        riskType: event.riskType,
        riskTypeLabel,
        title: event.title,
        description: event.description,
        severity: event.severity,
        eventDate: event.eventDate,
        source: event.source,
      }),
      url: `https://www.qichacha.com/firm_${supplier.qichachaId}.html`,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        supplierId: supplier.id,
        supplierName: supplier.name,
        riskType: event.riskType,
        riskTypeLabel,
        severity: event.severity,
        eventDate: event.eventDate,
      },
    };
  }

  /**
   * 将风险事件转换为 SupplierRisk 创建输入（关联供应商记录）
   */
  private toSupplierRiskInput(
    supplierId: string,
    event: QiChaChaRiskEvent,
  ): CreateSupplierRiskInput {
    const riskTypeLabel = RISK_TYPE_LABELS[event.riskType] ?? event.riskType;

    return {
      supplierId,
      riskType: riskTypeLabel,
      description: `${event.title}: ${event.description}`,
      severity: event.severity,
      source: event.source || '企查查',
      eventDate: event.eventDate ? new Date(event.eventDate) : undefined,
    };
  }

  /**
   * 检查错误是否为配额耗尽
   */
  private isQuotaError(error: unknown): boolean {
    if (error instanceof QuotaExhaustedError) return true;

    // 检查 HTTP 429 状态码
    if (
      typeof error === 'object' &&
      error !== null &&
      'response' in error
    ) {
      const axiosError = error as { response?: { status?: number } };
      return axiosError.response?.status === QUOTA_EXHAUSTED_STATUS;
    }

    return false;
  }

  /**
   * 处理配额耗尽
   */
  private handleQuotaExhausted(): void {
    this.quotaExhausted = true;

    const status: QuotaStatus = {
      remaining: 0,
      total: 0,
      isExhausted: true,
      resetAt: null,
    };

    this.logger.warn('企查查 API 配额耗尽，已暂停查询', {
      quotaStatus: status,
    });

    if (this.onQuotaExhausted) {
      this.onQuotaExhausted(status);
    }
  }

  /**
   * 获取活跃供应商列表
   */
  private async getActiveSuppliers(): Promise<Supplier[]> {
    if (this.supplierProvider) {
      return this.supplierProvider();
    }
    return [];
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.httpClient.get(
        `${this.apiBaseUrl}/health`,
        {
          headers: this.buildAuthHeaders(),
          timeout: 10000,
        },
      );
      return response.status >= 200 && response.status < 400;
    } catch {
      return false;
    }
  }
}

/**
 * 配额耗尽错误
 */
export class QuotaExhaustedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'QuotaExhaustedError';
  }
}
