/**
 * IntelligenceRepository - 情报简报 CRUD + 全文检索 + 按日期和风险等级查询
 *
 * Requirements: 9.1, 9.2
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface Intelligence {
  id: string;
  rawDataId: string | null;
  title: string;
  facts: string;
  judgment: string;
  basis: string;
  recommendation: string;
  sourceUrl: string;
  riskLevel: string;
  category: string;
  createdAt: Date;
}

export interface CreateIntelligenceInput {
  rawDataId?: string;
  title: string;
  facts: string;
  judgment: string;
  basis: string;
  recommendation: string;
  sourceUrl: string;
  riskLevel: string;
  category: string;
}

export class IntelligenceRepository extends BaseRepository<Intelligence> {
  constructor(pool: pg.Pool) {
    super(pool, 'intelligence');
  }

  async create(input: CreateIntelligenceInput): Promise<Intelligence> {
    const { rows } = await this.pool.query(
      `INSERT INTO intelligence (raw_data_id, title, facts, judgment, basis, recommendation, source_url, risk_level, category)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING *`,
      [
        input.rawDataId ?? null,
        input.title,
        input.facts,
        input.judgment,
        input.basis,
        input.recommendation,
        input.sourceUrl,
        input.riskLevel,
        input.category,
      ],
    );
    return this.mapRow(rows[0]);
  }

  /**
   * 全文检索情报简报。
   * Requirement 9.2: 支持对情报简报内容的全文检索
   */
  async fullTextSearch(query: string): Promise<Intelligence[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM intelligence
       WHERE to_tsvector('simple', title || ' ' || facts || ' ' || judgment)
             @@ plainto_tsquery('simple', $1)
       ORDER BY created_at DESC`,
      [query],
    );
    return rows.map((r) => this.mapRow(r));
  }

  /**
   * 按日期范围查询。
   */
  async findByDateRange(startDate: Date, endDate: Date): Promise<Intelligence[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM intelligence
       WHERE created_at >= $1 AND created_at <= $2
       ORDER BY created_at DESC`,
      [startDate, endDate],
    );
    return rows.map((r) => this.mapRow(r));
  }

  /**
   * 按风险等级查询。
   */
  async findByRiskLevel(riskLevel: string): Promise<Intelligence[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM intelligence WHERE risk_level = $1 ORDER BY created_at DESC`,
      [riskLevel],
    );
    return rows.map((r) => this.mapRow(r));
  }

  /**
   * 按日期范围和风险等级组合查询。
   */
  async findByDateAndRiskLevel(startDate: Date, endDate: Date, riskLevel: string): Promise<Intelligence[]> {
    const { rows } = await this.pool.query(
      `SELECT * FROM intelligence
       WHERE created_at >= $1 AND created_at <= $2 AND risk_level = $3
       ORDER BY created_at DESC`,
      [startDate, endDate, riskLevel],
    );
    return rows.map((r) => this.mapRow(r));
  }

  protected mapRow(row: Record<string, unknown>): Intelligence {
    return {
      id: row.id as string,
      rawDataId: row.raw_data_id as string | null,
      title: row.title as string,
      facts: row.facts as string,
      judgment: row.judgment as string,
      basis: row.basis as string,
      recommendation: row.recommendation as string,
      sourceUrl: row.source_url as string,
      riskLevel: row.risk_level as string,
      category: row.category as string,
      createdAt: new Date(row.created_at as string),
    };
  }
}
