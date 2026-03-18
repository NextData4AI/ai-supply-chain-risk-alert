/**
 * SupplierRepository - 供应商 CRUD + 活跃供应商查询
 *
 * Requirements: 9.1
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface Supplier {
  id: string;
  name: string;
  qichachaId: string | null;
  country: string | null;
  category: string | null;
  isActive: boolean;
  createdAt: Date;
}

export interface CreateSupplierInput {
  name: string;
  qichachaId?: string;
  country?: string;
  category?: string;
  isActive?: boolean;
}

export class SupplierRepository extends BaseRepository<Supplier> {
  constructor(pool: pg.Pool) {
    super(pool, 'supplier');
  }

  async create(input: CreateSupplierInput): Promise<Supplier> {
    const { rows } = await this.pool.query(
      `INSERT INTO supplier (name, qichacha_id, country, category, is_active)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        input.name,
        input.qichachaId ?? null,
        input.country ?? null,
        input.category ?? null,
        input.isActive ?? true,
      ],
    );
    return this.mapRow(rows[0]);
  }

  async update(id: string, input: Partial<CreateSupplierInput>): Promise<Supplier | null> {
    const fields: string[] = [];
    const values: unknown[] = [];
    let idx = 1;

    if (input.name !== undefined) { fields.push(`name = $${idx++}`); values.push(input.name); }
    if (input.qichachaId !== undefined) { fields.push(`qichacha_id = $${idx++}`); values.push(input.qichachaId); }
    if (input.country !== undefined) { fields.push(`country = $${idx++}`); values.push(input.country); }
    if (input.category !== undefined) { fields.push(`category = $${idx++}`); values.push(input.category); }
    if (input.isActive !== undefined) { fields.push(`is_active = $${idx++}`); values.push(input.isActive); }

    if (fields.length === 0) return this.findById(id);

    values.push(id);
    const { rows } = await this.pool.query(
      `UPDATE supplier SET ${fields.join(', ')} WHERE id = $${idx} RETURNING *`,
      values,
    );
    return rows.length > 0 ? this.mapRow(rows[0]) : null;
  }

  /**
   * 查询所有活跃供应商。
   */
  async findActive(): Promise<Supplier[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM supplier WHERE is_active = true ORDER BY name',
    );
    return rows.map((r) => this.mapRow(r));
  }

  protected mapRow(row: Record<string, unknown>): Supplier {
    return {
      id: row.id as string,
      name: row.name as string,
      qichachaId: row.qichacha_id as string | null,
      country: row.country as string | null,
      category: row.category as string | null,
      isActive: row.is_active as boolean,
      createdAt: new Date(row.created_at as string),
    };
  }
}
