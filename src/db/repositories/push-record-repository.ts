/**
 * PushRecordRepository - 推送记录 CRUD + 推送状态更新
 *
 * Requirements: 9.1, 8.5
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface PushRecord {
  id: string;
  pushedAt: Date;
  status: string;
  messageSummary: string | null;
  retryCount: number;
  createdAt: Date;
}

export interface CreatePushRecordInput {
  pushedAt: Date;
  status: string;
  messageSummary?: string;
  retryCount?: number;
}

export class PushRecordRepository extends BaseRepository<PushRecord> {
  constructor(pool: pg.Pool) {
    super(pool, 'push_record');
  }

  async create(input: CreatePushRecordInput): Promise<PushRecord> {
    const { rows } = await this.pool.query(
      `INSERT INTO push_record (pushed_at, status, message_summary, retry_count)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [
        input.pushedAt,
        input.status,
        input.messageSummary ?? null,
        input.retryCount ?? 0,
      ],
    );
    return this.mapRow(rows[0]);
  }

  /**
   * 更新推送状态和重试次数。
   * Requirement 8.5: 推送完成后写入推送记录
   */
  async updateStatus(id: string, status: string, retryCount?: number): Promise<boolean> {
    const fields = ['status = $1'];
    const values: unknown[] = [status];
    let idx = 2;

    if (retryCount !== undefined) {
      fields.push(`retry_count = $${idx++}`);
      values.push(retryCount);
    }

    values.push(id);
    const result = await this.pool.query(
      `UPDATE push_record SET ${fields.join(', ')} WHERE id = $${idx}`,
      values,
    );
    return (result.rowCount ?? 0) > 0;
  }

  protected mapRow(row: Record<string, unknown>): PushRecord {
    return {
      id: row.id as string,
      pushedAt: new Date(row.pushed_at as string),
      status: row.status as string,
      messageSummary: row.message_summary as string | null,
      retryCount: row.retry_count as number,
      createdAt: new Date(row.created_at as string),
    };
  }
}
