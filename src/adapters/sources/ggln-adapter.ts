/**
 * GglnAdapter - GGLN (高工锂电网) 电芯工厂动态适配器
 *
 * 通过无头浏览器爬取高工锂电网的电芯工厂新闻/动态信息，
 * 提取新闻标题、日期、内容和相关企业。
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';

export interface GglnNewsEntry {
  title: string;
  date: string;
  content: string;
  relatedCompanies: string[];
  url: string;
}

export class GglnAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'ggln';
  readonly sourceName = 'GGLN Battery Cell Factory News';
  readonly category = 'battery_material' as const;
  readonly targetUrl = 'https://www.gg-lb.com/news';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting GGLN battery cell factory news', { url: this.targetUrl });

    const entries: GglnNewsEntry[] = await page.evaluate(() => {
      const articles = document.querySelectorAll(
        'article, .news-item, .news-list li, .article-item, .list-item'
      );
      const results: Array<{
        title: string;
        date: string;
        content: string;
        relatedCompanies: string[];
        url: string;
      }> = [];

      // Known battery cell manufacturers for company extraction
      const knownCompanies = [
        'CATL', '宁德时代', '比亚迪', 'BYD', '亿纬锂能', 'EVE',
        '国轩高科', '中创新航', 'CALB', '欣旺达', '蜂巢能源',
        '瑞浦兰钧', '海辰储能', '远景动力', 'AESC', '孚能科技',
        'LG', '三星SDI', 'Samsung SDI', 'SK', 'Panasonic', '松下',
      ];

      articles.forEach((article) => {
        const titleEl = article.querySelector('h2, h3, .title, a.title, .news-title');
        const dateEl = article.querySelector('time, .date, .time, .publish-time, span.date');
        const contentEl = article.querySelector('p, .summary, .desc, .content, .abstract');
        const linkEl = article.querySelector('a[href]');

        const title = titleEl?.textContent?.trim() ?? '';
        const date = dateEl?.textContent?.trim() ?? '';
        const content = contentEl?.textContent?.trim() ?? '';
        const url = (linkEl as any)?.href ?? '';

        if (title) {
          // Extract related companies from title and content
          const fullText = `${title} ${content}`;
          const relatedCompanies = knownCompanies.filter(
            (company) => fullText.includes(company)
          );

          results.push({ title, date, content, relatedCompanies, url });
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${entries.length} GGLN news entries`);

    return entries.map((entry) => ({
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(entry),
      url: entry.url || this.targetUrl,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        title: entry.title,
        date: entry.date,
        relatedCompanies: entry.relatedCompanies,
      },
    }));
  }
}
