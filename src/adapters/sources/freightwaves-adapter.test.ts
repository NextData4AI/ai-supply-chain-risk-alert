import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FreightWavesAdapter } from './freightwaves-adapter.js';

function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('FreightWavesAdapter', () => {
  let adapter: FreightWavesAdapter;

  beforeEach(() => {
    adapter = new FreightWavesAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('freightwaves');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('FreightWaves Container Freight Rates');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('logistics');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.freightwaves.com/sonar');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no freight rate entries found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse freight rate entries into CrawlResult array', async () => {
      const mockEntries = [
        {
          route: 'Shanghai - Los Angeles',
          rate: 3250,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: 120,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('freightwaves');
      expect(results[0].sourceName).toBe('FreightWaves Container Freight Rates');
      expect(results[0].category).toBe('logistics');
      expect(results[0].url).toBe('https://www.freightwaves.com/sonar');
      expect(results[0].crawledAt).toBeInstanceOf(Date);
    });

    it('should include material (route) in metadata for MATERIAL table association', async () => {
      const mockEntries = [
        {
          route: 'Shanghai - Rotterdam',
          rate: 2800,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: -50,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata).toEqual({
        material: 'Shanghai - Rotterdam',
        route: 'Shanghai - Rotterdam',
        rate: 2800,
        unit: 'USD/FEU',
        date: '2024-06-15',
        change: -50,
      });
    });

    it('should handle null change value', async () => {
      const mockEntries = [
        {
          route: 'Ningbo - New York',
          rate: 4100,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: null,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].metadata.change).toBeNull();
    });

    it('should handle multiple freight rate entries', async () => {
      const mockEntries = [
        {
          route: 'Shanghai - Los Angeles',
          rate: 3250,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: 120,
        },
        {
          route: 'Shanghai - Rotterdam',
          rate: 2800,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: -50,
        },
        {
          route: 'Shenzhen - Hamburg',
          rate: 3100,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: null,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(3);
      expect(results.every(r => r.sourceId === 'freightwaves')).toBe(true);
      expect(results.every(r => r.category === 'logistics')).toBe(true);
    });

    it('should store rawContent as valid JSON', async () => {
      const mockEntries = [
        {
          route: 'Shanghai - Los Angeles',
          rate: 3250,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: 120,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(() => JSON.parse(results[0].rawContent)).not.toThrow();
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.route).toBe('Shanghai - Los Angeles');
      expect(parsed.rate).toBe(3250);
      expect(parsed.unit).toBe('USD/FEU');
    });

    it('should use material field in metadata for MATERIAL table association', async () => {
      const mockEntries = [
        {
          route: 'Qingdao - Long Beach',
          rate: 3500,
          unit: 'USD/FEU',
          date: '2024-06-15',
          change: 80,
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      // material field should match the route name for MATERIAL table lookup
      expect(results[0].metadata.material).toBe('Qingdao - Long Beach');
    });
  });
});
