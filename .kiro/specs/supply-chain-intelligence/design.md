# 设计文档：全球供应链洞察与风险预警 AI 应用

## 概述

本系统为 FRANKLINWH 构建一个全球供应链智能监控与风险预警平台。系统采用定时调度 + 爬取引擎 + AI 分析 + 消息推送的流水线架构，每日自动从 10-15 个核心数据源采集供应链相关数据，通过 AWS Bedrock AgentCore 进行智能分析生成四段式情报简报，并通过钉钉机器人推送给采购团队。

技术栈选择：
- 运行时：Node.js (TypeScript)
- 爬取引擎：Playwright（无头浏览器）+ Axios（HTTP API）
- AI 分析：AWS Bedrock AgentCore（Claude 模型）
- 数据库：PostgreSQL + pg_trgm（全文检索）
- 调度器：node-cron
- 消息推送：钉钉机器人 Webhook
- 部署：Docker 容器化

## 架构

系统采用分层流水线架构，各层职责清晰、松耦合：

```mermaid
graph TB
    subgraph 调度层
        SCH[Scheduler<br/>node-cron]
    end

    subgraph 数据采集层
        AM[AdapterManager<br/>适配器管理器]
        HA[HeadlessBrowserAdapter<br/>无头浏览器适配器]
        AA[HttpApiAdapter<br/>HTTP API 适配器]
        QA[QiChaChaAdapter<br/>企查查适配器]
    end

    subgraph 数据处理层
        DC[DataCleaner<br/>数据清洗器]
        DD[DataDeduplicator<br/>数据去重器]
    end

    subgraph AI 分析层
        AE[AnalysisEngine<br/>AWS Bedrock AgentCore]
        BV[BriefingValidator<br/>简报格式校验器]
        RR[RiskRater<br/>风险评级器]
    end

    subgraph 推送层
        DPS[DingTalkPushService<br/>钉钉推送服务]
        MF[MarkdownFormatter<br/>Markdown 格式化器]
    end

    subgraph 数据层
        DB[(PostgreSQL)]
    end

    SCH --> AM
    AM --> HA
    AM --> AA
    AM --> QA
    HA --> DC
    AA --> DC
    QA --> DC
    DC --> DD
    DD --> DB
    DB --> AE
    AE --> BV
    BV --> RR
    RR --> DB
    DB --> DPS
    DPS --> MF
    MF -->|Webhook| DT[钉钉群组]
```

### 每日执行流程

```mermaid
sequenceDiagram
    participant S as Scheduler
    participant C as CrawlerEngine
    participant DB as PostgreSQL
    participant AI as BedrockAgentCore
    participant V as BriefingValidator
    participant D as DingTalkPush

    S->>C: 触发每日爬取 (04:00)
    loop 每个数据源
        C->>C: 执行适配器爬取
        alt 爬取成功
            C->>DB: 存储 RAW_DATA
        else 爬取失败
            C->>C: 指数退避重试 (最多3次)
            C->>DB: 记录失败日志
        end
    end
    
    S->>AI: 触发 AI 分析 (06:00)
    loop 每条待分析数据
        DB->>AI: 读取清洗后数据
        AI->>AI: 生成四段式简报 + 风险评级
        AI->>V: 校验简报格式
        alt 格式合规
            V->>DB: 存储 INTELLIGENCE
        else 格式不合规
            V->>DB: 记录日志，丢弃
        end
    end

    S->>D: 触发每日推送 (08:00)
    DB->>D: 读取当日情报
    D->>D: 按风险等级排序，格式化 Markdown
    D-->>钉钉群组: Webhook 推送
    D->>DB: 记录 PUSH_RECORD
```

## 组件与接口

### 1. Scheduler（调度器）

负责编排所有定时任务的执行。

```typescript
interface SchedulerConfig {
  crawlCron: string;       // 爬取任务 cron 表达式，默认 "0 4 * * *"
  analysisCron: string;    // 分析任务 cron 表达式，默认 "0 6 * * *"
  pushCron: string;        // 推送任务 cron 表达式，默认 "0 8 * * *"
}

class Scheduler {
  constructor(config: SchedulerConfig);
  start(): void;
  stop(): void;
  triggerManual(taskType: 'crawl' | 'analysis' | 'push'): Promise<void>;
}
```

### 2. AdapterManager（适配器管理器）

管理所有数据源适配器，统一调度爬取任务。

```typescript
interface CrawlResult {
  sourceId: string;
  sourceName: string;
  rawContent: string;
  url: string;
  crawledAt: Date;
  category: Category;
  metadata: Record<string, unknown>;
}

interface DataSourceAdapter {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly category: Category;
  crawl(): Promise<CrawlResult[]>;
  healthCheck(): Promise<boolean>;
}

class AdapterManager {
  registerAdapter(adapter: DataSourceAdapter): void;
  crawlAll(): Promise<CrawlSummary>;
  crawlBySource(sourceId: string): Promise<CrawlResult[]>;
  getAdapterStatus(): AdapterStatus[];
}
```

### 3. 具体适配器实现

```typescript
// 无头浏览器适配器基类
abstract class HeadlessBrowserAdapter implements DataSourceAdapter {
  protected browser: Browser;
  abstract readonly sourceId: string;
  abstract readonly sourceName: string;
  abstract readonly category: Category;
  abstract readonly targetUrl: string;
  
  abstract extractData(page: Page): Promise<CrawlResult[]>;
  
  async crawl(): Promise<CrawlResult[]> {
    // 启动浏览器 -> 导航到目标页 -> 提取数据 -> 关闭浏览器
  }
}

// TI PCN 适配器
class TiPcnAdapter extends HeadlessBrowserAdapter { /* ... */ }
// Infineon 适配器
class InfineonAdapter extends HeadlessBrowserAdapter { /* ... */ }
// SMM 材料价格适配器
class SmmPriceAdapter extends HeadlessBrowserAdapter { /* ... */ }
// GGLN 电芯动态适配器
class GglnAdapter extends HeadlessBrowserAdapter { /* ... */ }
// CBP UFLPA 适配器
class CbpUflpaAdapter extends HeadlessBrowserAdapter { /* ... */ }
// Reuters 适配器
class ReutersAdapter extends HeadlessBrowserAdapter { /* ... */ }
// FreightWaves 适配器
class FreightWavesAdapter extends HeadlessBrowserAdapter { /* ... */ }

// HTTP API 适配器基类
abstract class HttpApiAdapter implements DataSourceAdapter {
  protected httpClient: AxiosInstance;
  abstract readonly sourceId: string;
  abstract readonly sourceName: string;
  abstract readonly category: Category;
  abstract readonly apiBaseUrl: string;
  
  abstract fetchData(): Promise<CrawlResult[]>;
  
  async crawl(): Promise<CrawlResult[]> {
    // HTTP 请求 -> 解析响应 -> 返回结果
  }
}

// Octopart API 适配器
class OctopartAdapter extends HttpApiAdapter { /* ... */ }
// Federal Register API 适配器
class FederalRegisterAdapter extends HttpApiAdapter { /* ... */ }
// 企查查 API 适配器
class QiChaChaAdapter extends HttpApiAdapter {
  private cache: Map<string, SupplierRiskCache>;
  async querySupplierRisk(supplierId: string): Promise<SupplierRisk[]>;
  async queryIncremental(since: Date): Promise<SupplierRisk[]>;
}
```

### 4. DataCleaner（数据清洗器）

```typescript
interface CleanedData {
  sourceId: string;
  title: string;
  content: string;
  url: string;
  category: Category;
  crawledAt: Date;
  contentHash: string;  // 用于去重
  metadata: Record<string, unknown>;
}

class DataCleaner {
  clean(raw: CrawlResult): CleanedData;
  normalize(data: CleanedData): CleanedData;
}

class DataDeduplicator {
  isDuplicate(data: CleanedData): Promise<boolean>;
  markProcessed(data: CleanedData): Promise<void>;
}
```

### 5. AnalysisEngine（AI 分析引擎）

基于 AWS Bedrock AgentCore 构建。

```typescript
interface IntelligenceBriefing {
  id: string;
  rawDataId: string;
  facts: string;           // 事实陈述
  judgment: string;        // 研判分析
  basis: string;           // 判断依据
  recommendation: string;  // 行动建议
  sourceUrl: string;
  riskLevel: RiskLevel;
  category: Category;
  tags: string[];
  createdAt: Date;
}

enum RiskLevel {
  CRITICAL = 'critical',   // ●高危
  ATTENTION = 'attention', // ●关注
  INFO = 'info'            // ●动态
}

type Category = 
  | 'component_pcn' | 'component_leadtime' | 'component_price'
  | 'battery_material' | 'commodity' | 'compliance'
  | 'supplier_risk' | 'competitor' | 'logistics' | 'disaster';

class AnalysisEngine {
  constructor(bedrockConfig: BedrockAgentCoreConfig);
  
  async analyze(cleanedData: CleanedData): Promise<IntelligenceBriefing | null>;
  async analyzeBatch(dataList: CleanedData[]): Promise<IntelligenceBriefing[]>;
}

interface BedrockAgentCoreConfig {
  region: string;
  agentId: string;
  agentAliasId: string;
  maxRetries: number;       // 默认 3
  retryBaseDelayMs: number; // 默认 1000
}
```

### 6. BriefingValidator（简报格式校验器）

```typescript
interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

class BriefingValidator {
  validate(briefing: IntelligenceBriefing): ValidationResult;
  hasAllSections(briefing: IntelligenceBriefing): boolean;
  hasSourceUrl(briefing: IntelligenceBriefing): boolean;
  hasValidRiskLevel(briefing: IntelligenceBriefing): boolean;
}
```

### 7. DingTalkPushService（钉钉推送服务）

```typescript
interface PushRecord {
  id: string;
  pushedAt: Date;
  status: 'success' | 'failed';
  briefingIds: string[];
  messageSummary: string;
  retryCount: number;
}

interface DingTalkConfig {
  webhookUrl: string;
  secret: string;
  maxRetries: number;  // 默认 3
}

class DingTalkPushService {
  constructor(config: DingTalkConfig);
  
  async pushDaily(briefings: IntelligenceBriefing[]): Promise<PushRecord>;
  async pushUrgent(briefing: IntelligenceBriefing): Promise<PushRecord>;
}

class MarkdownFormatter {
  formatDailyDigest(briefings: IntelligenceBriefing[]): string;
  formatSingleBriefing(briefing: IntelligenceBriefing): string;
  formatRiskBadge(level: RiskLevel): string;
}
```

### 8. RetryPolicy（重试策略）

```typescript
interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

class RetryPolicy {
  constructor(config: RetryConfig);
  
  async execute<T>(fn: () => Promise<T>): Promise<T>;
  calculateDelay(attempt: number): number;
}
```

## 数据模型

### ER 关系图

```mermaid
erDiagram
    DATA_SOURCE ||--o{ RAW_DATA : produces
    RAW_DATA ||--o| INTELLIGENCE : generates
    INTELLIGENCE ||--o{ INTELLIGENCE_TAG : has
    SUPPLIER ||--o{ SUPPLIER_RISK : has
    SUPPLIER ||--o{ SUPPLIER_MATERIAL : supplies
    MATERIAL ||--o{ SUPPLIER_MATERIAL : supplied_by
    INTELLIGENCE ||--o{ PUSH_RECORD_ITEM : included_in
    PUSH_RECORD ||--o{ PUSH_RECORD_ITEM : contains
    KEYWORD_LIBRARY ||--o{ KEYWORD_ENTRY : contains

    DATA_SOURCE {
        uuid id PK
        string name
        string url
        string adapter_type
        string category
        boolean is_active
        timestamp last_crawl_at
        int consecutive_failures
        timestamp created_at
    }

    RAW_DATA {
        uuid id PK
        uuid source_id FK
        string title
        text content
        string url
        string content_hash
        string category
        jsonb metadata
        string status
        timestamp crawled_at
        timestamp created_at
    }

    INTELLIGENCE {
        uuid id PK
        uuid raw_data_id FK
        string title
        text facts
        text judgment
        text basis
        text recommendation
        string source_url
        string risk_level
        string category
        timestamp created_at
    }

    INTELLIGENCE_TAG {
        uuid id PK
        uuid intelligence_id FK
        string tag
    }

    SUPPLIER {
        uuid id PK
        string name
        string qichacha_id
        string country
        string category
        boolean is_active
        timestamp created_at
    }

    SUPPLIER_RISK {
        uuid id PK
        uuid supplier_id FK
        string risk_type
        string description
        string severity
        string source
        timestamp event_date
        timestamp created_at
    }

    MATERIAL {
        uuid id PK
        string name
        string category
        string unit
        timestamp created_at
    }

    SUPPLIER_MATERIAL {
        uuid id PK
        uuid supplier_id FK
        uuid material_id FK
    }

    PUSH_RECORD {
        uuid id PK
        timestamp pushed_at
        string status
        text message_summary
        int retry_count
        timestamp created_at
    }

    PUSH_RECORD_ITEM {
        uuid id PK
        uuid push_record_id FK
        uuid intelligence_id FK
    }

    KEYWORD_LIBRARY {
        uuid id PK
        string name
        string description
        timestamp created_at
    }

    KEYWORD_ENTRY {
        uuid id PK
        uuid library_id FK
        string keyword
        string category
    }
```

### 核心表结构

```sql
-- 数据源配置表
CREATE TABLE data_source (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    url TEXT NOT NULL,
    adapter_type VARCHAR(50) NOT NULL,
    category VARCHAR(50) NOT NULL,
    is_active BOOLEAN DEFAULT true,
    last_crawl_at TIMESTAMP,
    consecutive_failures INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 原始数据表
CREATE TABLE raw_data (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    source_id UUID REFERENCES data_source(id),
    title VARCHAR(500),
    content TEXT,
    url TEXT,
    content_hash VARCHAR(64) NOT NULL,
    category VARCHAR(50) NOT NULL,
    metadata JSONB DEFAULT '{}',
    status VARCHAR(20) DEFAULT 'pending',
    crawled_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE UNIQUE INDEX idx_raw_data_hash ON raw_data(content_hash);
CREATE INDEX idx_raw_data_status ON raw_data(status);

-- 情报简报表
CREATE TABLE intelligence (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    raw_data_id UUID REFERENCES raw_data(id),
    title VARCHAR(500) NOT NULL,
    facts TEXT NOT NULL,
    judgment TEXT NOT NULL,
    basis TEXT NOT NULL,
    recommendation TEXT NOT NULL,
    source_url TEXT NOT NULL,
    risk_level VARCHAR(20) NOT NULL CHECK (risk_level IN ('critical', 'attention', 'info')),
    category VARCHAR(50) NOT NULL,
    created_at TIMESTAMP DEFAULT NOW()
);
CREATE INDEX idx_intelligence_risk ON intelligence(risk_level);
CREATE INDEX idx_intelligence_created ON intelligence(created_at);

-- 全文检索索引
CREATE INDEX idx_intelligence_fulltext ON intelligence 
    USING gin(to_tsvector('simple', title || ' ' || facts || ' ' || judgment));

-- 情报标签表
CREATE TABLE intelligence_tag (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    intelligence_id UUID REFERENCES intelligence(id),
    tag VARCHAR(100) NOT NULL
);

-- 供应商表
CREATE TABLE supplier (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    qichacha_id VARCHAR(100),
    country VARCHAR(50),
    category VARCHAR(50),
    is_active BOOLEAN DEFAULT true,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 供应商风险表
CREATE TABLE supplier_risk (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id UUID REFERENCES supplier(id),
    risk_type VARCHAR(50) NOT NULL,
    description TEXT,
    severity VARCHAR(20),
    source VARCHAR(200),
    event_date TIMESTAMP,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 物料表
CREATE TABLE material (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(200) NOT NULL,
    category VARCHAR(50),
    unit VARCHAR(20),
    created_at TIMESTAMP DEFAULT NOW()
);

-- 供应商-物料关联表
CREATE TABLE supplier_material (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    supplier_id UUID REFERENCES supplier(id),
    material_id UUID REFERENCES material(id),
    UNIQUE(supplier_id, material_id)
);

-- 推送记录表
CREATE TABLE push_record (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pushed_at TIMESTAMP NOT NULL,
    status VARCHAR(20) NOT NULL,
    message_summary TEXT,
    retry_count INT DEFAULT 0,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 推送记录-情报关联表
CREATE TABLE push_record_item (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    push_record_id UUID REFERENCES push_record(id),
    intelligence_id UUID REFERENCES intelligence(id)
);

-- 关键词库
CREATE TABLE keyword_library (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    description TEXT,
    created_at TIMESTAMP DEFAULT NOW()
);

-- 关键词条目
CREATE TABLE keyword_entry (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    library_id UUID REFERENCES keyword_library(id),
    keyword VARCHAR(200) NOT NULL,
    category VARCHAR(50)
);
```


## 正确性属性

*正确性属性是指在系统所有有效执行中都应成立的特征或行为——本质上是关于系统应该做什么的形式化陈述。属性作为人类可读规范与机器可验证正确性保证之间的桥梁。*

### Property 1: 重试策略指数退避正确性

*For any* 失败的操作和重试配置（maxRetries=3），RetryPolicy 应精确执行 3 次重试，且每次重试的延迟时间应遵循指数退避公式（delay = baseDelay * 2^attempt），延迟时间不超过 maxDelay。

**Validates: Requirements 1.3, 6.6, 8.4**

### Property 2: 连续失败告警触发

*For any* 数据源，当其连续失败次数达到 3 次时，系统应生成一条告警，且告警内容包含数据源名称、URL、失败原因和上次成功时间四个必要字段。连续失败次数少于 3 次时不应触发告警。

**Validates: Requirements 1.4**

### Property 3: 数据去重幂等性

*For any* 爬取结果集合，将同一条数据处理两次后，数据库中该数据的记录数应与处理一次时相同。即 deduplicate(deduplicate(data)) 的结果等同于 deduplicate(data)。

**Validates: Requirements 1.5**

### Property 4: 价格数据提取完整性

*For any* 包含价格信息的原始爬取数据，DataCleaner 提取后的 CleanedData 应包含非空的价格数值（number 类型）、单位（string 类型）、日期（Date 类型）字段。缺失关键字段的数据应被标记为"待人工审核"。

**Validates: Requirements 2.3**

### Property 5: 实体关联正确性

*For any* 爬取到的价格数据或供应商风险事件，当数据包含有效的物料标识符或供应商标识符时，系统应将其正确关联到对应的 MATERIAL 或 SUPPLIER 记录。关联后的外键引用应指向存在的记录。

**Validates: Requirements 3.3, 5.2**

### Property 6: 合规数据优先级分类

*For any* 爬取到的合规政策数据，当其内容包含 FRANKLINWH 供应链相关关键词（电池、电子元器件、储能设备、lithium、battery、energy storage 等）时，该数据应被标记为高优先级。不包含相关关键词的数据不应被标记为高优先级。

**Validates: Requirements 4.3**

### Property 7: 供应商风险缓存有效性

*For any* 供应商风险查询序列，对于已缓存且未过期的供应商风险数据，后续查询应直接返回缓存结果而不发起新的 API 调用。缓存命中时的 API 调用次数应为 0。

**Validates: Requirements 5.4**

### Property 8: 情报简报格式校验完整性

*For any* IntelligenceBriefing 对象，BriefingValidator 应验证以下条件全部满足：facts、judgment、basis、recommendation 四个字段均非空；sourceUrl 字段非空且为有效 URL；riskLevel 字段值为 'critical'、'attention' 或 'info' 之一。任一条件不满足时，校验结果应为无效。

**Validates: Requirements 6.2, 6.7, 7.1, 7.2**

### Property 9: 高危情报即时推送

*For any* 风险等级为 'critical' 的情报简报，DingTalkPushService 应在简报生成后立即触发推送调用，而非等待每日定时推送。风险等级为 'attention' 或 'info' 的简报不应触发即时推送。

**Validates: Requirements 7.3**

### Property 10: 情报简报风险等级排序

*For any* 情报简报列表，经 MarkdownFormatter.formatDailyDigest 格式化后，简报的出现顺序应严格按风险等级从高到低排列：critical 在 attention 之前，attention 在 info 之前。

**Validates: Requirements 7.4**

### Property 11: Markdown 格式化完整性

*For any* 情报简报列表，MarkdownFormatter 生成的 Markdown 字符串应包含每条简报的风险等级标识（●高危/●关注/●动态）、简报标题和内容摘要。生成的字符串应为有效的 Markdown 格式。

**Validates: Requirements 8.1, 8.2**

### Property 12: 全文检索往返一致性

*For any* 已存储的情报简报，使用该简报标题中的关键词进行全文检索，检索结果应包含该简报。

**Validates: Requirements 9.2**

### Property 13: API 密钥加密存储

*For any* 包含 API 密钥的配置项，存储后的密文不应包含原始明文密钥。解密后的值应与原始密钥一致（加密-解密往返一致性）。

**Validates: Requirements 9.5**

### Property 14: 错误日志完整性

*For any* 系统组件抛出的异常，记录的错误日志应包含时间戳、组件名称、错误类型和堆栈信息四个字段，且所有字段均非空。

**Validates: Requirements 10.4**

## 错误处理

### 爬取层错误处理

| 错误场景 | 处理策略 | 对应需求 |
|---------|---------|---------|
| 单个数据源不可达 | 指数退避重试 3 次 → 记录日志 → 跳过 → 继续其他源 | 1.3 |
| 同一源连续 3 次失败 | 触发实时告警（含源名、URL、原因、上次成功时间） | 1.4 |
| 所有数据源不可达 | 告警运维群组 + 支持手动重试 | 4.4, 10.2 |
| 价格数据格式异常 | 标记"待人工审核" + 记录异常日志 | 2.4 |
| 企查查 API 配额耗尽 | 暂停查询 + 推送配额告警 + 下一周期继续 | 5.3 |

### AI 分析层错误处理

| 错误场景 | 处理策略 | 对应需求 |
|---------|---------|---------|
| Bedrock API 调用失败 | 指数退避重试 3 次 → 标记"待分析" → 下一周期重试 | 6.6 |
| 简报格式不合规 | 记录日志 → 丢弃简报 → 不推送 | 6.7 |

### 推送层错误处理

| 错误场景 | 处理策略 | 对应需求 |
|---------|---------|---------|
| 钉钉推送失败 | 重试 3 次 → 标记"推送失败" → 记录日志 | 8.4 |

### 统一重试策略

所有重试均使用 `RetryPolicy` 类，配置如下：

```typescript
const defaultRetryConfig: RetryConfig = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000
};
// 延迟计算: delay = min(baseDelayMs * 2^attempt, maxDelayMs)
```

## 测试策略

### 测试框架

- 单元测试 & 属性测试框架：Vitest + fast-check
- 数据库测试：使用 testcontainers 启动 PostgreSQL 容器
- HTTP Mock：msw (Mock Service Worker)

### 属性测试（Property-Based Testing）

每个正确性属性对应一个属性测试，使用 fast-check 库生成随机输入，每个测试至少运行 100 次迭代。

测试标注格式：`Feature: supply-chain-intelligence, Property {N}: {property_text}`

| Property | 测试目标 | 生成器策略 |
|----------|---------|-----------|
| Property 1 | RetryPolicy 指数退避 | 生成随机 RetryConfig 和失败序列 |
| Property 2 | 连续失败告警 | 生成随机数据源和失败次数序列 |
| Property 3 | 数据去重幂等性 | 生成随机 CrawlResult 集合 |
| Property 4 | 价格数据提取 | 生成随机价格字符串（含正常和异常格式） |
| Property 5 | 实体关联 | 生成随机价格数据/风险事件和对应实体 |
| Property 6 | 合规优先级分类 | 生成随机合规文本（含/不含关键词） |
| Property 7 | 缓存有效性 | 生成随机供应商查询序列 |
| Property 8 | 简报格式校验 | 生成随机 IntelligenceBriefing（含完整/缺失字段） |
| Property 9 | 高危即时推送 | 生成随机风险等级的简报 |
| Property 10 | 风险等级排序 | 生成随机简报列表 |
| Property 11 | Markdown 格式化 | 生成随机简报列表 |
| Property 12 | 全文检索往返 | 生成随机简报内容和搜索关键词 |
| Property 13 | 密钥加密往返 | 生成随机 API 密钥字符串 |
| Property 14 | 错误日志完整性 | 生成随机异常对象 |

### 单元测试

单元测试聚焦于具体示例、边界情况和集成点：

- 各适配器的 HTML/JSON 解析逻辑（使用固定的 mock 数据）
- 边界情况：空数据、超长文本、特殊字符
- 企查查 API 配额耗尽场景
- 所有数据源同时不可达场景
- 钉钉 Webhook 签名计算
- 数据库 schema 迁移验证

### 测试目录结构

```
src/
├── __tests__/
│   ├── properties/          # 属性测试
│   │   ├── retry-policy.property.test.ts
│   │   ├── deduplication.property.test.ts
│   │   ├── briefing-validator.property.test.ts
│   │   ├── markdown-formatter.property.test.ts
│   │   ├── risk-sorting.property.test.ts
│   │   └── ...
│   ├── unit/                # 单元测试
│   │   ├── adapters/
│   │   ├── analysis-engine.test.ts
│   │   ├── data-cleaner.test.ts
│   │   └── ...
│   └── generators/          # fast-check 生成器
│       ├── briefing.generator.ts
│       ├── crawl-result.generator.ts
│       └── ...
```
