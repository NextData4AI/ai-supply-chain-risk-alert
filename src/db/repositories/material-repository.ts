/**
 * MaterialRepository - 物料表 CRUD + 按名称查询
 *
 * Requirements: 3.3, 9.1
 */

import type pg from 'pg';
import { BaseRepository } from './base-repository.js';

export interface Material {
  id: string;
  name: string;
  category: string | null;
  unit: string | null;
  createdAt: Date;
}

export interface CreateMaterialInput {
  name: string;
  category?: string;
  unit?: string;
}

export class MaterialRepository extends BaseRepository<Material> {
  constructor(pool: pg.Pool) {
    super(pool, 'material');
  }

  async create(input: CreateMaterialInput): Promise<Material> {
    const { rows } = await this.pool.query(
      `INSERT INTO material (name, category, unit)
       VALUES ($1, $2, $3)
       RETURNING *`,
      [input.name, input.category ?? null, input.unit ?? null],
    );
    return this.mapRow(rows[0]);
  }

  /**
   * 按名称查找物料（大小写不敏感）。
   */
  async findByName(name: string): Promise<Material | null> {
    const { rows } = await this.pool.query(
      'SELECT * FROM material WHERE LOWER(name) = LOWER($1)',
      [name],
    );
    return rows.length > 0 ? this.mapRow(rows[0]) : null;
  }

  /**
   * 按分类查找物料。
   */
  async findByCategory(category: string): Promise<Material[]> {
    const { rows } = await this.pool.query(
      'SELECT * FROM material WHERE category = $1 ORDER BY name',
      [category],
    );
    return rows.map((r) => this.mapRow(r));
  }

  /**
   * 查找或创建物料记录。
   * 用于价格数据关联时自动创建不存在的物料。
   */
  async findOrCreate(input: CreateMaterialInput): Promise<{ material: Material; isNew: boolean }> {
    const existing = await this.findByName(input.name);
    if (existing) {
      return { material: existing, isNew: false };
    }
    const material = await this.create(input);
    return { material, isNew: true };
  }

  protected mapRow(row: Record<string, unknown>): Material {
    return {
      id: row.id as string,
      name: row.name as string,
      category: row.category as string | null,
      unit: row.unit as string | null,
      createdAt: new Date(row.created_at as string),
    };
  }
}
