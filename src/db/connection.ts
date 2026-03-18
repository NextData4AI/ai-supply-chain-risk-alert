/**
 * PostgreSQL 连接池管理
 *
 * 提供数据库连接池的创建和管理，支持依赖注入。
 * Requirements: 9.1
 */

import pg from 'pg';
import { type AppConfig } from '../utils/config.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('db:connection');

/**
 * 创建 PostgreSQL 连接池。
 */
export function createPool(config: Pick<AppConfig, 'dbHost' | 'dbPort' | 'dbName' | 'dbUser' | 'dbPassword'>): pg.Pool {
  const pool = new pg.Pool({
    host: config.dbHost,
    port: config.dbPort,
    database: config.dbName,
    user: config.dbUser,
    password: config.dbPassword,
    max: 20,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

  pool.on('error', (err) => {
    logger.logError(err, { context: 'idle client error' });
  });

  return pool;
}

/**
 * 关闭连接池。
 */
export async function closePool(pool: pg.Pool): Promise<void> {
  await pool.end();
  logger.info('Connection pool closed');
}
