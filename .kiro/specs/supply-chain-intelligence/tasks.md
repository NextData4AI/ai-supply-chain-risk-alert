# 实现计划：全球供应链洞察与风险预警 AI 应用

## 概述

基于 Node.js (TypeScript) 技术栈，按分层流水线架构逐步实现：项目基础设施 → 数据层 → 爬取引擎 → AI 分析 → 推送服务 → 调度集成。每个阶段包含核心实现和可选测试任务。

## 任务

- [x] 1. 项目初始化与基础设施搭建
  - [x] 1.1 初始化 TypeScript 项目结构
    - 创建 `package.json`，安装核心依赖：typescript, playwright, axios, node-cron, pg, @aws-sdk/client-bedrock-agent-runtime, dotenv, winston
    - 安装开发依赖：vitest, fast-check, @testcontainers/postgresql, msw, @types/node, @types/pg
    - 配置 `tsconfig.json`、`vitest.config.ts`
    - 创建目录结构：`src/adapters/`, `src/analysis/`, `src/push/`, `src/scheduler/`, `src/db/`, `src/utils/`, `src/__tests__/`
    - _Requirements: 9.1_

  - [x] 1.2 实现 RetryPolicy 重试策略工具类
    - 在 `src/utils/retry-policy.ts` 中实现 `RetryPolicy` 类
    - 实现指数退避延迟计算：`delay = min(baseDelayMs * 2^attempt, maxDelayMs)`
    - 支持配置 maxRetries、baseDelayMs、maxDelayMs
    - _Requirements: 1.3, 6.6, 8.4_

  - [ ]* 1.3 编写 RetryPolicy 属性测试
    - **Property 1: 重试策略指数退避正确性**
    - **Validates: Requirements 1.3, 6.6, 8.4**

  - [x] 1.4 实现日志工具类
    - 在 `src/utils/logger.ts` 中基于 winston 实现结构化日志
    - 确保错误日志包含时间戳、组件名称、错误类型和堆栈信息
    - _Requirements: 10.4_

  - [ ]* 1.5 编写错误日志完整性属性测试
    - **Property 14: 错误日志完整性**
    - **Validates: Requirements 10.4**

  - [x] 1.6 实现配置管理与密钥加密模块
    - 在 `src/utils/config.ts` 中实现配置加载（dotenv）
    - 在 `src/utils/encryption.ts` 中实现 API 密钥加密/解密（AES-256-GCM）
    - 确保密钥不以明文出现在代码或日志中
    - _Requirements: 9.5_

  - [ ]* 1.7 编写 API 密钥加密属性测试
    - **Property 13: API 密钥加密往返一致性**
    - **Validates: Requirements 9.5**

- [x] 2. 数据库层实现
  - [x] 2.1 创建数据库 Schema 迁移脚本
    - 在 `src/db/migrations/` 中创建 SQL 迁移文件，包含设计文档中所有表的 DDL
    - 包含索引创建（content_hash 唯一索引、全文检索 GIN 索引、risk_level 索引等）
    - _Requirements: 9.1, 9.2_

  - [x] 2.2 实现数据库连接池与 Repository 层
    - 在 `src/db/connection.ts` 中实现 PostgreSQL 连接池
    - 在 `src/db/repositories/` 中实现各实体的 Repository：
      - `RawDataRepository`: CRUD + 按 content_hash 去重查询
      - `IntelligenceRepository`: CRUD + 全文检索 + 按日期和风险等级查询
      - `SupplierRepository`: CRUD + 活跃供应商查询
      - `SupplierRiskRepository`: CRUD + 按供应商查询风险事件
      - `PushRecordRepository`: CRUD + 推送状态更新
      - `DataSourceRepository`: CRUD + 连续失败次数更新
    - _Requirements: 9.1, 9.2, 1.5, 8.5_

  - [ ]* 2.3 编写全文检索往返属性测试
    - **Property 12: 全文检索往返一致性**
    - 使用 testcontainers 启动 PostgreSQL 容器进行测试
    - **Validates: Requirements 9.2**

- [x] 3. 检查点 - 确保基础设施测试通过
  - 确保所有测试通过，如有问题请向用户确认。

- [x] 4. 数据采集层 - 适配器框架与数据清洗
  - [x] 4.1 实现 DataSourceAdapter 接口与 AdapterManager
    - 在 `src/adapters/adapter-manager.ts` 中实现适配器注册、统一爬取调度、状态查询
    - 在 `src/adapters/base/` 中实现 `HeadlessBrowserAdapter` 和 `HttpApiAdapter` 抽象基类
    - 集成 RetryPolicy 实现爬取失败重试
    - _Requirements: 1.3_

  - [x] 4.2 实现 DataCleaner 和 DataDeduplicator
    - 在 `src/adapters/data-cleaner.ts` 中实现数据清洗（HTML 标签去除、文本规范化）
    - 在 `src/adapters/data-deduplicator.ts` 中实现基于 content_hash 的去重逻辑
    - 实现价格数据提取（数值、单位、日期、变化幅度）
    - _Requirements: 1.5, 2.3, 2.4_

  - [ ]* 4.3 编写数据去重幂等性属性测试
    - **Property 3: 数据去重幂等性**
    - **Validates: Requirements 1.5**

  - [ ]* 4.4 编写价格数据提取属性测试
    - **Property 4: 价格数据提取完整性**
    - **Validates: Requirements 2.3**

  - [x] 4.5 实现连续失败告警机制
    - 在 `src/adapters/failure-tracker.ts` 中实现连续失败计数和告警触发
    - 当同一数据源连续 3 次失败时生成告警（含源名、URL、原因、上次成功时间）
    - _Requirements: 1.4, 10.2_

  - [ ]* 4.6 编写连续失败告警属性测试
    - **Property 2: 连续失败告警触发**
    - **Validates: Requirements 1.4**

- [x] 5. 数据采集层 - 具体适配器实现
  - [x] 5.1 实现电子元器件数据源适配器
    - `src/adapters/sources/ti-pcn-adapter.ts`: TI PCN/EOL/LTB 页面爬取
    - `src/adapters/sources/infineon-adapter.ts`: Infineon 变更管理页面爬取
    - `src/adapters/sources/octopart-adapter.ts`: Octopart API 交期和溢价查询
    - _Requirements: 1.1, 1.2_

  - [x] 5.2 实现能源材料数据源适配器
    - `src/adapters/sources/smm-price-adapter.ts`: SMM 碳酸锂等材料价格爬取
    - `src/adapters/sources/ggln-adapter.ts`: GGLN 电芯工厂动态爬取
    - _Requirements: 2.1, 2.2_

  - [x] 5.3 实现大宗商品与物流数据源适配器
    - `src/adapters/sources/reuters-adapter.ts`: 路透社 LME 金属价格爬取
    - `src/adapters/sources/freightwaves-adapter.ts`: FreightWaves 运价指数爬取
    - 实现价格数据与 MATERIAL 表的关联逻辑
    - _Requirements: 3.1, 3.2, 3.3_

  - [x] 5.4 实现合规政策数据源适配器
    - `src/adapters/sources/cbp-uflpa-adapter.ts`: CBP UFLPA 执法统计爬取
    - `src/adapters/sources/federal-register-adapter.ts`: Federal Register API/RSS 订阅
    - 实现合规数据优先级分类（基于关键词匹配）
    - _Requirements: 4.1, 4.2, 4.3_

  - [ ]* 5.5 编写合规数据优先级分类属性测试
    - **Property 6: 合规数据优先级分类**
    - **Validates: Requirements 4.3**

  - [x] 5.6 实现企查查供应商风险适配器
    - `src/adapters/sources/qichacha-adapter.ts`: 企查查 API 增量查询 + 本地缓存
    - 实现配额耗尽检测和告警
    - 实现供应商风险事件与 SUPPLIER 表的关联
    - _Requirements: 5.1, 5.2, 5.3, 5.4_

  - [ ]* 5.7 编写供应商风险缓存属性测试
    - **Property 7: 供应商风险缓存有效性**
    - **Validates: Requirements 5.4**

  - [ ]* 5.8 编写实体关联正确性属性测试
    - **Property 5: 实体关联正确性**
    - **Validates: Requirements 3.3, 5.2**

- [x] 6. 检查点 - 确保数据采集层测试通过
  - 确保所有测试通过，如有问题请向用户确认。

- [x] 7. AI 分析层实现
  - [x] 7.1 实现 AnalysisEngine（AWS Bedrock AgentCore 集成）
    - 在 `src/analysis/analysis-engine.ts` 中实现与 AWS Bedrock AgentCore 的集成
    - 构建 system prompt：FRANKLINWH 高级全球供应链风险分析师角色
    - 实现四段式简报生成（事实陈述、研判分析、判断依据、行动建议）
    - 实现风险评级（critical/attention/info）
    - 实现噪声过滤（仅保留与 FRANKLINWH 家庭储能供应链相关的情报）
    - 集成 RetryPolicy 实现 API 调用失败重试
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.6, 7.1_

  - [x] 7.2 实现 BriefingValidator 简报格式校验器
    - 在 `src/analysis/briefing-validator.ts` 中实现校验逻辑
    - 校验四段式结构完整性（facts、judgment、basis、recommendation 非空）
    - 校验 sourceUrl 非空且为有效 URL
    - 校验 riskLevel 为三个有效值之一
    - 不合规简报记录日志并丢弃
    - _Requirements: 6.2, 6.7, 7.2_

  - [ ]* 7.3 编写情报简报格式校验属性测试
    - **Property 8: 情报简报格式校验完整性**
    - **Validates: Requirements 6.2, 6.7, 7.1, 7.2**

  - [x] 7.4 实现简报存储与标签关联
    - 将通过校验的简报存储到 INTELLIGENCE 表
    - 关联 RAW_DATA 记录和 INTELLIGENCE_TAG 标签
    - _Requirements: 6.8_

- [x] 8. 推送层实现
  - [x] 8.1 实现 MarkdownFormatter
    - 在 `src/push/markdown-formatter.ts` 中实现 Markdown 格式化
    - 实现每日汇总格式化（按风险等级排序：critical → attention → info）
    - 实现单条简报格式化（含风险等级标识、标题、摘要）
    - 实现风险等级徽章格式化（●高危/●关注/●动态）
    - _Requirements: 7.4, 8.1, 8.2_

  - [ ]* 8.2 编写情报简报风险等级排序属性测试
    - **Property 10: 情报简报风险等级排序**
    - **Validates: Requirements 7.4**

  - [ ]* 8.3 编写 Markdown 格式化完整性属性测试
    - **Property 11: Markdown 格式化完整性**
    - **Validates: Requirements 8.1, 8.2**

  - [x] 8.4 实现 DingTalkPushService
    - 在 `src/push/dingtalk-push-service.ts` 中实现钉钉 Webhook 推送
    - 实现每日定时推送（汇总当日所有简报）
    - 实现高危情报即时推送
    - 集成 RetryPolicy 实现推送失败重试
    - 推送完成后写入 PUSH_RECORD 表
    - _Requirements: 7.3, 8.1, 8.3, 8.4, 8.5_

  - [ ]* 8.5 编写高危情报即时推送属性测试
    - **Property 9: 高危情报即时推送**
    - **Validates: Requirements 7.3**

- [x] 9. 调度器与流水线集成
  - [x] 9.1 实现 Scheduler 调度器
    - 在 `src/scheduler/scheduler.ts` 中基于 node-cron 实现定时任务调度
    - 配置三个定时任务：爬取（04:00）、分析（06:00）、推送（08:00）
    - 实现手动触发接口（支持 crawl/analysis/push）
    - _Requirements: 10.1, 10.3_

  - [x] 9.2 实现主流水线编排
    - 在 `src/scheduler/pipeline.ts` 中实现完整的每日流水线
    - 爬取阶段：调用 AdapterManager.crawlAll() → DataCleaner → DataDeduplicator → 存储 RAW_DATA
    - 分析阶段：读取待分析数据 → AnalysisEngine.analyzeBatch() → BriefingValidator → 存储 INTELLIGENCE
    - 推送阶段：读取当日情报 → MarkdownFormatter → DingTalkPushService.pushDaily()
    - _Requirements: 6.1, 8.1_

  - [x] 9.3 实现应用入口
    - 在 `src/index.ts` 中实现应用启动逻辑
    - 初始化数据库连接、注册所有适配器、启动调度器
    - 创建 Dockerfile 用于容器化部署
    - _Requirements: 10.3_

- [x] 10. 最终检查点 - 确保所有测试通过
  - 确保所有测试通过，如有问题请向用户确认。

## 备注

- 标记 `*` 的任务为可选测试任务，可跳过以加速 MVP 交付
- 每个任务引用了具体的需求编号，确保需求可追溯
- 检查点任务用于阶段性验证，确保增量开发的正确性
- 属性测试验证通用正确性属性，单元测试验证具体示例和边界情况
