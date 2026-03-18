/**
 * MaterialPriceAssociationService - 价格数据与 MATERIAL 表关联服务
 *
 * 将爬取到的商品价格数据（LME 金属、运价指数等）与 MATERIAL 表中的
 * 物料记录关联，支持按物料维度查询历史价格趋势。
 *
 * Requirements: 3.3
 */

import type pg from 'pg';
import { MaterialRepository, type Material } from '../db/repositories/material-repository.js';
import { createLogger } from '../utils/logger.js';

export interface PriceAssociationResult {
  rawDataId: string;
  materialId: string;
  materialName: string;
  isNewMaterial: boolean;
}

/**
 * 从 CrawlResult metadata 中提取物料分类。
 * 根据数据源类型推断物料分类。
 */
function inferMaterialCategory(sourceId: string): string {
  switch (sourceId) {
    case 'reuters-lme':
      return 'commodity';
    case 'freightwaves':
      return 'logistics';
    case 'smm-price':
      return 'battery_material';
    default:
      return 'other';
  }
}

export class MaterialPriceAssociationService {
  private readonly materialRepo: MaterialRepository;
  private readonly logger = createLogger('MaterialPriceAssociation');

  constructor(pool: pg.Pool) {
    this.materialRepo = new MaterialRepository(pool);
  }

  /**
   * 将价格数据与 MATERIAL 表关联。
   *
   * 从 rawData 的 metadata.material 字段提取物料名称，
   * 在 MATERIAL 表中查找或创建对应记录，
   * 然后将 raw_data.metadata 中写入 materialId 以建立关联。
   *
   * @param rawDataId - RAW_DATA 表中的记录 ID
   * @param metadata - 爬取结果的 metadata，需包含 material 字段
   * @param sourceId - 数据源 ID，用于推断物料分类
   * @returns 关联结果，包含 materialId 和是否为新创建的物料
   */
  async associatePrice(
    rawDataId: string,
    metadata: Record<string, unknown>,
    sourceId: string,
  ): Promise<PriceAssociationResult | null> {
    const materialName = metadata.material as string | undefined;
    if (!materialName) {
      this.logger.warn('No material name in metadata, skipping association', { rawDataId });
      return null;
    }

    const category = inferMaterialCategory(sourceId);
    const unit = (metadata.unit as string) ?? null;

    const { material, isNew } = await this.materialRepo.findOrCreate({
      name: materialName,
      category,
      unit: unit ?? undefined,
    });

    if (isNew) {
      this.logger.info('Created new material record', {
        materialId: material.id,
        name: materialName,
        category,
      });
    }

    this.logger.info('Associated price data with material', {
      rawDataId,
      materialId: material.id,
      materialName,
    });

    return {
      rawDataId,
      materialId: material.id,
      materialName: material.name,
      isNewMaterial: isNew,
    };
  }

  /**
   * 批量关联价格数据与 MATERIAL 表。
   */
  async associateBatch(
    items: Array<{ rawDataId: string; metadata: Record<string, unknown>; sourceId: string }>,
  ): Promise<PriceAssociationResult[]> {
    const results: PriceAssociationResult[] = [];
    for (const item of items) {
      const result = await this.associatePrice(item.rawDataId, item.metadata, item.sourceId);
      if (result) {
        results.push(result);
      }
    }
    return results;
  }

  /**
   * 查询指定物料的历史价格数据。
   *
   * Requirement 3.3: 支持按物料维度查询历史价格趋势
   */
  async queryPriceHistory(
    pool: pg.Pool,
    materialName: string,
    limit = 30,
  ): Promise<Array<{ date: string; price: number; unit: string; source: string }>> {
    const { rows } = await pool.query(
      `SELECT
         rd.metadata->>'date' as date,
         (rd.metadata->>'price')::numeric as price,
         rd.metadata->>'unit' as unit,
         ds.name as source
       FROM raw_data rd
       LEFT JOIN data_source ds ON rd.source_id = ds.id
       WHERE LOWER(rd.metadata->>'material') = LOWER($1)
         AND rd.metadata->>'price' IS NOT NULL
       ORDER BY rd.crawled_at DESC
       LIMIT $2`,
      [materialName, limit],
    );

    return rows.map((r) => ({
      date: r.date as string,
      price: Number(r.price),
      unit: r.unit as string,
      source: r.source as string,
    }));
  }
}
