/**
 * FreightWavesAdapter - FreightWaves 集装箱运价指数适配器
 *
 * 通过无头浏览器爬取 FreightWaves SONAR 平台的集装箱运价指数数据，
 * 提取航线、运价、单位、日期和变化幅度。
 * 运价数据通过 metadata.material 字段支持与 MATERIAL 表关联。
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';

export interface FreightRateEntry {
  route: string;
  rate: number;
  unit: string;
  date: string;
  change: number | null;
}

export class FreightWavesAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'freightwaves';
  readonly sourceName = 'FreightWaves Container Freight Rates';
  readonly category = 'logistics' as const;
  readonly targetUrl = 'https://www.freightwaves.com/sonar';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting FreightWaves container freight rates', { url: this.targetUrl });

    const entries: FreightRateEntry[] = await page.evaluate(() => {
      const rows = document.querySelectorAll(
        'table.freight-table tbody tr, .rate-table tbody tr, .sonar-table tbody tr, table tbody tr'
      );
      const results: Array<{
        route: string;
        rate: number;
        unit: string;
        date: string;
        change: number | null;
      }> = [];

      rows.forEach((row) => {
        const cells = row.querySelectorAll('td');
        if (cells.length >= 3) {
          const routeText = cells[0]?.textContent?.trim() ?? '';
          const rateText = cells[1]?.textContent?.trim() ?? '';
          const changeText = cells[2]?.textContent?.trim() ?? '';
          const dateText = cells[3]?.textContent?.trim() ?? '';

          const rateMatch = rateText.match(/[\d,.]+/);
          const rate = rateMatch ? parseFloat(rateMatch[0].replace(/,/g, '')) : 0;

          let change: number | null = null;
          const changeMatch = changeText.match(/([+-]?\d+\.?\d*)/);
          if (changeMatch) {
            change = parseFloat(changeMatch[1]);
          }

          if (routeText && rate > 0) {
            results.push({
              route: routeText,
              rate,
              unit: 'USD/FEU',
              date: dateText || new Date().toISOString().split('T')[0],
              change,
            });
          }
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${entries.length} FreightWaves freight rate entries`);

    return entries.map((entry) => ({
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(entry),
      url: this.targetUrl,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        material: entry.route,
        route: entry.route,
        rate: entry.rate,
        unit: entry.unit,
        date: entry.date,
        change: entry.change,
      },
    }));
  }
}
