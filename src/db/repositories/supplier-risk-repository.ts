/**
 * SupplierRiskRepository - 供应商风险 CRUD + 按供应商查询风险事件
 *
 * Requirements: 9.1
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface SupplierRisk {
  id: string;
  supplierId: string;
  riskType: string;
  description: string | null;
  severity: string | null;
  source: string | null;
  eventDate: Date | null;
  createdAt: Date;
}

export interface CreateSupplierRiskInput {
  supplierId: string;
  riskType: string;
  description?: string;
  severity?: string;
  source?: string;
  eventDate?: Date;
}

export class SupplierRiskRepository extends BaseRepository<SupplierRisk> {
  constructor(pool: pg.Pool) {
    super(pool, 'supplier_risk');
  }

  async create(input: CreateSupplierRiskInput): Promise<SupplierRisk> {
    const { rows } = await this.pool.query(
      `INSERT INTO supplier_risk (supplier_id, risk_type, description, severity, source, event_date)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        input.supplierId,
        input.riskType,
        input.description ?? null,
        input.severity ?? null,
        input.source ?? null,
        input.eventDate ?? null,
      ],
    );
    return this.mapRow(rows[0]);
  }

  /**
   * 按供应商 ID 查询所有风险事件。
   */
  async findBySupplierId(supplierId: string): Promise<SupplierRisk[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM supplier_risk WHERE supplier_id = $1 ORDER BY event_date DESC NULLS LAST',
      [supplierId],
    );
    return rows.map((r) => this.mapRow(r));
  }

  protected mapRow(row: Record<string, unknown>): SupplierRisk {
    return {
      id: row.id as string,
      supplierId: row.supplier_id as string,
      riskType: row.risk_type as string,
      description: row.description as string | null,
      severity: row.severity as string | null,
      source: row.source as string | null,
      eventDate: row.event_date ? new Date(row.event_date as string) : null,
      createdAt: new Date(row.created_at as string),
    };
  }
}
