import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ReutersAdapter } from './reuters-adapter.js';

function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('ReutersAdapter', () => {
  let adapter: ReutersAdapter;

  beforeEach(() => {
    adapter = new ReutersAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('reuters-lme');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('Reuters LME Metal Prices');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('commodity');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.reuters.com/markets/commodities');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no price entries found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse LME metal price entries into CrawlResult array', async () => {
      const mockEntries = [
        {
          metal: 'Copper',
          price: 9245.50,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: 32.5,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('reuters-lme');
      expect(results[0].sourceName).toBe('Reuters LME Metal Prices');
      expect(results[0].category).toBe('commodity');
      expect(results[0].url).toBe('https://www.reuters.com/markets/commodities');
      expect(results[0].crawledAt).toBeInstanceOf(Date);
    });

    it('should include material name in metadata for MATERIAL table association', async () => {
      const mockEntries = [
        {
          metal: 'Aluminum',
          price: 2380.00,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: -15.0,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata).toEqual({
        material: 'Aluminum',
        price: 2380.00,
        unit: 'USD/MT',
        date: '2024-06-15',
        change: -15.0,
      });
    });

    it('should handle null change value', async () => {
      const mockEntries = [
        {
          metal: 'Nickel',
          price: 17500,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: null,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].metadata.change).toBeNull();
    });

    it('should handle multiple metal entries', async () => {
      const mockEntries = [
        {
          metal: 'Copper',
          price: 9245.50,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: 32.5,
        },
        {
          metal: 'Aluminum',
          price: 2380.00,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: -15.0,
        },
        {
          metal: 'Nickel',
          price: 17500,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: 120,
        },
        {
          metal: 'Zinc',
          price: 2850,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: null,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(4);
      expect(results.every(r => r.sourceId === 'reuters-lme')).toBe(true);
      expect(results.every(r => r.category === 'commodity')).toBe(true);
    });

    it('should store rawContent as valid JSON', async () => {
      const mockEntries = [
        {
          metal: 'Copper',
          price: 9245.50,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: 32.5,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(() => JSON.parse(results[0].rawContent)).not.toThrow();
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.metal).toBe('Copper');
      expect(parsed.price).toBe(9245.50);
      expect(parsed.unit).toBe('USD/MT');
    });

    it('should use material field in metadata for MATERIAL table association', async () => {
      const mockEntries = [
        {
          metal: 'Tin',
          price: 25000,
          unit: 'USD/MT',
          date: '2024-06-15',
          change: 50,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      // material field should match the metal name for MATERIAL table lookup
      expect(results[0].metadata.material).toBe('Tin');
    });
  });
});
