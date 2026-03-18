/**
 * DataDeduplicator - 数据去重器
 *
 * 基于 content_hash 的去重逻辑，使用 RawDataRepository 检查是否已存在。
 *
 * Requirements: 1.5
 */

import type { RawDataRepository } from '../db/repositories/raw-data-repository.js';
import type { CleanedData } from './data-cleaner.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('DataDeduplicator');

export class DataDeduplicator {
  constructor(private readonly rawDataRepository: RawDataRepository) {}

  /**
   * 检查数据是否为重复数据（content_hash 已存在于数据库中）。
   * Requirement 1.5: 确保同一通知不会重复入库
   */
  async isDuplicate(data: CleanedData): Promise<boolean> {
    const existing = await this.rawDataRepository.findByContentHash(data.contentHash);
    if (existing) {
      logger.debug('Duplicate data detected', {
        contentHash: data.contentHash,
        sourceId: data.sourceId,
        existingId: existing.id,
      });
      return true;
    }
    return false;
  }

  /**
   * 将已清洗的数据标记为已处理（存储到数据库）。
   */
  async markProcessed(data: CleanedData): Promise<void> {
    await this.rawDataRepository.create({
      sourceId: data.sourceId,
      title: data.title,
      content: data.content,
      url: data.url,
      contentHash: data.contentHash,
      category: data.category,
      metadata: data.metadata,
      status: data.metadata?.reviewStatus === '待人工审核' ? 'pending_review' : 'pending',
      crawledAt: data.crawledAt,
    });
    logger.debug('Data marked as processed', {
      contentHash: data.contentHash,
      sourceId: data.sourceId,
    });
  }
}
