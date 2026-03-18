import { describe, it, expect, vi, beforeEach } from 'vitest';
import { SmmPriceAdapter } from './smm-price-adapter.js';

function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('SmmPriceAdapter', () => {
  let adapter: SmmPriceAdapter;

  beforeEach(() => {
    adapter = new SmmPriceAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('smm-price');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('SMM Battery Material Prices');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('battery_material');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.smm.cn/lithium');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no price entries found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse price entries into CrawlResult array', async () => {
      const mockEntries = [
        {
          material: '碳酸锂(电池级)',
          price: 81000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: -1.2,
          priceRange: '80000-82000',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('smm-price');
      expect(results[0].sourceName).toBe('SMM Battery Material Prices');
      expect(results[0].category).toBe('battery_material');
      expect(results[0].url).toBe('https://www.smm.cn/lithium');
      expect(results[0].crawledAt).toBeInstanceOf(Date);

      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.material).toBe('碳酸锂(电池级)');
      expect(parsed.price).toBe(81000);
      expect(parsed.unit).toBe('元/吨');
    });

    it('should include metadata with price details', async () => {
      const mockEntries = [
        {
          material: '氢氧化锂',
          price: 95000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: 0.5,
          priceRange: '94000-96000',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata).toEqual({
        material: '氢氧化锂',
        price: 95000,
        unit: '元/吨',
        date: '2024-06-15',
        changePercent: 0.5,
        priceRange: '94000-96000',
      });
    });

    it('should handle null changePercent', async () => {
      const mockEntries = [
        {
          material: '碳酸锂(工业级)',
          price: 75000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: null,
          priceRange: '75000',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].metadata.changePercent).toBeNull();
    });

    it('should handle multiple price entries', async () => {
      const mockEntries = [
        {
          material: '碳酸锂(电池级)',
          price: 81000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: -1.2,
          priceRange: '80000-82000',
        },
        {
          material: '氢氧化锂(电池级)',
          price: 90000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: 0.3,
          priceRange: '89000-91000',
        },
        {
          material: '磷酸铁锂',
          price: 45000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: null,
          priceRange: '44000-46000',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(3);
      expect(results.every(r => r.sourceId === 'smm-price')).toBe(true);
      expect(results.every(r => r.category === 'battery_material')).toBe(true);
    });

    it('should store rawContent as valid JSON', async () => {
      const mockEntries = [
        {
          material: '碳酸锂(电池级)',
          price: 81000,
          unit: '元/吨',
          date: '2024-06-15',
          changePercent: -1.2,
          priceRange: '80000-82000',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(() => JSON.parse(results[0].rawContent)).not.toThrow();
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.material).toBe('碳酸锂(电池级)');
      expect(parsed.price).toBe(81000);
      expect(parsed.changePercent).toBe(-1.2);
    });
  });
});
