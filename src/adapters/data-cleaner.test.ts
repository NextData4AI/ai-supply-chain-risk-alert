/**
 * Unit tests for DataCleaner
 *
 * Tests cover:
 * - HTML tag stripping
 * - Whitespace normalization
 * - Content hash generation (SHA-256)
 * - Title extraction from content
 * - Price data extraction (value, unit, date, change percent)
 * - Incomplete price data detection and "待人工审核" marking
 */

import { describe, it, expect } from 'vitest';
import {
  DataCleaner,
  stripHtmlTags,
  normalizeWhitespace,
  generateContentHash,
  extractPriceData,
  isPriceDataIncomplete,
} from './data-cleaner.js';
import type { CrawlResult } from './types.js';

describe('stripHtmlTags', () => {
  it('should remove simple HTML tags', () => {
    expect(stripHtmlTags('<p>Hello</p>')).toBe(' Hello ');
  });

  it('should remove nested HTML tags', () => {
    expect(stripHtmlTags('<div><span>Hello</span> <b>World</b></div>')).toBe('  Hello   World  ');
  });

  it('should remove script tags and their content', () => {
    expect(stripHtmlTags('Before<script>alert("xss")</script>After')).toBe('Before After');
  });

  it('should remove style tags and their content', () => {
    expect(stripHtmlTags('Before<style>.cls{color:red}</style>After')).toBe('Before After');
  });

  it('should return plain text unchanged', () => {
    expect(stripHtmlTags('No HTML here')).toBe('No HTML here');
  });

  it('should handle empty string', () => {
    expect(stripHtmlTags('')).toBe('');
  });
});

describe('normalizeWhitespace', () => {
  it('should collapse multiple spaces into one', () => {
    expect(normalizeWhitespace('hello    world')).toBe('hello world');
  });

  it('should trim leading and trailing whitespace', () => {
    expect(normalizeWhitespace('  hello  ')).toBe('hello');
  });

  it('should normalize tabs and newlines', () => {
    expect(normalizeWhitespace('hello\t\n\r  world')).toBe('hello world');
  });

  it('should handle empty string', () => {
    expect(normalizeWhitespace('')).toBe('');
  });
});

describe('generateContentHash', () => {
  it('should generate a 64-character hex string (SHA-256)', () => {
    const hash = generateContentHash('test content');
    expect(hash).toHaveLength(64);
    expect(hash).toMatch(/^[a-f0-9]{64}$/);
  });

  it('should produce the same hash for the same content', () => {
    const hash1 = generateContentHash('identical content');
    const hash2 = generateContentHash('identical content');
    expect(hash1).toBe(hash2);
  });

  it('should produce different hashes for different content', () => {
    const hash1 = generateContentHash('content A');
    const hash2 = generateContentHash('content B');
    expect(hash1).not.toBe(hash2);
  });
});

describe('extractPriceData', () => {
  const baseDate = new Date('2024-01-15');

  it('should extract Chinese price format (¥123.45/吨)', () => {
    const result = extractPriceData('碳酸锂价格 ¥98,500.00/吨', baseDate);
    expect(result).not.toBeNull();
    expect(result!.value).toBe(98500);
    expect(result!.unit).toBe('吨');
  });

  it('should extract English price format ($123.45/kg)', () => {
    const result = extractPriceData('Lithium carbonate $12.50/kg', baseDate);
    expect(result).not.toBeNull();
    expect(result!.value).toBe(12.5);
    expect(result!.unit).toBe('kg');
  });

  it('should extract price with "元/吨" format', () => {
    const result = extractPriceData('今日报价 98500元/吨', baseDate);
    expect(result).not.toBeNull();
    expect(result!.value).toBe(98500);
    expect(result!.unit).toBe('吨');
  });

  it('should extract date from content (YYYY-MM-DD)', () => {
    const result = extractPriceData('2024-03-20 碳酸锂 ¥95,000/吨', baseDate);
    expect(result).not.toBeNull();
    expect(result!.date.getFullYear()).toBe(2024);
    expect(result!.date.getMonth()).toBe(2); // March = 2
    expect(result!.date.getDate()).toBe(20);
  });

  it('should extract date from content (YYYY年MM月DD日)', () => {
    const result = extractPriceData('2024年3月20日 碳酸锂 ¥95,000/吨', baseDate);
    expect(result).not.toBeNull();
    expect(result!.date.getFullYear()).toBe(2024);
    expect(result!.date.getMonth()).toBe(2);
  });

  it('should use crawledAt as fallback date when no date in content', () => {
    const result = extractPriceData('碳酸锂 ¥95,000/吨', baseDate);
    expect(result).not.toBeNull();
    expect(result!.date).toBe(baseDate);
  });

  it('should extract positive change percent (涨)', () => {
    const result = extractPriceData('碳酸锂 ¥95,000/吨 涨3.5%', baseDate);
    expect(result).not.toBeNull();
    expect(result!.changePercent).toBe(3.5);
  });

  it('should extract negative change percent (跌)', () => {
    const result = extractPriceData('碳酸锂 ¥95,000/吨 跌2.1%', baseDate);
    expect(result).not.toBeNull();
    expect(result!.changePercent).toBe(-2.1);
  });

  it('should return null for text without price data', () => {
    const result = extractPriceData('No price information here', baseDate);
    expect(result).toBeNull();
  });
});

describe('isPriceDataIncomplete', () => {
  it('should return true for null price data', () => {
    expect(isPriceDataIncomplete(null)).toBe(true);
  });

  it('should return true for NaN value', () => {
    expect(isPriceDataIncomplete({ value: NaN, unit: '吨', date: new Date() })).toBe(true);
  });

  it('should return true for empty unit', () => {
    expect(isPriceDataIncomplete({ value: 100, unit: '', date: new Date() })).toBe(true);
  });

  it('should return true for invalid date', () => {
    expect(isPriceDataIncomplete({ value: 100, unit: '吨', date: new Date('invalid') })).toBe(true);
  });

  it('should return false for complete price data', () => {
    expect(isPriceDataIncomplete({ value: 100, unit: '吨', date: new Date() })).toBe(false);
  });
});

describe('DataCleaner', () => {
  const cleaner = new DataCleaner();

  function makeCrawlResult(overrides: Partial<CrawlResult> = {}): CrawlResult {
    return {
      sourceId: 'src-1',
      sourceName: 'Test Source',
      rawContent: '<p>Test content</p>',
      url: 'https://example.com/data',
      crawledAt: new Date('2024-01-15'),
      category: 'component_pcn',
      metadata: {},
      ...overrides,
    };
  }

  describe('clean()', () => {
    it('should strip HTML tags from rawContent', () => {
      const raw = makeCrawlResult({ rawContent: '<div><p>Clean <b>this</b></p></div>' });
      const result = cleaner.clean(raw);
      expect(result.content).not.toContain('<');
      expect(result.content).not.toContain('>');
      expect(result.content).toContain('Clean');
      expect(result.content).toContain('this');
    });

    it('should normalize whitespace in content', () => {
      const raw = makeCrawlResult({ rawContent: 'Hello   \n\t  World' });
      const result = cleaner.clean(raw);
      expect(result.content).toBe('Hello World');
    });

    it('should generate a valid SHA-256 content hash', () => {
      const raw = makeCrawlResult();
      const result = cleaner.clean(raw);
      expect(result.contentHash).toHaveLength(64);
      expect(result.contentHash).toMatch(/^[a-f0-9]{64}$/);
    });

    it('should produce the same hash for the same cleaned content', () => {
      const raw1 = makeCrawlResult({ rawContent: '<p>Same content</p>' });
      const raw2 = makeCrawlResult({ rawContent: '<div>Same content</div>' });
      const result1 = cleaner.clean(raw1);
      const result2 = cleaner.clean(raw2);
      expect(result1.contentHash).toBe(result2.contentHash);
    });

    it('should use metadata.title if present', () => {
      const raw = makeCrawlResult({ metadata: { title: 'Custom Title' } });
      const result = cleaner.clean(raw);
      expect(result.title).toBe('Custom Title');
    });

    it('should extract title from content if metadata.title is absent', () => {
      const raw = makeCrawlResult({ rawContent: 'First sentence. Second sentence.' });
      const result = cleaner.clean(raw);
      expect(result.title).toBe('First sentence');
    });

    it('should preserve sourceId, url, category, crawledAt', () => {
      const raw = makeCrawlResult();
      const result = cleaner.clean(raw);
      expect(result.sourceId).toBe(raw.sourceId);
      expect(result.url).toBe(raw.url);
      expect(result.category).toBe(raw.category);
      expect(result.crawledAt).toBe(raw.crawledAt);
    });
  });

  describe('normalize()', () => {
    it('should extract price data for price categories', () => {
      const cleaned = cleaner.clean(
        makeCrawlResult({
          rawContent: '碳酸锂 ¥95,000/吨 涨3.5%',
          category: 'battery_material',
        }),
      );
      const result = cleaner.normalize(cleaned);
      expect(result.metadata.priceValue).toBe(95000);
      expect(result.metadata.priceUnit).toBe('吨');
      expect(result.metadata.priceChangePercent).toBe(3.5);
    });

    it('should mark incomplete price data as "待人工审核"', () => {
      const cleaned = cleaner.clean(
        makeCrawlResult({
          rawContent: 'No price info here',
          category: 'component_price',
        }),
      );
      const result = cleaner.normalize(cleaned);
      expect(result.metadata.reviewStatus).toBe('待人工审核');
    });

    it('should not extract price data for non-price categories', () => {
      const cleaned = cleaner.clean(
        makeCrawlResult({
          rawContent: '¥95,000/吨',
          category: 'compliance',
        }),
      );
      const result = cleaner.normalize(cleaned);
      expect(result.metadata.priceValue).toBeUndefined();
      expect(result.metadata.reviewStatus).toBeUndefined();
    });

    it('should not mark complete price data as "待人工审核"', () => {
      const cleaned = cleaner.clean(
        makeCrawlResult({
          rawContent: '碳酸锂 ¥95,000/吨',
          category: 'battery_material',
        }),
      );
      const result = cleaner.normalize(cleaned);
      expect(result.metadata.reviewStatus).toBeUndefined();
    });
  });
});
