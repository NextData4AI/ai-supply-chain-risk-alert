/**
 * HttpApiAdapter - HTTP API 适配器抽象基类
 *
 * 基于 Axios 实现，提供 HTTP 客户端管理和通用请求流程。
 * 具体适配器只需实现 fetchData() 方法。
 */

import axios, { type AxiosInstance } from 'axios';
import type { CrawlResult, Category, DataSourceAdapter } from '../types.js';
import { createLogger } from '../../utils/logger.js';

export abstract class HttpApiAdapter implements DataSourceAdapter {
  abstract readonly sourceId: string;
  abstract readonly sourceName: string;
  abstract readonly category: Category;
  abstract readonly apiBaseUrl: string;

  protected readonly httpClient: AxiosInstance;
  protected readonly logger = createLogger('HttpApiAdapter');

  constructor(axiosConfig?: Record<string, unknown>) {
    this.httpClient = axios.create({
      timeout: 30000,
      ...axiosConfig,
    });
  }

  /**
   * 从 API 获取数据，由子类实现。
   */
  abstract fetchData(): Promise<CrawlResult[]>;

  /**
   * 通过 fetchData() 获取数据。
   */
  async crawl(): Promise<CrawlResult[]> {
    return this.fetchData();
  }

  /**
   * 健康检查：尝试 HEAD 请求 API base URL。
   */
  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.httpClient.head(this.apiBaseUrl, { timeout: 10000 });
      return response.status >= 200 && response.status < 400;
    } catch {
      return false;
    }
  }
}
