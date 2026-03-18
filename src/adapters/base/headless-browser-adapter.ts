/**
 * HeadlessBrowserAdapter - 无头浏览器适配器抽象基类
 *
 * 基于 Playwright 实现，提供浏览器生命周期管理和通用爬取流程。
 * 具体适配器只需实现 extractData() 方法。
 */

import type { Browser, Page } from 'playwright';
import type { CrawlResult, Category, DataSourceAdapter } from '../types.js';
import { createLogger } from '../../utils/logger.js';

export abstract class HeadlessBrowserAdapter implements DataSourceAdapter {
  abstract readonly sourceId: string;
  abstract readonly sourceName: string;
  abstract readonly category: Category;
  abstract readonly targetUrl: string;

  protected browser: Browser | null = null;
  protected readonly logger = createLogger('HeadlessBrowserAdapter');

  /**
   * 从页面中提取数据，由子类实现。
   */
  abstract extractData(page: Page): Promise<CrawlResult[]>;

  /**
   * 启动浏览器 → 导航到目标页 → 提取数据 → 关闭浏览器
   */
  async crawl(): Promise<CrawlResult[]> {
    try {
      const { chromium } = await import('playwright');
      this.browser = await chromium.launch({ headless: true });
      const page = await this.browser.newPage();
      await page.goto(this.targetUrl, { waitUntil: 'networkidle' });
      const results = await this.extractData(page);
      return results;
    } finally {
      if (this.browser) {
        await this.browser.close();
        this.browser = null;
      }
    }
  }

  /**
   * 健康检查：尝试访问目标 URL 并验证响应状态。
   */
  async healthCheck(): Promise<boolean> {
    try {
      const { chromium } = await import('playwright');
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        const response = await page.goto(this.targetUrl, { waitUntil: 'domcontentloaded', timeout: 10000 });
        return response !== null && response.ok();
      } finally {
        await browser.close();
      }
    } catch {
      return false;
    }
  }
}
