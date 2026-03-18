/**
 * BriefingStorageService - 简报存储与标签关联服务
 *
 * 负责：
 * - 使用 BriefingValidator 校验简报格式
 * - 将通过校验的简报存储到 INTELLIGENCE 表
 * - 为每个标签创建 INTELLIGENCE_TAG 记录
 * - 记录并丢弃无效简报
 *
 * Requirements: 6.8
 */

import type pg from 'pg';
import type { IntelligenceBriefing } from './analysis-engine.js';
import { BriefingValidator } from './briefing-validator.js';
import type { Intelligence, IntelligenceRepository } from '../db/repositories/intelligence-repository.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('BriefingStorageService');

export interface IntelligenceTag {
  id: string;
  intelligenceId: string;
  tag: string;
}

export interface StorageResult {
  stored: boolean;
  intelligence: Intelligence | null;
  tags: IntelligenceTag[];
  errors: string[];
}

export class BriefingStorageService {
  private readonly validator: BriefingValidator;
  private readonly intelligenceRepo: IntelligenceRepository;
  private readonly pool: pg.Pool;

  constructor(
    intelligenceRepo: IntelligenceRepository,
    pool: pg.Pool,
    validator?: BriefingValidator,
  ) {
    this.intelligenceRepo = intelligenceRepo;
    this.pool = pool;
    this.validator = validator ?? new BriefingValidator();
  }

  /**
   * Validate and store a single briefing with its tags.
   * Returns a StorageResult indicating success/failure.
   */
  async store(briefing: IntelligenceBriefing): Promise<StorageResult> {
    const validation = this.validator.validate(briefing);

    if (!validation.isValid) {
      logger.warn('简报校验不通过，丢弃该简报', {
        briefingId: briefing.id,
        rawDataId: briefing.rawDataId,
        errors: validation.errors,
      });
      return { stored: false, intelligence: null, tags: [], errors: validation.errors };
    }

    try {
      const intelligence = await this.intelligenceRepo.create({
        rawDataId: briefing.rawDataId,
        title: buildTitle(briefing),
        facts: briefing.facts,
        judgment: briefing.judgment,
        basis: briefing.basis,
        recommendation: briefing.recommendation,
        sourceUrl: briefing.sourceUrl,
        riskLevel: briefing.riskLevel,
        category: briefing.category,
      });

      const tags = await this.createTags(intelligence.id, briefing.tags);

      logger.info('简报存储成功', {
        intelligenceId: intelligence.id,
        rawDataId: briefing.rawDataId,
        tagCount: tags.length,
      });

      return { stored: true, intelligence, tags, errors: [] };
    } catch (error) {
      logger.logError(error, {
        context: 'store',
        briefingId: briefing.id,
        rawDataId: briefing.rawDataId,
      });
      throw error;
    }
  }

  /**
   * Store multiple briefings. Invalid briefings are logged and skipped.
   * Returns an array of StorageResults.
   */
  async storeBatch(briefings: IntelligenceBriefing[]): Promise<StorageResult[]> {
    const results: StorageResult[] = [];

    for (const briefing of briefings) {
      try {
        const result = await this.store(briefing);
        results.push(result);
      } catch (error) {
        logger.logError(error, {
          context: 'storeBatch',
          briefingId: briefing.id,
        });
        results.push({
          stored: false,
          intelligence: null,
          tags: [],
          errors: [error instanceof Error ? error.message : String(error)],
        });
      }
    }

    const storedCount = results.filter((r) => r.stored).length;
    logger.info('批量存储完成', {
      total: briefings.length,
      stored: storedCount,
      discarded: briefings.length - storedCount,
    });

    return results;
  }

  /**
   * Insert INTELLIGENCE_TAG records for the given intelligence ID.
   */
  private async createTags(intelligenceId: string, tags: string[]): Promise<IntelligenceTag[]> {
    if (tags.length === 0) return [];

    const created: IntelligenceTag[] = [];

    for (const tag of tags) {
      const { rows } = await this.pool.query(
        `INSERT INTO intelligence_tag (intelligence_id, tag) VALUES ($1, $2) RETURNING *`,
        [intelligenceId, tag],
      );
      if (rows.length > 0) {
        created.push({
          id: rows[0].id as string,
          intelligenceId: rows[0].intelligence_id as string,
          tag: rows[0].tag as string,
        });
      }
    }

    return created;
  }
}

/**
 * Build a title from the briefing's facts (first sentence or truncated).
 */
function buildTitle(briefing: IntelligenceBriefing): string {
  const firstSentence = briefing.facts.split(/[。.！!？?]/)[0];
  if (firstSentence.length <= 200) return firstSentence;
  return firstSentence.slice(0, 197) + '...';
}
