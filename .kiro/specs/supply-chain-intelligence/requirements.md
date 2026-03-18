# 需求文档：全球供应链洞察与风险预警 AI 应用

## 简介

为 FRANKLINWH（家庭储能公司）构建内部 AI 工具，实现全球供应链物料监控、合规政策预警、供应商风险监测和智能情报简报生成。核心市场为美国，制造基地分布在中国、马来西亚和北美。系统通过定时爬取 10-15 个核心数据源，利用 AWS Bedrock AgentCore 进行 AI 分析，生成结构化四段式情报简报，并通过钉钉机器人每日推送。

## 术语表

- **Crawler_Engine（爬取引擎）**: 基于 Playwright/Puppeteer 的无头浏览器爬取模块与 HTTP API 适配器，负责从外部数据源采集原始数据
- **AI_Analysis_Engine（AI 分析引擎）**: 基于 AWS Bedrock AgentCore 构建的智能分析模块，负责将原始数据转化为结构化情报简报
- **Intelligence_Briefing（情报简报）**: 系统生成的四段式结构化分析报告，包含"事实陈述、研判分析、判断依据、行动建议"四个部分
- **Risk_Level（风险等级）**: 三级风险评级体系：●高危（critical）、●关注（attention）、●动态（info）
- **DingTalk_Push_Service（钉钉推送服务）**: 通过钉钉机器人 Webhook 将情报简报以 Markdown 格式推送到指定群组的服务
- **Data_Source（数据源）**: 系统爬取的外部信息来源，包括电子元器件官网、能源材料网站、合规政策网站、企查查 API 等
- **QiChaCha_API（企查查 API）**: 企查查企业开放 API，用于查询供应商工商异常、破产、诉讼、处罚等风险信息
- **PCN**: Product Change Notification，产品变更通知
- **EOL**: End of Life，产品停产
- **LTB**: Last Time Buy，最后一次购买
- **UFLPA**: Uyghur Forced Labor Prevention Act，维吾尔强迫劳动预防法
- **Scheduler（调度器）**: 基于 Cron 或云函数定时器的任务调度模块，负责触发定时爬取和推送任务
- **Adapter（适配器）**: 针对不同数据源实现的标准化数据采集接口，遵循适配器模式
- **Category（情报分类）**: 情报的业务分类，包括 component_pcn、component_leadtime、component_price、battery_material、commodity、compliance、supplier_risk、competitor、logistics、disaster

## 需求

### 需求 1：电子元器件供应动态爬取

**用户故事：** 作为 IC 采购专员，我希望系统自动爬取核心电子元器件供应商（TI、ST、Infineon）的 PCN/EOL/LTB 通知、交期变化和现货溢价信息，以便我能及时掌握元器件供应动态并做出采购决策。

#### 验收标准

1. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过无头浏览器爬取 TI、ST、Infineon 官网的 PCN/EOL/LTB 通知页面，并将原始数据存储到 RAW_DATA 表
2. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过 Octopart API 查询目标元器件的交期（lead time）和现货溢价（spot premium）数据，并将结果存储到 RAW_DATA 表
3. WHEN 单个数据源爬取失败, THE Crawler_Engine SHALL 按指数退避策略重试 3 次，若仍失败则记录日志、跳过该源并继续爬取其他数据源
4. WHEN 同一数据源连续 3 次爬取失败, THE Crawler_Engine SHALL 发送实时告警，告警内容包含数据源名称、URL、失败原因和上次成功时间
5. WHEN 爬取到新的 PCN/EOL/LTB 数据, THE Crawler_Engine SHALL 对数据进行去重和清洗，确保同一通知不会重复入库

### 需求 2：能源电芯与原材料数据爬取

**用户故事：** 作为电芯采购专员，我希望系统自动爬取锂电池原材料价格（碳酸锂等）和电芯工厂动态信息，以便我能跟踪材料成本变化和供应商产能情况。

#### 验收标准

1. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过无头浏览器爬取上海有色金属网（SMM）的碳酸锂等关键材料价格数据，并存储到 RAW_DATA 表
2. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过无头浏览器爬取高工锂电网（GGLN）的电芯工厂动态信息，并存储到 RAW_DATA 表
3. WHEN 爬取到材料价格数据, THE Crawler_Engine SHALL 提取价格数值、单位、日期和变化幅度，并按标准化格式存储
4. IF 爬取的价格数据格式异常或缺失关键字段, THEN THE Crawler_Engine SHALL 记录异常日志并标记该条数据为"待人工审核"

### 需求 3：大宗商品与物流数据爬取

**用户故事：** 作为结构件采购专员，我希望系统自动爬取 LME 金属价格和集装箱运价指数等大宗商品与物流数据，以便我能监控原材料成本和物流费用变化趋势。

#### 验收标准

1. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过无头浏览器爬取路透社贸易版块的 LME 金属价格数据，并存储到 RAW_DATA 表
2. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过无头浏览器爬取 FreightWaves 的集装箱运价指数数据，并存储到 RAW_DATA 表
3. WHEN 爬取到商品价格数据, THE Crawler_Engine SHALL 将价格数据与 MATERIAL 表中的物料记录关联，支持按物料维度查询历史价格趋势

### 需求 4：美国贸易合规监控

**用户故事：** 作为合规/法务人员，我希望系统自动监控 UFLPA 执法动态、301 关税调整和 AD/CVD 调查等美国贸易合规政策变化，以便我能及时评估政策对供应链的影响并采取合规措施。

#### 验收标准

1. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过无头浏览器爬取 CBP 官网的 UFLPA 执法统计数据，并存储到 RAW_DATA 表
2. WHEN Scheduler 触发每日爬取任务, THE Crawler_Engine SHALL 通过 API 或 RSS 订阅获取美国联邦公报（Federal Register）中与关税、贸易政策相关的最新公告，并存储到 RAW_DATA 表
3. WHEN 爬取到涉及 FRANKLINWH 供应链相关品类（电池、电子元器件、储能设备）的合规政策变更, THE Crawler_Engine SHALL 将该数据标记为高优先级
4. IF 合规数据源全部不可达, THEN THE Crawler_Engine SHALL 向运维群组发送告警并支持手动重试

### 需求 5：企查查供应商风险监测

**用户故事：** 作为采购总监，我希望系统通过企查查 API 自动监测合格供应商池中供应商的工商异常、破产、诉讼和行政处罚等风险信息，以便我能及时发现供应商风险并调整采购策略。

#### 验收标准

1. WHEN Scheduler 触发供应商风险检查任务, THE Crawler_Engine SHALL 通过企查查企业 API 增量查询 SUPPLIER 表中所有活跃供应商的最新风险信息（工商异常、破产、诉讼、行政处罚）
2. WHEN 查询到供应商新增风险事件, THE Crawler_Engine SHALL 将风险事件写入 SUPPLIER_RISK 表，并关联对应的供应商记录
3. IF 企查查 API 配额耗尽, THEN THE Crawler_Engine SHALL 暂停查询、推送配额告警，并在下一个调度周期继续
4. WHEN 查询供应商风险数据, THE Crawler_Engine SHALL 使用本地缓存避免重复查询同一供应商的已知风险事件，仅查询增量变更

### 需求 6：四段式情报简报生成

**用户故事：** 作为采购总监，我希望系统基于爬取的原始数据自动生成包含"事实陈述、研判分析、判断依据、行动建议"四段式结构化情报简报，以便我能快速了解供应链动态并做出决策。

#### 验收标准

1. WHEN 新的原始数据完成清洗入库, THE AI_Analysis_Engine SHALL 调用 AWS Bedrock AgentCore 对数据进行分析，生成严格包含"事实陈述、研判分析、判断依据、行动建议"四个部分的情报简报
2. THE AI_Analysis_Engine SHALL 确保每条情报简报都包含原始数据的来源 URL 链接
3. THE AI_Analysis_Engine SHALL 以专业简洁的中文输出情报简报，同时保留必要的英文专业术语（如 EOL、LTB、PCN、UFLPA）
4. WHEN AI_Analysis_Engine 生成情报简报, THE AI_Analysis_Engine SHALL 过滤与 FRANKLINWH 家庭储能供应链无关的噪声信息，仅保留相关情报
5. THE AI_Analysis_Engine SHALL 在 30 秒内完成单条情报的 AI 分析
6. IF AWS Bedrock AgentCore API 调用失败, THEN THE AI_Analysis_Engine SHALL 按指数退避策略重试 3 次，若仍失败则将该条数据标记为"待分析"并在下一周期重试
7. IF AI 生成的简报格式不符合四段式结构, THEN THE AI_Analysis_Engine SHALL 记录日志、丢弃该简报，不推送格式不完整的简报
8. WHEN AI_Analysis_Engine 生成情报简报, THE AI_Analysis_Engine SHALL 将简报存储到 INTELLIGENCE 表，并关联对应的 RAW_DATA 记录和 INTELLIGENCE_TAG 标签

### 需求 7：风险评级与分级推送

**用户故事：** 作为采购总监，我希望系统对每条情报简报进行三级风险评级（●高危/●关注/●动态），以便我能根据风险等级优先处理紧急事项。

#### 验收标准

1. WHEN AI_Analysis_Engine 生成情报简报, THE AI_Analysis_Engine SHALL 为每条简报分配一个风险等级：●高危（critical）、●关注（attention）或●动态（info）
2. THE AI_Analysis_Engine SHALL 仅使用上述三个风险等级，不使用其他等级值
3. WHEN 情报简报被评为●高危（critical）, THE DingTalk_Push_Service SHALL 在简报生成后立即触发推送，不等待每日定时推送
4. WHEN 生成每日推送内容, THE DingTalk_Push_Service SHALL 按风险等级从高到低排序展示情报简报

### 需求 8：钉钉机器人推送

**用户故事：** 作为采购总监，我希望系统每日 08:00 通过钉钉机器人将情报简报以 Markdown 格式推送到统一群组，以便团队成员能在工作开始时获取最新供应链动态。

#### 验收标准

1. WHEN 每日 08:00 定时任务触发, THE DingTalk_Push_Service SHALL 将当日所有情报简报汇总为 Markdown 格式消息，通过钉钉机器人 Webhook 推送到指定群组
2. THE DingTalk_Push_Service SHALL 在推送消息中包含风险等级标识（●高危/●关注/●动态）、简报标题和摘要
3. THE DingTalk_Push_Service SHALL 在定时推送触发后 5 分钟内完成推送
4. IF 钉钉推送失败, THEN THE DingTalk_Push_Service SHALL 重试 3 次，若仍失败则标记为"推送失败"并记录日志
5. WHEN 推送完成, THE DingTalk_Push_Service SHALL 将推送记录（包含推送时间、推送状态、消息内容摘要）写入 PUSH_RECORD 表

### 需求 9：数据存储与管理

**用户故事：** 作为系统管理员，我希望系统使用关系型数据库存储所有数据，支持全文检索，并满足数据保留和备份策略，以便确保数据安全和系统可维护性。

#### 验收标准

1. THE Data_Source SHALL 使用关系型数据库存储所有核心实体数据（DATA_SOURCE、RAW_DATA、INTELLIGENCE、SUPPLIER、SUPPLIER_RISK、MATERIAL、PUSH_RECORD、KEYWORD_LIBRARY）
2. THE Data_Source SHALL 支持对情报简报内容的全文检索
3. THE Data_Source SHALL 保留数据至少 1 年，超过保留期的数据按策略归档或清理
4. THE Data_Source SHALL 执行每日全量备份，备份保留 90 天
5. THE Data_Source SHALL 对所有 API 密钥进行加密存储，确保密钥不以明文形式出现在代码或日志中

### 需求 10：系统可靠性与监控

**用户故事：** 作为系统管理员，我希望系统具备高可用性和完善的监控告警机制，以便我能及时发现和处理系统异常。

#### 验收标准

1. THE Scheduler SHALL 确保全量爬取任务在 2 小时内完成
2. THE Crawler_Engine SHALL 在所有数据源全部不可达时，向运维群组发送告警并支持手动触发重试
3. WHILE 系统正常运行, THE Scheduler SHALL 维持系统可用性不低于 99.5%
4. WHEN 任何组件发生异常, THE Scheduler SHALL 记录详细的错误日志，包含时间戳、组件名称、错误类型和堆栈信息
