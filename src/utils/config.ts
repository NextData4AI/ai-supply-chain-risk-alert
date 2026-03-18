/**
 * Config - 配置管理模块
 *
 * 从 .env 文件加载配置，提供类型化的配置对象。
 * 敏感配置项（API 密钥）不以明文出现在日志中。
 */

import dotenv from 'dotenv';

// 加载 .env 文件
dotenv.config();

export interface AppConfig {
  // 数据库
  dbHost: string;
  dbPort: number;
  dbName: string;
  dbUser: string;
  dbPassword: string;

  // AWS Bedrock
  awsRegion: string;
  bedrockAgentId: string;
  bedrockAgentAliasId: string;

  // 钉钉推送
  dingtalkWebhookUrl: string;
  dingtalkSecret: string;

  // 企查查 API
  qichachaApiKey: string;
  qichachaApiSecret: string;

  // Octopart API
  octopartApiKey: string;

  // 调度器
  crawlCron: string;
  analysisCron: string;
  pushCron: string;

  // 加密
  encryptionKey: string;

  // 日志
  logLevel: string;
}

function env(key: string, fallback?: string): string {
  const value = process.env[key] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

/**
 * 加载并返回应用配置。
 * 所有敏感字段从环境变量读取，不硬编码在代码中。
 */
export function loadConfig(): AppConfig {
  return {
    dbHost: env('DB_HOST', 'localhost'),
    dbPort: parseInt(env('DB_PORT', '5432'), 10),
    dbName: env('DB_NAME', 'supply_chain'),
    dbUser: env('DB_USER', 'postgres'),
    dbPassword: env('DB_PASSWORD', ''),

    awsRegion: env('AWS_REGION', 'us-east-1'),
    bedrockAgentId: env('BEDROCK_AGENT_ID', ''),
    bedrockAgentAliasId: env('BEDROCK_AGENT_ALIAS_ID', ''),

    dingtalkWebhookUrl: env('DINGTALK_WEBHOOK_URL', ''),
    dingtalkSecret: env('DINGTALK_SECRET', ''),

    qichachaApiKey: env('QICHACHA_API_KEY', ''),
    qichachaApiSecret: env('QICHACHA_API_SECRET', ''),

    octopartApiKey: env('OCTOPART_API_KEY', ''),

    crawlCron: env('CRAWL_CRON', '0 4 * * *'),
    analysisCron: env('ANALYSIS_CRON', '0 6 * * *'),
    pushCron: env('PUSH_CRON', '0 8 * * *'),

    encryptionKey: env('ENCRYPTION_KEY', ''),

    logLevel: env('LOG_LEVEL', 'info'),
  };
}

/** 需要在日志中遮蔽的配置键 */
const SENSITIVE_KEYS: ReadonlySet<string> = new Set([
  'dbPassword',
  'dingtalkSecret',
  'dingtalkWebhookUrl',
  'qichachaApiKey',
  'qichachaApiSecret',
  'octopartApiKey',
  'encryptionKey',
]);

/**
 * 返回安全的配置副本，敏感字段被遮蔽为 '***'。
 * 用于日志输出，确保密钥不以明文出现在日志中。
 */
export function safeConfigForLogging(config: AppConfig): Record<string, unknown> {
  const safe: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    safe[key] = SENSITIVE_KEYS.has(key) ? '***' : value;
  }
  return safe;
}
