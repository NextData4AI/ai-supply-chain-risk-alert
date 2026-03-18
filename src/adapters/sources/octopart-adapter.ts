/**
 * OctopartAdapter - Octopart API 适配器
 *
 * 通过 Octopart API v4 查询电子元器件的交期（lead time）
 * 和现货溢价（spot premium）数据。
 */

import type { CrawlResult } from '../types.js';
import { HttpApiAdapter } from '../base/http-api-adapter.js';

export interface OctopartPartData {
  mpn: string;
  manufacturer: string;
  averageLeadTime: number | null;
  minLeadTime: number | null;
  maxLeadTime: number | null;
  medianPrice: number | null;
  spotPrice: number | null;
  spotPremiumPercent: number | null;
  totalAvailability: number;
  sellers: OctopartSeller[];
}

export interface OctopartSeller {
  name: string;
  leadTime: number | null;
  price: number | null;
  currency: string;
  stock: number;
  moq: number;
}

export interface OctopartConfig {
  apiKey: string;
  targetMpns?: string[];
}

export class OctopartAdapter extends HttpApiAdapter {
  readonly sourceId = 'octopart';
  readonly sourceName = 'Octopart Lead Time & Pricing';
  readonly category = 'component_leadtime' as const;
  readonly apiBaseUrl = 'https://octopart.com/api/v4';

  private readonly apiKey: string;
  private readonly targetMpns: string[];

  constructor(config: OctopartConfig) {
    super({
      baseURL: 'https://octopart.com/api/v4',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    this.apiKey = config.apiKey;
    this.targetMpns = config.targetMpns ?? [];
  }

  async fetchData(): Promise<CrawlResult[]> {
    if (this.targetMpns.length === 0) {
      this.logger.warn('No target MPNs configured for Octopart query');
      return [];
    }

    this.logger.info(`Querying Octopart for ${this.targetMpns.length} parts`);

    const results: CrawlResult[] = [];

    // Process in batches of 20 (Octopart API limit)
    const batchSize = 20;
    for (let i = 0; i < this.targetMpns.length; i += batchSize) {
      const batch = this.targetMpns.slice(i, i + batchSize);
      const batchResults = await this.queryBatch(batch);
      results.push(...batchResults);
    }

    this.logger.info(`Fetched data for ${results.length} parts from Octopart`);
    return results;
  }

  private async queryBatch(mpns: string[]): Promise<CrawlResult[]> {
    const query = this.buildGraphQLQuery(mpns);

    const response = await this.httpClient.post(
      this.apiBaseUrl,
      { query },
      {
        headers: {
          'Authorization': `Bearer ${this.apiKey}`,
        },
      },
    );

    const data = response.data;
    return this.parseResponse(data, mpns);
  }

  private buildGraphQLQuery(mpns: string[]): string {
    const mpnQueries = mpns
      .map((mpn, idx) => `q${idx}: search(q: "${mpn}", limit: 1) {
        results {
          part {
            mpn
            manufacturer { name }
            sellers {
              company { name }
              offers {
                inventory_level
                moq
                prices { price currency }
                factory_lead_days
              }
            }
            median_price_1000 { price currency }
          }
        }
      }`)
      .join('\n');

    return `{ ${mpnQueries} }`;
  }

  private parseResponse(data: Record<string, unknown>, mpns: string[]): CrawlResult[] {
    const results: CrawlResult[] = [];

    if (!data?.data) {
      this.logger.warn('Empty response from Octopart API');
      return results;
    }

    const responseData = data.data as Record<string, { results?: Array<{ part?: Record<string, unknown> }> }>;

    for (let i = 0; i < mpns.length; i++) {
      const key = `q${i}`;
      const searchResult = responseData[key];
      const part = searchResult?.results?.[0]?.part;

      if (!part) {
        this.logger.debug(`No data found for MPN: ${mpns[i]}`);
        continue;
      }

      const partData = this.extractPartData(part, mpns[i]);

      results.push({
        sourceId: this.sourceId,
        sourceName: this.sourceName,
        rawContent: JSON.stringify(partData),
        url: `${this.apiBaseUrl}/search?q=${encodeURIComponent(mpns[i])}`,
        crawledAt: new Date(),
        category: this.category,
        metadata: {
          mpn: partData.mpn,
          manufacturer: partData.manufacturer,
          averageLeadTime: partData.averageLeadTime,
          spotPremiumPercent: partData.spotPremiumPercent,
          totalAvailability: partData.totalAvailability,
        },
      });
    }

    return results;
  }

  private extractPartData(part: Record<string, unknown>, requestedMpn: string): OctopartPartData {
    const mpn = (part.mpn as string) ?? requestedMpn;
    const manufacturer = (part.manufacturer as { name?: string })?.name ?? 'Unknown';
    const sellersRaw = (part.sellers ?? []) as Array<{
      company?: { name?: string };
      offers?: Array<{
        inventory_level?: number;
        moq?: number;
        prices?: Array<{ price?: number; currency?: string }>;
        factory_lead_days?: number;
      }>;
    }>;

    const sellers: OctopartSeller[] = [];
    const leadTimes: number[] = [];
    const prices: number[] = [];

    for (const seller of sellersRaw) {
      for (const offer of seller.offers ?? []) {
        const leadTime = offer.factory_lead_days ?? null;
        const price = offer.prices?.[0]?.price ?? null;
        const currency = offer.prices?.[0]?.currency ?? 'USD';
        const stock = offer.inventory_level ?? 0;
        const moq = offer.moq ?? 1;

        if (leadTime !== null) leadTimes.push(leadTime);
        if (price !== null) prices.push(price);

        sellers.push({
          name: seller.company?.name ?? 'Unknown',
          leadTime,
          price,
          currency,
          stock,
          moq,
        });
      }
    }

    const medianPriceData = part.median_price_1000 as { price?: number } | undefined;
    const medianPrice = medianPriceData?.price ?? null;

    const avgLeadTime = leadTimes.length > 0
      ? Math.round(leadTimes.reduce((a, b) => a + b, 0) / leadTimes.length)
      : null;
    const minLeadTime = leadTimes.length > 0 ? Math.min(...leadTimes) : null;
    const maxLeadTime = leadTimes.length > 0 ? Math.max(...leadTimes) : null;

    const avgPrice = prices.length > 0
      ? prices.reduce((a, b) => a + b, 0) / prices.length
      : null;
    const spotPrice = prices.length > 0 ? Math.min(...prices) : null;

    let spotPremiumPercent: number | null = null;
    if (medianPrice && spotPrice && medianPrice > 0) {
      spotPremiumPercent = Math.round(((spotPrice - medianPrice) / medianPrice) * 100 * 100) / 100;
    }

    const totalAvailability = sellers.reduce((sum, s) => sum + s.stock, 0);

    return {
      mpn,
      manufacturer,
      averageLeadTime: avgLeadTime,
      minLeadTime,
      maxLeadTime,
      medianPrice,
      spotPrice,
      spotPremiumPercent,
      totalAvailability,
      sellers,
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      // Simple introspection query to verify API connectivity
      const response = await this.httpClient.post(
        this.apiBaseUrl,
        { query: '{ __typename }' },
        {
          headers: {
            'Authorization': `Bearer ${this.apiKey}`,
          },
          timeout: 10000,
        },
      );
      return response.status >= 200 && response.status < 400;
    } catch {
      return false;
    }
  }
}
