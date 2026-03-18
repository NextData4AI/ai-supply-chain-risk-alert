/**
 * BaseRepository - 提供通用 CRUD 操作的基类
 *
 * 所有 Repository 通过构造函数接收 Pool 实例，支持依赖注入。
 */

import type pg from 'pg';

export abstract class BaseRepository<T> {
  constructor(
    protected readonly pool: pg.Pool,
    protected readonly tableName: string,
  ) {}

  async findById(id: string): Promise<T | null> {
    const { rows } = await this.pool.query(
      `SELECT * FROM ${this.tableName} WHERE id = $1`,
      [id],
    );
    return rows.length > 0 ? this.mapRow(rows[0]) : null;
  }

  async findAll(): Promise<T[]> {
    const { rows } = await this.pool.query(`SELECT * FROM ${this.tableName}`);
    return rows.map((r) => this.mapRow(r));
  }

  async deleteById(id: string): Promise<boolean> {
    const result = await this.pool.query(
      `DELETE FROM ${this.tableName} WHERE id = $1`,
      [id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  protected abstract mapRow(row: Record<string, unknown>): T;
}
