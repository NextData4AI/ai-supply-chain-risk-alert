/**
 * TiPcnAdapter - TI (Texas Instruments) PCN/EOL/LTB 适配器
 *
 * 通过无头浏览器爬取 TI 官网的产品变更通知页面，
 * 提取 PCN、EOL、LTB 通知信息。
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';

export interface TiPcnNotice {
  pcnNumber: string;
  title: string;
  type: string;       // PCN | EOL | LTB
  date: string;
  affectedParts: string[];
  description: string;
  url: string;
}

export class TiPcnAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'ti-pcn';
  readonly sourceName = 'TI Product Change Notifications';
  readonly category = 'component_pcn' as const;
  readonly targetUrl = 'https://www.ti.com/product-lifecycle/pcn.html';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting TI PCN/EOL/LTB notices', { url: this.targetUrl });

    const notices = await page.evaluate(() => {
      const rows = document.querySelectorAll('table.pcn-table tbody tr, .pcn-list .pcn-item');
      const results: Array<{
        pcnNumber: string;
        title: string;
        type: string;
        date: string;
        affectedParts: string[];
        description: string;
        url: string;
      }> = [];

      rows.forEach((row) => {
        const cells = row.querySelectorAll('td');
        if (cells.length >= 3) {
          const pcnLink = row.querySelector('a');
          const pcnNumber = cells[0]?.textContent?.trim() ?? '';
          const title = cells[1]?.textContent?.trim() ?? '';
          const date = cells[2]?.textContent?.trim() ?? '';
          const typeText = (cells[3]?.textContent?.trim() ?? title).toUpperCase();

          let type = 'PCN';
          if (typeText.includes('EOL') || typeText.includes('END OF LIFE')) {
            type = 'EOL';
          } else if (typeText.includes('LTB') || typeText.includes('LAST TIME BUY')) {
            type = 'LTB';
          }

          const affectedPartsText = cells[4]?.textContent?.trim() ?? '';
          const affectedParts = affectedPartsText
            ? affectedPartsText.split(/[,;\n]/).map(p => p.trim()).filter(Boolean)
            : [];

          results.push({
            pcnNumber,
            title: title || `TI ${type} Notice - ${pcnNumber}`,
            type,
            date,
            affectedParts,
            description: row.textContent?.trim() ?? '',
            url: pcnLink?.href ?? '',
          });
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${notices.length} TI PCN notices`);

    return notices.map((notice) => ({
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(notice),
      url: notice.url || this.targetUrl,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        pcnNumber: notice.pcnNumber,
        type: notice.type,
        date: notice.date,
        affectedParts: notice.affectedParts,
      },
    }));
  }
}
