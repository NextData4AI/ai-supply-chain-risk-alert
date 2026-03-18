/**
 * CbpUflpaAdapter - CBP UFLPA 执法统计适配器
 *
 * 通过无头浏览器爬取 CBP 官网的 UFLPA 执法统计数据，
 * 提取执法行动、扣押统计、实体清单更新等信息。
 * 使用合规优先级分类器对数据进行优先级标记。
 *
 * Validates: Requirements 4.1, 4.3
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';
import { classifyCompliancePriority } from '../compliance-priority-classifier.js';

export interface UflpaEnforcementEntry {
  title: string;
  date: string;
  description: string;
  category: string;
  url: string;
}

export class CbpUflpaAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'cbp-uflpa';
  readonly sourceName = 'CBP UFLPA Enforcement Statistics';
  readonly category = 'compliance' as const;
  readonly targetUrl = 'https://www.cbp.gov/trade/forced-labor/UFLPA';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting CBP UFLPA enforcement data', { url: this.targetUrl });

    const entries: UflpaEnforcementEntry[] = await page.evaluate(() => {
      const results: Array<{
        title: string;
        date: string;
        description: string;
        category: string;
        url: string;
      }> = [];

      // Try multiple selectors for CBP content structure
      const items = document.querySelectorAll(
        '.view-content .views-row, .field-content, article.node, .uflpa-entry, table tbody tr'
      );

      items.forEach((item) => {
        const titleEl = item.querySelector('h3 a, h2 a, .views-field-title a, td:first-child a, a');
        const dateEl = item.querySelector('.date-display-single, .views-field-created, time, td:nth-child(2)');
        const descEl = item.querySelector('.field-content p, .views-field-body, td:nth-child(3), p');

        const title = titleEl?.textContent?.trim() ?? item.querySelector('h3, h2, td:first-child')?.textContent?.trim() ?? '';
        const date = dateEl?.textContent?.trim() ?? '';
        const description = descEl?.textContent?.trim() ?? item.textContent?.trim() ?? '';
        const url = (titleEl as HTMLAnchorElement)?.href ?? '';

        if (title) {
          let category = 'enforcement';
          const text = (title + ' ' + description).toLowerCase();
          if (text.includes('entity list') || text.includes('实体清单')) {
            category = 'entity_list_update';
          } else if (text.includes('statistic') || text.includes('统计')) {
            category = 'statistics';
          } else if (text.includes('guidance') || text.includes('指南')) {
            category = 'guidance';
          }

          results.push({ title, date, description, category, url });
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${entries.length} CBP UFLPA entries`);

    return entries.map((entry) => {
      const fullContent = `${entry.title} ${entry.description}`;
      const classification = classifyCompliancePriority(fullContent);

      return {
        sourceId: this.sourceId,
        sourceName: this.sourceName,
        rawContent: JSON.stringify(entry),
        url: entry.url || this.targetUrl,
        crawledAt: new Date(),
        category: this.category,
        metadata: {
          title: entry.title,
          date: entry.date,
          enforcementCategory: entry.category,
          priority: classification.priority,
          matchedKeywords: classification.matchedKeywords,
        },
      };
    });
  }
}
