import { describe, it, expect, vi, beforeEach } from 'vitest';
import { OctopartAdapter } from './octopart-adapter.js';

/**
 * Helper to create a mock Octopart API response for a single MPN.
 */
function makeOctopartResponse(mpns: string[], partDataOverrides?: Record<number, Record<string, unknown>>) {
  const data: Record<string, unknown> = {};
  for (let i = 0; i < mpns.length; i++) {
    const overrides = partDataOverrides?.[i] ?? {};
    data[`q${i}`] = {
      results: [
        {
          part: {
            mpn: mpns[i],
            manufacturer: { name: 'Texas Instruments' },
            sellers: [
              {
                company: { name: 'Digi-Key' },
                offers: [
                  {
                    inventory_level: 5000,
                    moq: 1,
                    prices: [{ price: 2.5, currency: 'USD' }],
                    factory_lead_days: 14,
                  },
                ],
              },
              {
                company: { name: 'Mouser' },
                offers: [
                  {
                    inventory_level: 3000,
                    moq: 10,
                    prices: [{ price: 2.8, currency: 'USD' }],
                    factory_lead_days: 21,
                  },
                ],
              },
            ],
            median_price_1000: { price: 1.5, currency: 'USD' },
            ...overrides,
          },
        },
      ],
    };
  }
  return { data };
}

describe('OctopartAdapter', () => {
  let adapter: OctopartAdapter;

  beforeEach(() => {
    adapter = new OctopartAdapter({
      apiKey: 'test-api-key',
      targetMpns: ['TPS54302', 'LM317'],
    });
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('octopart');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('Octopart Lead Time & Pricing');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('component_leadtime');
    });

    it('should have correct apiBaseUrl', () => {
      expect(adapter.apiBaseUrl).toBe('https://octopart.com/api/v4');
    });
  });

  describe('fetchData', () => {
    it('should return empty array when no target MPNs configured', async () => {
      const emptyAdapter = new OctopartAdapter({ apiKey: 'key', targetMpns: [] });

      // Access the protected httpClient to mock it
      const postSpy = vi.spyOn((emptyAdapter as any).httpClient, 'post');

      const results = await emptyAdapter.fetchData();

      expect(results).toEqual([]);
      expect(postSpy).not.toHaveBeenCalled();
    });

    it('should query Octopart API and return CrawlResults', async () => {
      const mockResponse = makeOctopartResponse(['TPS54302', 'LM317']);

      vi.spyOn((adapter as any).httpClient, 'post').mockResolvedValue({
        data: mockResponse,
        status: 200,
      });

      const results = await adapter.fetchData();

      expect(results).toHaveLength(2);
      expect(results[0].sourceId).toBe('octopart');
      expect(results[0].category).toBe('component_leadtime');
      expect(results[0].crawledAt).toBeInstanceOf(Date);

      const part0 = JSON.parse(results[0].rawContent);
      expect(part0.mpn).toBe('TPS54302');
      expect(part0.manufacturer).toBe('Texas Instruments');
      expect(part0.sellers).toHaveLength(2);
    });

    it('should calculate lead time statistics correctly', async () => {
      const mockResponse = makeOctopartResponse(['TPS54302']);

      vi.spyOn((adapter as any).httpClient, 'post').mockResolvedValue({
        data: mockResponse,
        status: 200,
      });

      const singleAdapter = new OctopartAdapter({
        apiKey: 'key',
        targetMpns: ['TPS54302'],
      });
      vi.spyOn((singleAdapter as any).httpClient, 'post').mockResolvedValue({
        data: mockResponse,
        status: 200,
      });

      const results = await singleAdapter.fetchData();
      const partData = JSON.parse(results[0].rawContent);

      // Lead times: 14, 21
      expect(partData.averageLeadTime).toBe(18); // Math.round((14+21)/2)
      expect(partData.minLeadTime).toBe(14);
      expect(partData.maxLeadTime).toBe(21);
    });

    it('should calculate spot premium correctly', async () => {
      const mockResponse = makeOctopartResponse(['TPS54302']);

      const singleAdapter = new OctopartAdapter({
        apiKey: 'key',
        targetMpns: ['TPS54302'],
      });
      vi.spyOn((singleAdapter as any).httpClient, 'post').mockResolvedValue({
        data: mockResponse,
        status: 200,
      });

      const results = await singleAdapter.fetchData();
      const partData = JSON.parse(results[0].rawContent);

      // medianPrice=1.5, spotPrice=min(2.5,2.8)=2.5
      // premium = ((2.5 - 1.5) / 1.5) * 100 = 66.67%
      expect(partData.medianPrice).toBe(1.5);
      expect(partData.spotPrice).toBe(2.5);
      expect(partData.spotPremiumPercent).toBe(66.67);
    });

    it('should calculate total availability', async () => {
      const mockResponse = makeOctopartResponse(['TPS54302']);

      const singleAdapter = new OctopartAdapter({
        apiKey: 'key',
        targetMpns: ['TPS54302'],
      });
      vi.spyOn((singleAdapter as any).httpClient, 'post').mockResolvedValue({
        data: mockResponse,
        status: 200,
      });

      const results = await singleAdapter.fetchData();
      const partData = JSON.parse(results[0].rawContent);

      // 5000 + 3000 = 8000
      expect(partData.totalAvailability).toBe(8000);
    });

    it('should handle empty API response gracefully', async () => {
      vi.spyOn((adapter as any).httpClient, 'post').mockResolvedValue({
        data: { data: null },
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results).toEqual([]);
    });

    it('should handle missing part data for an MPN', async () => {
      const response = {
        data: {
          q0: { results: [{ part: null }] },
          q1: { results: [] },
        },
      };

      const twoMpnAdapter = new OctopartAdapter({
        apiKey: 'key',
        targetMpns: ['MISSING1', 'MISSING2'],
      });
      vi.spyOn((twoMpnAdapter as any).httpClient, 'post').mockResolvedValue({
        data: response,
        status: 200,
      });

      const results = await twoMpnAdapter.fetchData();
      expect(results).toEqual([]);
    });

    it('should include metadata with key fields', async () => {
      const mockResponse = makeOctopartResponse(['TPS54302']);

      const singleAdapter = new OctopartAdapter({
        apiKey: 'key',
        targetMpns: ['TPS54302'],
      });
      vi.spyOn((singleAdapter as any).httpClient, 'post').mockResolvedValue({
        data: mockResponse,
        status: 200,
      });

      const results = await singleAdapter.fetchData();

      expect(results[0].metadata).toHaveProperty('mpn', 'TPS54302');
      expect(results[0].metadata).toHaveProperty('manufacturer', 'Texas Instruments');
      expect(results[0].metadata).toHaveProperty('averageLeadTime');
      expect(results[0].metadata).toHaveProperty('spotPremiumPercent');
      expect(results[0].metadata).toHaveProperty('totalAvailability');
    });

    it('should handle parts with no sellers', async () => {
      const response = {
        data: {
          q0: {
            results: [{
              part: {
                mpn: 'NOSELLER',
                manufacturer: { name: 'Test' },
                sellers: [],
                median_price_1000: null,
              },
            }],
          },
        },
      };

      const singleAdapter = new OctopartAdapter({
        apiKey: 'key',
        targetMpns: ['NOSELLER'],
      });
      vi.spyOn((singleAdapter as any).httpClient, 'post').mockResolvedValue({
        data: response,
        status: 200,
      });

      const results = await singleAdapter.fetchData();
      expect(results).toHaveLength(1);

      const partData = JSON.parse(results[0].rawContent);
      expect(partData.averageLeadTime).toBeNull();
      expect(partData.minLeadTime).toBeNull();
      expect(partData.maxLeadTime).toBeNull();
      expect(partData.spotPrice).toBeNull();
      expect(partData.spotPremiumPercent).toBeNull();
      expect(partData.totalAvailability).toBe(0);
      expect(partData.sellers).toEqual([]);
    });
  });

  describe('healthCheck', () => {
    it('should return true on successful API response', async () => {
      vi.spyOn((adapter as any).httpClient, 'post').mockResolvedValue({
        status: 200,
        data: { data: { __typename: 'Query' } },
      });

      const result = await adapter.healthCheck();
      expect(result).toBe(true);
    });

    it('should return false on API error', async () => {
      vi.spyOn((adapter as any).httpClient, 'post').mockRejectedValue(
        new Error('Unauthorized'),
      );

      const result = await adapter.healthCheck();
      expect(result).toBe(false);
    });
  });
});
