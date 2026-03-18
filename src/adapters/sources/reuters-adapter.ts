/**
 * ReutersAdapter - 路透社 LME 金属价格适配器
 *
 * 通过无头浏览器爬取路透社贸易版块的 LME 金属价格数据，
 * 提取金属名称、价格、单位、日期和变化幅度。
 * 价格数据通过 metadata.material 字段支持与 MATERIAL 表关联。
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';

export interface LmeMetalPriceEntry {
  metal: string;
  price: number;
  unit: string;
  date: string;
  change: number | null;
}

export class ReutersAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'reuters-lme';
  readonly sourceName = 'Reuters LME Metal Prices';
  readonly category = 'commodity' as const;
  readonly targetUrl = 'https://www.reuters.com/markets/commodities';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting Reuters LME metal prices', { url: this.targetUrl });

    const entries: LmeMetalPriceEntry[] = await page.evaluate(() => {
      const rows = document.querySelectorAll(
        'table.metals-table tbody tr, .commodity-table tbody tr, .data-table tbody tr, table tbody tr'
      );
      const results: Array<{
        metal: string;
        price: number;
        unit: string;
        date: string;
        change: number | null;
      }> = [];

      const lmeMetals = ['copper', 'aluminum', 'aluminium', 'nickel', 'zinc', 'lead', 'tin', 'cobalt'];

      rows.forEach((row) => {
        const cells = row.querySelectorAll('td');
        if (cells.length >= 3) {
          const metalText = cells[0]?.textContent?.trim().toLowerCase() ?? '';
          const priceText = cells[1]?.textContent?.trim() ?? '';
          const changeText = cells[2]?.textContent?.trim() ?? '';
          const dateText = cells[3]?.textContent?.trim() ?? '';

          const isLmeMetal = lmeMetals.some((m) => metalText.includes(m));
          if (!isLmeMetal) return;

          const priceMatch = priceText.match(/[\d,.]+/);
          const price = priceMatch ? parseFloat(priceMatch[0].replace(/,/g, '')) : 0;

          let change: number | null = null;
          const changeMatch = changeText.match(/([+-]?\d+\.?\d*)/);
          if (changeMatch) {
            change = parseFloat(changeMatch[1]);
          }

          if (price > 0) {
            results.push({
              metal: cells[0]?.textContent?.trim() ?? '',
              price,
              unit: 'USD/MT',
              date: dateText || new Date().toISOString().split('T')[0],
              change,
            });
          }
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${entries.length} Reuters LME price entries`);

    return entries.map((entry) => ({
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(entry),
      url: this.targetUrl,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        material: entry.metal,
        price: entry.price,
        unit: entry.unit,
        date: entry.date,
        change: entry.change,
      },
    }));
  }
}
