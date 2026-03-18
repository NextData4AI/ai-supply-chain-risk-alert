/**
 * 全球供应链洞察与风险预警 AI 应用 - 应用入口
 * Supply Chain Intelligence & Risk Alert System
 *
 * 启动流程：
 * 1. 加载配置
 * 2. 初始化数据库连接池并运行迁移
 * 3. 创建所有 Repository
 * 4. 创建并注册所有数据源适配器
 * 5. 创建分析引擎、校验器、存储服务
 * 6. 创建推送服务
 * 7. 创建 Pipeline 和 Scheduler
 * 8. 启动调度器
 * 9. 处理优雅关闭
 *
 * Requirements: 10.3
 */

import { loadConfig, safeConfigForLogging } from './utils/config.js';
import { createLogger } from './utils/logger.js';
import { createPool, closePool } from './db/connection.js';
import { runMigrations } from './db/migrations/run-migrations.js';

// Repositories
import {
  RawDataRepository,
  IntelligenceRepository,
  SupplierRepository,
  SupplierRiskRepository,
  PushRecordRepository,
  DataSourceRepository,
  MaterialRepository,
} from './db/repositories/index.js';

// Adapters
import { AdapterManager } from './adapters/adapter-manager.js';
import { DataCleaner } from './adapters/data-cleaner.js';
import { DataDeduplicator } from './adapters/data-deduplicator.js';
import { TiPcnAdapter } from './adapters/sources/ti-pcn-adapter.js';
import { InfineonAdapter } from './adapters/sources/infineon-adapter.js';
import { OctopartAdapter } from './adapters/sources/octopart-adapter.js';
import { SmmPriceAdapter } from './adapters/sources/smm-price-adapter.js';
import { GglnAdapter } from './adapters/sources/ggln-adapter.js';
import { ReutersAdapter } from './adapters/sources/reuters-adapter.js';
import { FreightWavesAdapter } from './adapters/sources/freightwaves-adapter.js';
import { CbpUflpaAdapter } from './adapters/sources/cbp-uflpa-adapter.js';
import { FederalRegisterAdapter } from './adapters/sources/federal-register-adapter.js';
import { QiChaChaAdapter } from './adapters/sources/qichacha-adapter.js';

// Analysis
import { AnalysisEngine } from './analysis/analysis-engine.js';
import { BriefingValidator } from './analysis/briefing-validator.js';
import { BriefingStorageService } from './analysis/briefing-storage.js';

// Push
import { DingTalkPushService } from './push/dingtalk-push-service.js';

// Scheduler & Pipeline
import { Scheduler } from './scheduler/scheduler.js';
import { Pipeline } from './scheduler/pipeline.js';

export const APP_NAME = 'supply-chain-intelligence';

const logger = createLogger('App');

async function main(): Promise<void> {
  logger.info(`Starting ${APP_NAME}...`);

  // 1. 加载配置
  const config = loadConfig();
  logger.info('Configuration loaded', safeConfigForLogging(config));

  // 2. 初始化数据库连接池
  const pool = createPool(config);
  logger.info('Database connection pool created');

  // 运行数据库迁移
  try {
    const migrations = await runMigrations(pool);
    if (migrations.length > 0) {
      logger.info('Database migrations applied', { migrations });
    } else {
      logger.info('Database schema is up to date');
    }
  } catch (err) {
    logger.logError(err, { context: 'runMigrations' });
    throw err;
  }

  // 3. 创建所有 Repository
  const rawDataRepo = new RawDataRepository(pool);
  const intelligenceRepo = new IntelligenceRepository(pool);
  const supplierRepo = new SupplierRepository(pool);
  const supplierRiskRepo = new SupplierRiskRepository(pool);
  const pushRecordRepo = new PushRecordRepository(pool);
  const dataSourceRepo = new DataSourceRepository(pool);
  const materialRepo = new MaterialRepository(pool);

  logger.info('Repositories initialized');

  // 4. 创建并注册所有数据源适配器
  const adapterManager = new AdapterManager({ maxRetries: 3, baseDelayMs: 1000, maxDelayMs: 30000 });

  // 电子元器件适配器
  adapterManager.registerAdapter(new TiPcnAdapter());
  adapterManager.registerAdapter(new InfineonAdapter());
  adapterManager.registerAdapter(new OctopartAdapter({ apiKey: config.octopartApiKey }));

  // 能源材料适配器
  adapterManager.registerAdapter(new SmmPriceAdapter());
  adapterManager.registerAdapter(new GglnAdapter());

  // 大宗商品与物流适配器
  adapterManager.registerAdapter(new ReutersAdapter());
  adapterManager.registerAdapter(new FreightWavesAdapter());

  // 合规政策适配器
  adapterManager.registerAdapter(new CbpUflpaAdapter());
  adapterManager.registerAdapter(new FederalRegisterAdapter());

  // 企查查供应商风险适配器
  adapterManager.registerAdapter(new QiChaChaAdapter({
    apiKey: config.qichachaApiKey,
    apiSecret: config.qichachaApiSecret,
    supplierProvider: () => supplierRepo.findActive(),
    onRiskEventsFound: async (events) => {
      for (const event of events) {
        await supplierRiskRepo.create(event);
      }
    },
    onQuotaExhausted: (status) => {
      logger.warn('QiChaCha API quota exhausted', { status });
    },
  }));

  logger.info('Adapters registered', { count: adapterManager.adapterCount });

  // 5. 创建分析引擎、校验器、存储服务
  const analysisEngine = new AnalysisEngine({
    region: config.awsRegion,
    agentId: config.bedrockAgentId,
    agentAliasId: config.bedrockAgentAliasId,
    maxRetries: 3,
    retryBaseDelayMs: 1000,
  });

  const briefingValidator = new BriefingValidator();
  const briefingStorage = new BriefingStorageService(intelligenceRepo, pool, briefingValidator);

  logger.info('Analysis engine and briefing services initialized');

  // 6. 创建推送服务
  const dingTalkPushService = new DingTalkPushService(
    {
      webhookUrl: config.dingtalkWebhookUrl,
      secret: config.dingtalkSecret,
      maxRetries: 3,
    },
    pushRecordRepo,
  );

  logger.info('DingTalk push service initialized');

  // 7. 创建 Pipeline
  const dataCleaner = new DataCleaner();
  const dataDeduplicator = new DataDeduplicator(rawDataRepo);

  const pipeline = new Pipeline({
    adapterManager,
    dataCleaner,
    dataDeduplicator,
    rawDataRepository: rawDataRepo,
    intelligenceRepository: intelligenceRepo,
    analysisEngine,
    briefingValidator,
    briefingStorage,
    dingTalkPushService,
  });

  // 8. 创建并启动 Scheduler
  const scheduler = new Scheduler(
    {
      crawlCron: config.crawlCron,
      analysisCron: config.analysisCron,
      pushCron: config.pushCron,
    },
    {
      crawl: () => pipeline.runCrawlStage().then(() => {}),
      analysis: () => pipeline.runAnalysisStage().then(() => {}),
      push: () => pipeline.runPushStage().then(() => {}),
    },
  );

  scheduler.start();
  logger.info('Scheduler started — application is running');

  // 9. 优雅关闭处理
  const shutdown = async (signal: string) => {
    logger.info(`Received ${signal}, shutting down gracefully...`);
    try {
      scheduler.stop();
      await closePool(pool);
      logger.info('Shutdown complete');
      process.exit(0);
    } catch (err) {
      logger.logError(err, { context: 'shutdown' });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  logger.logError(err, { context: 'main' });
  process.exit(1);
});
