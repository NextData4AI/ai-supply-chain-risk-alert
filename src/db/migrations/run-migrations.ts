import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * 简易迁移运行器：按文件名顺序执行 SQL 迁移文件。
 * 使用 _migrations 表记录已执行的迁移，避免重复执行。
 */
export async function runMigrations(pool: pg.Pool): Promise<string[]> {
  const client = await pool.connect();
  try {
    // 创建迁移记录表
    await client.query(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id SERIAL PRIMARY KEY,
        name VARCHAR(255) NOT NULL UNIQUE,
        applied_at TIMESTAMP DEFAULT NOW()
      );
    `);

    // 获取已执行的迁移
    const { rows: applied } = await client.query('SELECT name FROM _migrations ORDER BY id');
    const appliedSet = new Set(applied.map((r: { name: string }) => r.name));

    // 读取迁移文件
    const files = readdirSync(__dirname)
      .filter(f => f.endsWith('.sql'))
      .sort();

    const executed: string[] = [];

    for (const file of files) {
      if (appliedSet.has(file)) continue;

      const sql = readFileSync(join(__dirname, file), 'utf-8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO _migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        executed.push(file);
      } catch (err) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }

    return executed;
  } finally {
    client.release();
  }
}
