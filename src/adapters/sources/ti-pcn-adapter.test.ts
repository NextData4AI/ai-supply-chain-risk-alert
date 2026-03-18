import { describe, it, expect, vi, beforeEach } from 'vitest';
import { TiPcnAdapter } from './ti-pcn-adapter.js';
import type { CrawlResult } from '../types.js';

/**
 * Mock page.evaluate to simulate browser DOM extraction.
 */
function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('TiPcnAdapter', () => {
  let adapter: TiPcnAdapter;

  beforeEach(() => {
    adapter = new TiPcnAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('ti-pcn');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('TI Product Change Notifications');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('component_pcn');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.ti.com/product-lifecycle/pcn.html');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no notices found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse PCN notices into CrawlResult array', async () => {
      const mockNotices = [
        {
          pcnNumber: 'PCN-2024-001',
          title: 'Package Change for TPS54302',
          type: 'PCN',
          date: '2024-01-15',
          affectedParts: ['TPS54302DDCR', 'TPS54302DDCT'],
          description: 'Package change notification for TPS54302 series',
          url: 'https://www.ti.com/pcn/PCN-2024-001',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('ti-pcn');
      expect(results[0].sourceName).toBe('TI Product Change Notifications');
      expect(results[0].category).toBe('component_pcn');
      expect(results[0].url).toBe('https://www.ti.com/pcn/PCN-2024-001');
      expect(results[0].crawledAt).toBeInstanceOf(Date);

      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.pcnNumber).toBe('PCN-2024-001');
      expect(parsed.type).toBe('PCN');
      expect(parsed.affectedParts).toEqual(['TPS54302DDCR', 'TPS54302DDCT']);
    });

    it('should handle EOL notices', async () => {
      const mockNotices = [
        {
          pcnNumber: 'EOL-2024-010',
          title: 'End of Life for LM317',
          type: 'EOL',
          date: '2024-03-01',
          affectedParts: ['LM317T'],
          description: 'End of life notice',
          url: 'https://www.ti.com/pcn/EOL-2024-010',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.type).toBe('EOL');
    });

    it('should handle LTB notices', async () => {
      const mockNotices = [
        {
          pcnNumber: 'LTB-2024-005',
          title: 'Last Time Buy for SN74HC595',
          type: 'LTB',
          date: '2024-02-20',
          affectedParts: ['SN74HC595N'],
          description: 'Last time buy notice',
          url: 'https://www.ti.com/pcn/LTB-2024-005',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.type).toBe('LTB');
    });

    it('should handle multiple notices', async () => {
      const mockNotices = [
        {
          pcnNumber: 'PCN-001',
          title: 'Notice 1',
          type: 'PCN',
          date: '2024-01-01',
          affectedParts: [],
          description: 'First notice',
          url: '',
        },
        {
          pcnNumber: 'EOL-002',
          title: 'Notice 2',
          type: 'EOL',
          date: '2024-01-02',
          affectedParts: ['PART-A'],
          description: 'Second notice',
          url: 'https://www.ti.com/pcn/EOL-002',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(2);
      expect(results[0].url).toBe(adapter.targetUrl); // empty url falls back to targetUrl
      expect(results[1].url).toBe('https://www.ti.com/pcn/EOL-002');
    });

    it('should include metadata with pcnNumber, type, date, and affectedParts', async () => {
      const mockNotices = [
        {
          pcnNumber: 'PCN-100',
          title: 'Test',
          type: 'PCN',
          date: '2024-06-15',
          affectedParts: ['PART-X', 'PART-Y'],
          description: 'Test notice',
          url: 'https://example.com',
        },
      ];

      const page = createMockPage(mockNotices);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata).toEqual({
        pcnNumber: 'PCN-100',
        type: 'PCN',
        date: '2024-06-15',
        affectedParts: ['PART-X', 'PART-Y'],
      });
    });
  });
});
