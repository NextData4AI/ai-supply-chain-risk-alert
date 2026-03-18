/**
 * DataSourceRepository - 数据源 CRUD + 连续失败次数更新
 *
 * Requirements: 9.1
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface DataSource {
  id: string;
  name: string;
  url: string;
  adapterType: string;
  category: string;
  isActive: boolean;
  lastCrawlAt: Date | null;
  consecutiveFailures: number;
  createdAt: Date;
}

export interface CreateDataSourceInput {
  name: string;
  url: string;
  adapterType: string;
  category: string;
  isActive?: boolean;
}

export class DataSourceRepository extends BaseRepository<DataSource> {
  constructor(pool: pg.Pool) {
    super(pool, 'data_source');
  }

  async create(input: CreateDataSourceInput): Promise<DataSource> {
    const { rows } = await this.pool.query(
      `INSERT INTO data_source (name, url, adapter_type, category, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        input.name,
        input.url,
        input.adapterType,
        input.category,
        input.isActive ?? true,
      ],
    );
    return this.mapRow(rows[0]);
  }

  /**
   * 记录一次成功爬取：更新 last_crawl_at 并重置 consecutive_failures。
   */
  async recordSuccess(id: string): Promise<boolean> {
    const result = await this.pool.query(
      `UPDATE data_source SET last_crawl_at = NOW(), consecutive_failures = 0 WHERE id = $1`,
      [id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  /**
   * 递增连续失败次数。
   */
  async incrementFailures(id: string): Promise<number> {
    const { rows } = await this.pool.query(
      `UPDATE data_source SET consecutive_failures = consecutive_failures + 1 WHERE id = $1
       RETURNING consecutive_failures`,
      [id],
    );
    return rows.length > 0 ? (rows[0].consecutive_failures as number) : 0;
  }

  /**
   * 查询所有活跃数据源。
   */
  async findActive(): Promise<DataSource[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM data_source WHERE is_active = true ORDER BY name',
    );
    return rows.map((r) => this.mapRow(r));
  }

  protected mapRow(row: Record<string, unknown>): DataSource {
    return {
      id: row.id as string,
      name: row.name as string,
      url: row.url as string,
      adapterType: row.adapter_type as string,
      category: row.category as string,
      isActive: row.is_active as boolean,
      lastCrawlAt: row.last_crawl_at ? new Date(row.last_crawl_at as string) : null,
      consecutiveFailures: row.consecutive_failures as number,
      createdAt: new Date(row.created_at as string),
    };
  }
}
