/**
 * InfineonAdapter - Infineon 产品变更通知适配器
 *
 * 通过无头浏览器爬取 Infineon 官网的变更管理页面，
 * 提取产品变更通知（PCN）信息。
 */

import type { Page } from 'playwright';
import type { CrawlResult } from '../types.js';
import { HeadlessBrowserAdapter } from '../base/headless-browser-adapter.js';

export interface InfineonNotice {
  noticeId: string;
  title: string;
  type: string;
  date: string;
  affectedProducts: string[];
  description: string;
  url: string;
}

export class InfineonAdapter extends HeadlessBrowserAdapter {
  readonly sourceId = 'infineon-pcn';
  readonly sourceName = 'Infineon Product Change Notifications';
  readonly category = 'component_pcn' as const;
  readonly targetUrl = 'https://www.infineon.com/cms/en/product/change-notifications/';

  async extractData(page: Page): Promise<CrawlResult[]> {
    this.logger.info('Extracting Infineon change notifications', { url: this.targetUrl });

    const notices = await page.evaluate(() => {
      const items = document.querySelectorAll(
        '.product-change-notification-list .item, table.pcn-table tbody tr, .notification-entry',
      );
      const results: Array<{
        noticeId: string;
        title: string;
        type: string;
        date: string;
        affectedProducts: string[];
        description: string;
        url: string;
      }> = [];

      items.forEach((item) => {
        const link = item.querySelector('a');
        const cells = item.querySelectorAll('td');

        let noticeId = '';
        let title = '';
        let date = '';
        let description = '';

        if (cells.length >= 3) {
          noticeId = cells[0]?.textContent?.trim() ?? '';
          title = cells[1]?.textContent?.trim() ?? '';
          date = cells[2]?.textContent?.trim() ?? '';
          description = item.textContent?.trim() ?? '';
        } else {
          const titleEl = item.querySelector('.title, h3, h4');
          const dateEl = item.querySelector('.date, time, .notification-date');
          const idEl = item.querySelector('.id, .notice-id, .pcn-number');

          noticeId = idEl?.textContent?.trim() ?? '';
          title = titleEl?.textContent?.trim() ?? link?.textContent?.trim() ?? '';
          date = dateEl?.textContent?.trim() ?? '';
          description = item.textContent?.trim() ?? '';
        }

        const typeText = (title + ' ' + description).toUpperCase();
        let type = 'PCN';
        if (typeText.includes('EOL') || typeText.includes('END OF LIFE')) {
          type = 'EOL';
        } else if (typeText.includes('LTB') || typeText.includes('LAST TIME BUY')) {
          type = 'LTB';
        } else if (typeText.includes('DISCONTINU')) {
          type = 'EOL';
        }

        const productsEl = item.querySelector('.affected-products, .products');
        const affectedProducts = productsEl
          ? productsEl.textContent?.trim().split(/[,;\n]/).map(p => p.trim()).filter(Boolean) ?? []
          : [];

        if (title || noticeId) {
          results.push({
            noticeId,
            title: title || `Infineon ${type} Notice - ${noticeId}`,
            type,
            date,
            affectedProducts,
            description,
            url: link?.href ?? '',
          });
        }
      });

      return results;
    });

    this.logger.info(`Extracted ${notices.length} Infineon change notifications`);

    return notices.map((notice) => ({
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(notice),
      url: notice.url || this.targetUrl,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        noticeId: notice.noticeId,
        type: notice.type,
        date: notice.date,
        affectedProducts: notice.affectedProducts,
      },
    }));
  }
}
