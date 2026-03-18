/**
 * 数据采集层共享类型定义
 */

export type Category =
  | 'component_pcn' | 'component_leadtime' | 'component_price'
  | 'battery_material' | 'commodity' | 'compliance'
  | 'supplier_risk' | 'competitor' | 'logistics' | 'disaster';

export interface CrawlResult {
  sourceId: string;
  sourceName: string;
  rawContent: string;
  url: string;
  crawledAt: Date;
  category: Category;
  metadata: Record<string, unknown>;
}

export interface DataSourceAdapter {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly category: Category;
  crawl(): Promise<CrawlResult[]>;
  healthCheck(): Promise<boolean>;
}

export interface AdapterStatus {
  sourceId: string;
  sourceName: string;
  category: Category;
  isHealthy: boolean;
  lastCrawlAt: Date | null;
  lastError: string | null;
}

export interface CrawlSummary {
  totalSources: number;
  successCount: number;
  failureCount: number;
  results: CrawlResult[];
  errors: Array<{ sourceId: string; error: string }>;
  startedAt: Date;
  completedAt: Date;
}
