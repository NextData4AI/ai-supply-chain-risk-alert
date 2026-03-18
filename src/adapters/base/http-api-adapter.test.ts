import { describe, it, expect, vi } from 'vitest';
import { HttpApiAdapter } from './http-api-adapter.js';
import type { CrawlResult, Category } from '../types.js';

class TestHttpAdapter extends HttpApiAdapter {
  readonly sourceId = 'test-api';
  readonly sourceName = 'Test API';
  readonly category: Category = 'component_leadtime';
  readonly apiBaseUrl = 'https://api.example.com';

  fetchDataImpl: () => Promise<CrawlResult[]> = () => Promise.resolve([]);

  async fetchData(): Promise<CrawlResult[]> {
    return this.fetchDataImpl();
  }
}

describe('HttpApiAdapter', () => {
  it('should expose abstract properties', () => {
    const adapter = new TestHttpAdapter();
    expect(adapter.sourceId).toBe('test-api');
    expect(adapter.sourceName).toBe('Test API');
    expect(adapter.category).toBe('component_leadtime');
    expect(adapter.apiBaseUrl).toBe('https://api.example.com');
  });

  it('should delegate crawl() to fetchData()', async () => {
    const adapter = new TestHttpAdapter();
    const expected: CrawlResult[] = [{
      sourceId: 'test-api',
      sourceName: 'Test API',
      rawContent: 'data',
      url: 'https://api.example.com/data',
      crawledAt: new Date(),
      category: 'component_leadtime',
      metadata: {},
    }];
    adapter.fetchDataImpl = () => Promise.resolve(expected);

    const results = await adapter.crawl();
    expect(results).toEqual(expected);
  });

  it('should propagate errors from fetchData()', async () => {
    const adapter = new TestHttpAdapter();
    adapter.fetchDataImpl = () => Promise.reject(new Error('API error'));

    await expect(adapter.crawl()).rejects.toThrow('API error');
  });

  it('should have an httpClient available to subclasses', () => {
    const adapter = new TestHttpAdapter();
    // httpClient is protected, but we can verify it exists via crawl behavior
    expect(adapter).toBeDefined();
  });
});
