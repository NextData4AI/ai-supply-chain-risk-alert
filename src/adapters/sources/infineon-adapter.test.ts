import { describe, it, expect, vi, beforeEach } from 'vitest';
import { InfineonAdapter } from './infineon-adapter.js';

/**
 * Mock page.evaluate to simulate browser DOM extraction.
 */
function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('InfineonAdapter', () => {
  let adapter: InfineonAdapter;

  beforeEach(() => {
    adapter = new InfineonAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('infineon-pcn');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('Infineon Product Change Notifications');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('component_pcn');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.infineon.com/cms/en/product/change-notifications/');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no notices found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse change notifications into CrawlResult array', async () => {
      const mockNotices = [
        {
          noticeId: 'IFX-PCN-2024-001',
          title: 'Package Change for IRS2092',
          type: 'PCN',
          date: '2024-02-10',
          affectedProducts: ['IRS2092STRPBF', 'IRS2092S'],
          description: 'Package change notification for IRS2092 series',
          url: 'https://www.infineon.com/pcn/IFX-PCN-2024-001',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('infineon-pcn');
      expect(results[0].sourceName).toBe('Infineon Product Change Notifications');
      expect(results[0].category).toBe('component_pcn');
      expect(results[0].url).toBe('https://www.infineon.com/pcn/IFX-PCN-2024-001');
      expect(results[0].crawledAt).toBeInstanceOf(Date);

      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.noticeId).toBe('IFX-PCN-2024-001');
      expect(parsed.type).toBe('PCN');
      expect(parsed.affectedProducts).toEqual(['IRS2092STRPBF', 'IRS2092S']);
    });

    it('should handle EOL notices', async () => {
      const mockNotices = [
        {
          noticeId: 'IFX-EOL-2024-005',
          title: 'End of Life for IRFZ44N',
          type: 'EOL',
          date: '2024-04-01',
          affectedProducts: ['IRFZ44NPBF'],
          description: 'End of life notice',
          url: 'https://www.infineon.com/pcn/IFX-EOL-2024-005',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.type).toBe('EOL');
    });

    it('should handle multiple notices', async () => {
      const mockNotices = [
        {
          noticeId: 'PCN-001',
          title: 'Notice 1',
          type: 'PCN',
          date: '2024-01-01',
          affectedProducts: [],
          description: 'First',
          url: '',
        },
        {
          noticeId: 'PCN-002',
          title: 'Notice 2',
          type: 'LTB',
          date: '2024-01-02',
          affectedProducts: ['PART-A'],
          description: 'Second',
          url: 'https://www.infineon.com/pcn/PCN-002',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(2);
      // empty url falls back to targetUrl
      expect(results[0].url).toBe(adapter.targetUrl);
      expect(results[1].url).toBe('https://www.infineon.com/pcn/PCN-002');
    });

    it('should include metadata with noticeId, type, date, and affectedProducts', async () => {
      const mockNotices = [
        {
          noticeId: 'IFX-200',
          title: 'Test Notice',
          type: 'PCN',
          date: '2024-07-20',
          affectedProducts: ['PROD-A', 'PROD-B'],
          description: 'Test',
          url: 'https://example.com',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata).toEqual({
        noticeId: 'IFX-200',
        type: 'PCN',
        date: '2024-07-20',
        affectedProducts: ['PROD-A', 'PROD-B'],
      });
    });
  });
});
