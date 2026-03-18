import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FederalRegisterAdapter } from './federal-register-adapter.js';

describe('FederalRegisterAdapter', () => {
  let adapter: FederalRegisterAdapter;

  beforeEach(() => {
    adapter = new FederalRegisterAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('federal-register');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('Federal Register Trade & Tariff Announcements');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('compliance');
    });

    it('should have correct apiBaseUrl', () => {
      expect(adapter.apiBaseUrl).toBe('https://www.federalregister.gov/api/v1');
    });
  });

  describe('fetchData', () => {
    it('should return empty array when API returns no results', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: { results: [] },
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results).toEqual([]);
    });

    it('should parse Federal Register documents into CrawlResult array', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              document_number: '2024-12345',
              title: 'Antidumping Duty Investigation on Lithium-Ion Batteries',
              type: 'Notice',
              abstract: 'Investigation of lithium-ion battery imports from China',
              publication_date: '2024-06-15',
              agencies: [{ name: 'International Trade Administration' }],
              html_url: 'https://www.federalregister.gov/documents/2024/06/15/2024-12345',
              pdf_url: 'https://www.federalregister.gov/documents/2024/06/15/2024-12345.pdf',
            },
          ],
        },
        status: 200,
      };

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue(mockResponse);

      const results = await adapter.fetchData();

      expect(results.length).toBeGreaterThanOrEqual(1);
      const result = results[0];
      expect(result.sourceId).toBe('federal-register');
      expect(result.sourceName).toBe('Federal Register Trade & Tariff Announcements');
      expect(result.category).toBe('compliance');
      expect(result.crawledAt).toBeInstanceOf(Date);
    });

    it('should classify content with supply chain keywords as high priority', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              document_number: '2024-12345',
              title: 'New Tariff on Battery Imports',
              type: 'Rule',
              abstract: 'Tariff adjustment for lithium battery and energy storage equipment',
              publication_date: '2024-06-15',
              agencies: [{ name: 'U.S. Customs and Border Protection' }],
              html_url: 'https://www.federalregister.gov/documents/2024/06/15/2024-12345',
              pdf_url: '',
            },
          ],
        },
        status: 200,
      };

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue(mockResponse);

      const results = await adapter.fetchData();
      const result = results[0];

      expect(result.metadata.priority).toBe('high');
      expect(result.metadata.matchedKeywords).toContain('battery');
    });

    it('should classify unrelated content as normal priority', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              document_number: '2024-99999',
              title: 'Agricultural Import Quota Adjustment',
              type: 'Notice',
              abstract: 'Adjustment of import quotas for dairy products',
              publication_date: '2024-06-15',
              agencies: [{ name: 'Department of Agriculture' }],
              html_url: 'https://www.federalregister.gov/documents/2024/06/15/2024-99999',
              pdf_url: '',
            },
          ],
        },
        status: 200,
      };

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue(mockResponse);

      const results = await adapter.fetchData();
      const result = results[0];

      expect(result.metadata.priority).toBe('normal');
      expect(result.metadata.matchedKeywords).toEqual([]);
    });

    it('should deduplicate documents across search terms', async () => {
      const sharedDoc = {
        document_number: '2024-12345',
        title: 'Tariff on Battery Imports',
        type: 'Rule',
        abstract: 'Battery tariff update',
        publication_date: '2024-06-15',
        agencies: [{ name: 'CBP' }],
        html_url: 'https://www.federalregister.gov/documents/2024/06/15/2024-12345',
        pdf_url: '',
      };

      // Same document returned for multiple search terms
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: { results: [sharedDoc] },
        status: 200,
      });

      const results = await adapter.fetchData();

      // Should only appear once despite being returned for multiple search terms
      const docNumbers = results.map((r) => {
        const parsed = JSON.parse(r.rawContent);
        return parsed.documentNumber;
      });
      const uniqueDocNumbers = new Set(docNumbers);
      expect(uniqueDocNumbers.size).toBe(docNumbers.length);
    });

    it('should skip documents with missing title or document number', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              document_number: '',
              title: 'Has title but no number',
              type: 'Notice',
              abstract: '',
              publication_date: '2024-06-15',
              agencies: [],
              html_url: '',
              pdf_url: '',
            },
            {
              document_number: '2024-11111',
              title: '',
              type: 'Notice',
              abstract: '',
              publication_date: '2024-06-15',
              agencies: [],
              html_url: '',
              pdf_url: '',
            },
          ],
        },
        status: 200,
      };

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue(mockResponse);

      const results = await adapter.fetchData();
      expect(results).toEqual([]);
    });

    it('should include metadata with document details', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              document_number: '2024-12345',
              title: 'Trade Policy Update',
              type: 'Rule',
              abstract: 'Policy update details',
              publication_date: '2024-06-15',
              agencies: [{ name: 'CBP' }, { name: 'ITA' }],
              html_url: 'https://www.federalregister.gov/documents/2024/06/15/2024-12345',
              pdf_url: '',
            },
          ],
        },
        status: 200,
      };

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue(mockResponse);

      const results = await adapter.fetchData();
      const result = results[0];

      expect(result.metadata.documentNumber).toBe('2024-12345');
      expect(result.metadata.type).toBe('Rule');
      expect(result.metadata.publicationDate).toBe('2024-06-15');
      expect(result.metadata.agencies).toEqual(['CBP', 'ITA']);
    });

    it('should store rawContent as valid JSON with correct structure', async () => {
      const mockResponse = {
        data: {
          results: [
            {
              document_number: '2024-12345',
              title: 'Test Document',
              type: 'Notice',
              abstract: 'Test abstract',
              publication_date: '2024-06-15',
              agencies: [{ name: 'Test Agency' }],
              html_url: 'https://example.com/doc',
              pdf_url: 'https://example.com/doc.pdf',
            },
          ],
        },
        status: 200,
      };

      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue(mockResponse);

      const results = await adapter.fetchData();
      const parsed = JSON.parse(results[0].rawContent);

      expect(parsed.documentNumber).toBe('2024-12345');
      expect(parsed.title).toBe('Test Document');
      expect(parsed.type).toBe('Notice');
      expect(parsed.abstractText).toBe('Test abstract');
      expect(parsed.publicationDate).toBe('2024-06-15');
      expect(parsed.agencies).toEqual(['Test Agency']);
      expect(parsed.htmlUrl).toBe('https://example.com/doc');
      expect(parsed.pdfUrl).toBe('https://example.com/doc.pdf');
    });

    it('should handle null API response data gracefully', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        data: null,
        status: 200,
      });

      const results = await adapter.fetchData();
      expect(results).toEqual([]);
    });
  });

  describe('constructor', () => {
    it('should accept custom search terms', () => {
      const customAdapter = new FederalRegisterAdapter({
        searchTerms: ['custom-term'],
        perPage: 5,
      });
      expect(customAdapter.sourceId).toBe('federal-register');
    });
  });

  describe('healthCheck', () => {
    it('should return true on successful API response', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockResolvedValue({
        status: 200,
        data: { results: [] },
      });

      const result = await adapter.healthCheck();
      expect(result).toBe(true);
    });

    it('should return false on API error', async () => {
      vi.spyOn((adapter as any).httpClient, 'get').mockRejectedValue(
        new Error('Network error'),
      );

      const result = await adapter.healthCheck();
      expect(result).toBe(false);
    });
  });
});
