import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CbpUflpaAdapter } from './cbp-uflpa-adapter.js';

function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('CbpUflpaAdapter', () => {
  let adapter: CbpUflpaAdapter;

  beforeEach(() => {
    adapter = new CbpUflpaAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('cbp-uflpa');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('CBP UFLPA Enforcement Statistics');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('compliance');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.cbp.gov/trade/forced-labor/UFLPA');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no entries found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse UFLPA enforcement entries into CrawlResult array', async () => {
      const mockEntries = [
        {
          title: 'UFLPA Enforcement Update Q2 2024',
          date: '2024-06-15',
          description: 'CBP detained 500 shipments under UFLPA in Q2 2024',
          category: 'enforcement',
          url: 'https://www.cbp.gov/trade/forced-labor/UFLPA/update-q2',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('cbp-uflpa');
      expect(results[0].sourceName).toBe('CBP UFLPA Enforcement Statistics');
      expect(results[0].category).toBe('compliance');
      expect(results[0].crawledAt).toBeInstanceOf(Date);
      expect(results[0].url).toBe('https://www.cbp.gov/trade/forced-labor/UFLPA/update-q2');
    });

    it('should classify content with supply chain keywords as high priority', async () => {
      const mockEntries = [
        {
          title: 'UFLPA: Battery and lithium imports detained',
          date: '2024-06-15',
          description: 'CBP detained battery shipments under UFLPA enforcement',
          category: 'enforcement',
          url: '',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].metadata.priority).toBe('high');
      expect(results[0].metadata.matchedKeywords).toContain('battery');
    });

    it('should classify unrelated content as normal priority', async () => {
      const mockEntries = [
        {
          title: 'UFLPA: Cotton textile imports review',
          date: '2024-06-15',
          description: 'CBP reviewed cotton textile imports from Xinjiang region',
          category: 'enforcement',
          url: '',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].metadata.priority).toBe('normal');
      expect(results[0].metadata.matchedKeywords).toEqual([]);
    });

    it('should use targetUrl as fallback when entry url is empty', async () => {
      const mockEntries = [
        {
          title: 'UFLPA Update',
          date: '2024-06-15',
          description: 'General update',
          category: 'enforcement',
          url: '',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].url).toBe('https://www.cbp.gov/trade/forced-labor/UFLPA');
    });

    it('should include enforcement category in metadata', async () => {
      const mockEntries = [
        {
          title: 'Entity List Update',
          date: '2024-06-15',
          description: 'New entities added to UFLPA entity list',
          category: 'entity_list_update',
          url: '',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata.enforcementCategory).toBe('entity_list_update');
      expect(results[0].metadata.title).toBe('Entity List Update');
      expect(results[0].metadata.date).toBe('2024-06-15');
    });

    it('should handle multiple entries', async () => {
      const mockEntries = [
        {
          title: 'UFLPA Enforcement Action 1',
          date: '2024-06-15',
          description: 'Battery imports detained',
          category: 'enforcement',
          url: 'https://example.com/1',
        },
        {
          title: 'UFLPA Guidance Update',
          date: '2024-06-14',
          description: 'New guidance for importers',
          category: 'guidance',
          url: 'https://example.com/2',
        },
        {
          title: 'UFLPA Statistics Report',
          date: '2024-06-13',
          description: 'Semiconductor shipments reviewed',
          category: 'statistics',
          url: 'https://example.com/3',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(3);
      expect(results.every((r) => r.sourceId === 'cbp-uflpa')).toBe(true);
      expect(results.every((r) => r.category === 'compliance')).toBe(true);
    });

    it('should store rawContent as valid JSON', async () => {
      const mockEntries = [
        {
          title: 'UFLPA Test Entry',
          date: '2024-06-15',
          description: 'Test description',
          category: 'enforcement',
          url: 'https://example.com',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(() => JSON.parse(results[0].rawContent)).not.toThrow();
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.title).toBe('UFLPA Test Entry');
      expect(parsed.date).toBe('2024-06-15');
    });
  });
});
