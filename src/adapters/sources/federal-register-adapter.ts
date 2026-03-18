/**
 * FederalRegisterAdapter - Federal Register API/RSS 适配器
 *
 * 通过 Federal Register API 获取与关税、贸易政策相关的最新公告。
 * 使用合规优先级分类器对数据进行优先级标记。
 *
 * Federal Register API: https://www.federalregister.gov/developers/documentation/api/v1
 *
 * Validates: Requirements 4.2, 4.3
 */

import type { CrawlResult } from '../types.js';
import { HttpApiAdapter } from '../base/http-api-adapter.js';
import { classifyCompliancePriority } from '../compliance-priority-classifier.js';

export interface FederalRegisterDocument {
  documentNumber: string;
  title: string;
  type: string;
  abstractText: string;
  publicationDate: string;
  agencies: string[];
  htmlUrl: string;
  pdfUrl: string;
}

export interface FederalRegisterConfig {
  /** Search terms for trade/tariff related documents */
  searchTerms?: string[];
  /** Maximum number of results per query */
  perPage?: number;
}

/** Default search terms for trade/tariff policy monitoring */
const DEFAULT_SEARCH_TERMS = [
  'tariff',
  'trade policy',
  'UFLPA',
  'forced labor',
  'antidumping',
  'countervailing duty',
  'Section 301',
  'Section 232',
  'import duty',
  'customs',
];

export class FederalRegisterAdapter extends HttpApiAdapter {
  readonly sourceId = 'federal-register';
  readonly sourceName = 'Federal Register Trade & Tariff Announcements';
  readonly category = 'compliance' as const;
  readonly apiBaseUrl = 'https://www.federalregister.gov/api/v1';

  private readonly searchTerms: string[];
  private readonly perPage: number;

  constructor(config?: FederalRegisterConfig) {
    super({
      baseURL: 'https://www.federalregister.gov/api/v1',
      headers: {
        'Accept': 'application/json',
      },
    });
    this.searchTerms = config?.searchTerms ?? DEFAULT_SEARCH_TERMS;
    this.perPage = config?.perPage ?? 20;
  }

  async fetchData(): Promise<CrawlResult[]> {
    this.logger.info('Fetching Federal Register trade/tariff documents', {
      searchTerms: this.searchTerms,
    });

    const allResults: CrawlResult[] = [];
    const seenDocNumbers = new Set<string>();

    for (const term of this.searchTerms) {
      const results = await this.searchDocuments(term);
      for (const result of results) {
        const parsed = JSON.parse(result.rawContent) as FederalRegisterDocument;
        if (!seenDocNumbers.has(parsed.documentNumber)) {
          seenDocNumbers.add(parsed.documentNumber);
          allResults.push(result);
        }
      }
    }

    this.logger.info(`Fetched ${allResults.length} unique Federal Register documents`);
    return allResults;
  }

  private async searchDocuments(term: string): Promise<CrawlResult[]> {
    const response = await this.httpClient.get(`${this.apiBaseUrl}/documents.json`, {
      params: {
        'conditions[term]': term,
        'per_page': this.perPage,
        'order': 'newest',
        'fields[]': [
          'document_number',
          'title',
          'type',
          'abstract',
          'publication_date',
          'agencies',
          'html_url',
          'pdf_url',
        ],
      },
    });

    const data = response.data;
    if (!data?.results || !Array.isArray(data.results)) {
      this.logger.warn(`No results from Federal Register for term: ${term}`);
      return [];
    }

    return this.parseDocuments(data.results);
  }

  private parseDocuments(
    documents: Array<Record<string, unknown>>,
  ): CrawlResult[] {
    return documents
      .map((doc) => this.parseDocument(doc))
      .filter((result): result is CrawlResult => result !== null);
  }

  private parseDocument(doc: Record<string, unknown>): CrawlResult | null {
    const title = (doc.title as string) ?? '';
    const documentNumber = (doc.document_number as string) ?? '';

    if (!title || !documentNumber) {
      return null;
    }

    const abstractText = (doc.abstract as string) ?? '';
    const publicationDate = (doc.publication_date as string) ?? '';
    const type = (doc.type as string) ?? '';
    const htmlUrl = (doc.html_url as string) ?? '';
    const pdfUrl = (doc.pdf_url as string) ?? '';

    const agenciesRaw = (doc.agencies ?? []) as Array<{ name?: string; raw_name?: string }>;
    const agencies = agenciesRaw.map((a) => a.name ?? a.raw_name ?? '').filter(Boolean);

    const document: FederalRegisterDocument = {
      documentNumber,
      title,
      type,
      abstractText,
      publicationDate,
      agencies,
      htmlUrl,
      pdfUrl,
    };

    const fullContent = `${title} ${abstractText}`;
    const classification = classifyCompliancePriority(fullContent);

    return {
      sourceId: this.sourceId,
      sourceName: this.sourceName,
      rawContent: JSON.stringify(document),
      url: htmlUrl || `${this.apiBaseUrl}/documents/${documentNumber}`,
      crawledAt: new Date(),
      category: this.category,
      metadata: {
        documentNumber,
        type,
        publicationDate,
        agencies,
        priority: classification.priority,
        matchedKeywords: classification.matchedKeywords,
      },
    };
  }

  async healthCheck(): Promise<boolean> {
    try {
      const response = await this.httpClient.get(
        `${this.apiBaseUrl}/documents.json`,
        {
          params: { per_page: 1 },
          timeout: 10000,
        },
      );
      return response.status >= 200 && response.status < 400;
    } catch {
      return false;
    }
  }
}
