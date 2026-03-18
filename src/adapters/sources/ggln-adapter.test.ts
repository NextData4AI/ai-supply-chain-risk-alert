import { describe, it, expect, vi, beforeEach } from 'vitest';
import { GglnAdapter } from './ggln-adapter.js';

function createMockPage(evaluateResult: unknown) {
  return {
    evaluate: vi.fn().mockResolvedValue(evaluateResult),
  };
}

describe('GglnAdapter', () => {
  let adapter: GglnAdapter;

  beforeEach(() => {
    adapter = new GglnAdapter();
  });

  describe('static properties', () => {
    it('should have correct sourceId', () => {
      expect(adapter.sourceId).toBe('ggln');
    });

    it('should have correct sourceName', () => {
      expect(adapter.sourceName).toBe('GGLN Battery Cell Factory News');
    });

    it('should have correct category', () => {
      expect(adapter.category).toBe('battery_material');
    });

    it('should have correct targetUrl', () => {
      expect(adapter.targetUrl).toBe('https://www.gg-lb.com/news');
    });
  });

  describe('extractData', () => {
    it('should return empty array when no news entries found', async () => {
      const page = createMockPage([]);
      const results = await adapter.extractData(page as any);
      expect(results).toEqual([]);
    });

    it('should parse news entries into CrawlResult array', async () => {
      const mockEntries = [
        {
          title: 'CATL发布新一代电芯产品',
          date: '2024-06-15',
          content: '宁德时代(CATL)今日发布新一代磷酸铁锂电芯，能量密度提升15%。',
          relatedCompanies: ['CATL', '宁德时代'],
          url: 'https://www.gg-lb.com/news/12345',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].sourceId).toBe('ggln');
      expect(results[0].sourceName).toBe('GGLN Battery Cell Factory News');
      expect(results[0].category).toBe('battery_material');
      expect(results[0].url).toBe('https://www.gg-lb.com/news/12345');
      expect(results[0].crawledAt).toBeInstanceOf(Date);
    });

    it('should include metadata with title, date, and relatedCompanies', async () => {
      const mockEntries = [
        {
          title: '比亚迪电芯产能扩张计划',
          date: '2024-06-14',
          content: '比亚迪(BYD)宣布新建电芯工厂，预计年产能达50GWh。',
          relatedCompanies: ['比亚迪', 'BYD'],
          url: 'https://www.gg-lb.com/news/12346',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].metadata).toEqual({
        title: '比亚迪电芯产能扩张计划',
        date: '2024-06-14',
        relatedCompanies: ['比亚迪', 'BYD'],
      });
    });

    it('should fall back to targetUrl when entry url is empty', async () => {
      const mockEntries = [
        {
          title: '锂电行业动态',
          date: '2024-06-13',
          content: '行业动态摘要',
          relatedCompanies: [],
          url: '',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results[0].url).toBe('https://www.gg-lb.com/news');
    });

    it('should handle entries with no related companies', async () => {
      const mockEntries = [
        {
          title: '锂电池行业政策解读',
          date: '2024-06-12',
          content: '工信部发布新能源电池行业规范条件。',
          relatedCompanies: [],
          url: 'https://www.gg-lb.com/news/12347',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(1);
      expect(results[0].metadata.relatedCompanies).toEqual([]);
    });

    it('should handle multiple news entries', async () => {
      const mockEntries = [
        {
          title: 'CATL新技术发布',
          date: '2024-06-15',
          content: '宁德时代发布新技术',
          relatedCompanies: ['CATL', '宁德时代'],
          url: 'https://www.gg-lb.com/news/1',
        },
        {
          title: '亿纬锂能扩产',
          date: '2024-06-14',
          content: '亿纬锂能(EVE)宣布扩产计划',
          relatedCompanies: ['亿纬锂能', 'EVE'],
          url: 'https://www.gg-lb.com/news/2',
        },
        {
          title: '蜂巢能源获融资',
          date: '2024-06-13',
          content: '蜂巢能源完成新一轮融资',
          relatedCompanies: ['蜂巢能源'],
          url: 'https://www.gg-lb.com/news/3',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(results).toHaveLength(3);
      expect(results.every(r => r.sourceId === 'ggln')).toBe(true);
      expect(results.every(r => r.category === 'battery_material')).toBe(true);
    });

    it('should store rawContent as valid JSON with full entry data', async () => {
      const mockEntries = [
        {
          title: '测试新闻',
          date: '2024-06-15',
          content: '测试内容',
          relatedCompanies: ['CATL'],
          url: 'https://www.gg-lb.com/news/test',
        },
      ];

      const page = createMockPage(mockEntries);
      const results = await adapter.extractData(page as any);

      expect(() => JSON.parse(results[0].rawContent)).not.toThrow();
      const parsed = JSON.parse(results[0].rawContent);
      expect(parsed.title).toBe('测试新闻');
      expect(parsed.content).toBe('测试内容');
      expect(parsed.relatedCompanies).toEqual(['CATL']);
    });
  });
});
