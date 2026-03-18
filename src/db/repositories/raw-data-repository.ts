/**
 * RawDataRepository - 原始数据 CRUD + 按 content_hash 去重查询
 *
 * Requirements: 9.1, 1.5
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface RawData {
  id: string;
  sourceId: string | null;
  title: string | null;
  content: string | null;
  url: string | null;
  contentHash: string;
  category: string;
  metadata: Record<string, unknown>;
  status: string;
  crawledAt: Date;
  createdAt: Date;
}

export interface CreateRawDataInput {
  sourceId?: string;
  title?: string;
  content?: string;
  url?: string;
  contentHash: string;
  category: string;
  metadata?: Record<string, unknown>;
  status?: string;
  crawledAt: Date;
}

export class RawDataRepository extends BaseRepository<RawData> {
  constructor(pool: pg.Pool) {
    super(pool, 'raw_data');
  }

  async create(input: CreateRawDataInput): Promise<RawData> {
    const { rows } = await this.pool.query(
      `INSERT INTO raw_data (source_id, title, content, url, content_hash, category, metadata, status, crawled_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        input.sourceId ?? null,
        input.title ?? null,
        input.content ?? null,
        input.url ?? null,
        input.contentHash,
        input.category,
        JSON.stringify(input.metadata ?? {}),
        input.status ?? 'pending',
        input.crawledAt,
      ],
    );
    return this.mapRow(rows[0]);
  }

  /**
   * 按 content_hash 查找，用于去重判断。
   * Requirement 1.5: 确保同一通知不会重复入库
   */
  async findByContentHash(contentHash: string): Promise<RawData | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM raw_data WHERE content_hash = $1',
      [contentHash],
    );
    return rows.length > 0 ? this.mapRow(rows[0]) : null;
  }

  /**
   * 仅在 content_hash 不存在时插入，返回是否为新记录。
   */
  async upsertByHash(input: CreateRawDataInput): Promise<{ data: RawData; isNew: boolean }> {
    const existing = await this.findByContentHash(input.contentHash);
    if (existing) {
      return { data: existing, isNew: false };
    }
    const data = await this.create(input);
    return { data, isNew: true };
  }

  async findByStatus(status: string): Promise<RawData[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM raw_data WHERE status = $1 ORDER BY crawled_at DESC',
      [status],
    );
    return rows.map((r) => this.mapRow(r));
  }

  async updateStatus(id: string, status: string): Promise<boolean> {
    const result = await this.pool.query(
      'UPDATE raw_data SET status = $1 WHERE id = $2',
      [status, id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  protected mapRow(row: Record<string, unknown>): RawData {
    return {
      id: row.id as string,
      sourceId: row.source_id as string | null,
      title: row.title as string | null,
      content: row.content as string | null,
      url: row.url as string | null,
      contentHash: row.content_hash as string,
      category: row.category as string,
      metadata: (row.metadata ?? {}) as Record<string, unknown>,
      status: row.status as string,
      crawledAt: new Date(row.crawled_at as string),
      createdAt: new Date(row.created_at as string),
    };
  }
}
