/**
 * SmmPriceAdapter - SMM (上海有色金属网) 材料价格适配器
 *
 * 通过无头浏览器爬取 SMM 官网的碳酸锂等关键电池材料价格数据，
 * 提取价格数值、单位、日期和变化幅度。
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';

export interface SmmPriceEntry {
  material: string;
  price: number;
  unit: string;
  date: string;
  changePercent: number | null;
  priceRange: string;
}

export class SmmPriceAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'smm-price';
  readonly sourceName = 'SMM Battery Material Prices';
  readonly category = 'battery_material' as const;
  readonly targetUrl = 'https://www.smm.cn/lithium';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting SMM battery material prices', { url: this.targetUrl });

    const entries: SmmPriceEntry[] = await page.evaluate(() => {
      const rows = document.querySelectorAll(
        'table.price-table tbody tr, .price-list .price-item, .quotation-table tbody tr'
      );
      const results: Array<{
        material: string;
        price: number;
        unit: string;
        date: string;
        changePercent: number | null;
        priceRange: string;
      }> = [];

      rows.forEach((row) => {
        const cells = row.querySelectorAll('td');
        if (cells.length >= 3) {
          const material = cells[0]?.textContent?.trim() ?? '';
          const priceText = cells[1]?.textContent?.trim() ?? '';
          const unitText = cells[2]?.textContent?.trim() ?? '元/吨';
          const dateText = cells[3]?.textContent?.trim() ?? '';
          const changeText = cells[4]?.textContent?.trim() ?? '';

          // Parse price: handle ranges like "80000-82000" by taking the average
          const priceNumbers = priceText.match(/[\d,.]+/g);
          let price = 0;
          if (priceNumbers && priceNumbers.length > 0) {
            const nums = priceNumbers.map((n: string) => parseFloat(n.replace(/,/g, '')));
            price = nums.reduce((a: number, b: number) => a + b, 0) / nums.length;
          }

          // Parse change percentage
          let changePercent: number | null = null;
          const changeMatch = changeText.match(/([+-]?\d+\.?\d*)%?/);
          if (changeMatch) {
            changePercent = parseFloat(changeMatch[1]);
          }

          if (material && price > 0) {
            results.push({
              material,
              price,
              unit: unitText || '元/吨',
              date: dateText,
              changePercent,
              priceRange: priceText,
            });
          }
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${entries.length} SMM price entries`);

    return entries.map((entry) => ({
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(entry),
      url: this.targetUrl,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        material: entry.material,
        price: entry.price,
        unit: entry.unit,
        date: entry.date,
        changePercent: entry.changePercent,
        priceRange: entry.priceRange,
      },
    }));
  }
}
