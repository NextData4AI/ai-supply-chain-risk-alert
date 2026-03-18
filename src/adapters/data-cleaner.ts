/**
 * DataCleaner - 数据清洗器
 *
 * 负责对爬取的原始数据进行清洗和规范化：
 * - HTML 标签去除
 * - 文本规范化（空白字符处理）
 * - 内容哈希生成（SHA-256）
 * - 价格数据提取（数值、单位、日期、变化幅度）
 *
 * Requirements: 1.5, 2.3, 2.4
 */

import { createHash } from 'node:crypto';
import type { CrawlResult, Category } from './types.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('DataCleaner');

export interface CleanedData {
  sourceId: string;
  title: string;
  content: string;
  url: string;
  category: Category;
  crawledAt: Date;
  contentHash: string;
  metadata: Record<string, unknown>;
}

export interface PriceData {
  value: number;
  unit: string;
  date: Date;
  changePercent?: number;
}

/**
 * 从 HTML 内容中去除所有标签，保留纯文本。
 */
export function stripHtmlTags(html: string): string {
  return html
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ');
}

/**
 * 规范化空白字符：合并连续空白为单个空格，去除首尾空白。
 */
export function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

/**
 * 生成内容的 SHA-256 哈希。
 */
export function generateContentHash(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

/**
 * 从内容中提取标题（取第一行非空文本，截断到 200 字符）。
 */
function extractTitleFromContent(content: string): string {
  const firstLine = content.split(/[.\n]/).find((line) => line.trim().length > 0);
  const title = firstLine?.trim() ?? 'Untitled';
  return title.length > 200 ? title.slice(0, 200) + '...' : title;
}

// 价格提取正则模式
const PRICE_PATTERNS = [
  // 匹配 "¥123,456.78/吨" 或 "123456.78 元/吨" 等中文价格格式
  /(?:¥|￥|CNY|RMB)?\s*([\d,]+(?:\.\d+)?)\s*(?:元|万元)?\s*[/／]\s*([\p{Script=Han}\w]+)/u,
  // 匹配 "$123.45/kg" 或 "USD 123.45 per ton" 等英文价格格式
  /(?:\$|USD|EUR|€)?\s*([\d,]+(?:\.\d+)?)\s*(?:per|\/)\s*(\w+)/i,
  // 匹配纯数字+单位格式 "123456 元/吨"
  /([\d,]+(?:\.\d+)?)\s*(?:元|美元|欧元)\s*[/／]\s*([\p{Script=Han}\w]+)/u,
];

// 变化幅度正则
const CHANGE_PATTERNS = [
  // 匹配 "+3.5%" 或 "-2.1%" 或 "涨3.5%" 或 "跌2.1%"
  /[涨升上↑+]\s*([\d.]+)\s*%/,
  /[跌降下↓-]\s*([\d.]+)\s*%/,
  /([+-]?\d+(?:\.\d+)?)\s*%/,
];

// 日期正则
const DATE_PATTERNS = [
  // 2024-01-15 or 2024/01/15
  /(\d{4})[/-](\d{1,2})[/-](\d{1,2})/,
  // 2024年1月15日
  /(\d{4})年(\d{1,2})月(\d{1,2})日/,
];

/**
 * 从文本中提取价格数据。
 * Requirement 2.3: 提取价格数值、单位、日期和变化幅度
 */
export function extractPriceData(text: string, crawledAt: Date): PriceData | null {
  let value: number | null = null;
  let unit: string | null = null;

  for (const pattern of PRICE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      value = parseFloat(match[1].replace(/,/g, ''));
      unit = match[2];
      break;
    }
  }

  if (value === null || unit === null) {
    return null;
  }

  // 提取日期
  let date: Date = crawledAt;
  for (const pattern of DATE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const parsed = new Date(
        parseInt(match[1], 10),
        parseInt(match[2], 10) - 1,
        parseInt(match[3], 10),
      );
      if (!isNaN(parsed.getTime())) {
        date = parsed;
      }
      break;
    }
  }

  // 提取变化幅度
  let changePercent: number | undefined;
  for (const pattern of CHANGE_PATTERNS) {
    const match = text.match(pattern);
    if (match) {
      const rawValue = parseFloat(match[1]);
      // 判断正负
      if (/[跌降下↓-]/.test(text.slice(Math.max(0, (match.index ?? 0) - 5), (match.index ?? 0) + match[0].length))) {
        changePercent = -rawValue;
      } else {
        changePercent = rawValue;
      }
      break;
    }
  }

  return { value, unit, date, changePercent };
}

/**
 * 判断价格数据是否缺失关键字段。
 * Requirement 2.4: 缺失关键字段标记为"待人工审核"
 */
export function isPriceDataIncomplete(priceData: PriceData | null): boolean {
  if (!priceData) return true;
  return (
    isNaN(priceData.value) ||
    !priceData.unit ||
    priceData.unit.trim() === '' ||
    !priceData.date ||
    isNaN(priceData.date.getTime())
  );
}

export class DataCleaner {
  /**
   * 清洗原始爬取数据：去除 HTML 标签、规范化空白、生成内容哈希。
   * Requirement 1.5: 数据去重和清洗
   */
  clean(raw: CrawlResult): CleanedData {
    // 去除 HTML 标签
    const strippedContent = stripHtmlTags(raw.rawContent);
    // 规范化空白
    const normalizedContent = normalizeWhitespace(strippedContent);
    // 生成内容哈希
    const contentHash = generateContentHash(normalizedContent);

    // 从 metadata 中获取标题，或从内容中提取
    const title = (raw.metadata?.title as string) || extractTitleFromContent(normalizedContent);

    const cleaned: CleanedData = {
      sourceId: raw.sourceId,
      title,
      content: normalizedContent,
      url: raw.url,
      category: raw.category,
      crawledAt: raw.crawledAt,
      contentHash,
      metadata: { ...raw.metadata },
    };

    return cleaned;
  }

  /**
   * 规范化已清洗的数据：对价格类数据提取价格信息，标记异常数据。
   * Requirements: 2.3, 2.4
   */
  normalize(data: CleanedData): CleanedData {
    const isPriceCategory = [
      'component_price',
      'battery_material',
      'commodity',
    ].includes(data.category);

    if (isPriceCategory) {
      const priceData = extractPriceData(data.content, data.crawledAt);
      const metadata = { ...data.metadata };

      if (priceData) {
        metadata.priceValue = priceData.value;
        metadata.priceUnit = priceData.unit;
        metadata.priceDate = priceData.date.toISOString();
        if (priceData.changePercent !== undefined) {
          metadata.priceChangePercent = priceData.changePercent;
        }
      }

      // Requirement 2.4: 缺失关键字段标记为"待人工审核"
      if (isPriceDataIncomplete(priceData)) {
        metadata.reviewStatus = '待人工审核';
        logger.warn('Price data incomplete, marked for manual review', {
          sourceId: data.sourceId,
          category: data.category,
          url: data.url,
        });
      }

      return { ...data, metadata };
    }

    return data;
  }
}
