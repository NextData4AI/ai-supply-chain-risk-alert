/**
 * AnalysisEngine - AI 分析引擎
 *
 * 基于 AWS Bedrock AgentCore 构建，负责：
 * - 将清洗后的原始数据转化为四段式结构化情报简报
 * - 风险评级（critical/attention/info）
 * - 噪声过滤（仅保留与 FRANKLINWH 家庭储能供应链相关的情报）
 * - API 调用失败时通过 RetryPolicy 进行指数退避重试
 *
 * Requirements: 6.1, 6.3, 6.4, 6.5, 6.6, 7.1
 */

import {
  BedrockAgentRuntimeClient,
  InvokeAgentCommand,
  type InvokeAgentCommandOutput,
} from '@aws-sdk/client-bedrock-agent-runtime';
import { randomUUID } from 'node:crypto';
import type { CleanedData } from '../adapters/data-cleaner.js';
import type { Category } from '../adapters/types.js';
import { RetryPolicy } from '../utils/retry-policy.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('AnalysisEngine');

// ─── Types ───────────────────────────────────────────────────────────────────

export enum RiskLevel {
  CRITICAL = 'critical',
  ATTENTION = 'attention',
  INFO = 'info',
}

export interface IntelligenceBriefing {
  id: string;
  rawDataId: string;
  facts: string;
  judgment: string;
  basis: string;
  recommendation: string;
  sourceUrl: string;
  riskLevel: RiskLevel;
  category: Category;
  tags: string[];
  createdAt: Date;
}

export interface BedrockAgentCoreConfig {
  region: string;
  agentId: string;
  agentAliasId: string;
  maxRetries: number;
  retryBaseDelayMs: number;
}

/** Parsed AI response structure */
interface ParsedAIResponse {
  facts: string;
  judgment: string;
  basis: string;
  recommendation: string;
  riskLevel: RiskLevel;
  tags: string[];
}

// ─── Constants ───────────────────────────────────────────────────────────────

const VALID_RISK_LEVELS = new Set<string>([
  RiskLevel.CRITICAL,
  RiskLevel.ATTENTION,
  RiskLevel.INFO,
]);

/**
 * FRANKLINWH 供应链相关关键词，用于噪声过滤。
 * Requirement 6.4: 过滤与 FRANKLINWH 家庭储能供应链无关的噪声信息
 */
const RELEVANCE_KEYWORDS = [
  // 公司与品牌
  'franklinwh', 'franklin', 'fhp',
  // 储能产品
  '储能', '家庭储能', 'home energy storage', 'energy storage', 'ess',
  'home battery', 'residential storage', 'residential battery',
  // 电池与材料
  '电池', 'battery', 'lithium', '锂', '碳酸锂', 'lithium carbonate',
  '磷酸铁锂', 'lfp', '三元锂', 'nmc', '电芯', 'cell',
  // 电子元器件
  '元器件', 'component', 'semiconductor', '半导体', 'igbt', 'mosfet',
  'inverter', '逆变器', 'bms', 'pcb',
  'ti ', 'texas instruments', 'infineon', 'st ', 'stmicroelectronics',
  // 关键物料
  '铜', 'copper', '铝', 'aluminum', 'aluminium', '钢', 'steel',
  '稀土', 'rare earth',
  // 合规与贸易
  'uflpa', 'tariff', '关税', 'sanctions', '制裁',
  'ad/cvd', 'anti-dumping', '反倾销', 'countervailing', '反补贴',
  'trade policy', '贸易政策', 'customs', '海关',
  // 供应链与物流
  '供应链', 'supply chain', '物流', 'logistics', 'freight', '运价',
  'shipping', '集装箱', 'container',
  // 制造基地相关
  '马来西亚', 'malaysia', '中国制造', 'made in china',
  // 竞争对手
  'tesla powerwall', 'enphase', 'sonnen', 'lg energy',
  // 自然灾害影响
  '地震', 'earthquake', '台风', 'typhoon', '洪水', 'flood',
  '工厂停产', 'factory shutdown',
];

/**
 * System prompt: FRANKLINWH 高级全球供应链风险分析师角色
 * Requirement 6.1, 6.3: 四段式简报生成，中文输出保留英文术语
 */
export const SYSTEM_PROMPT = `你是 FRANKLINWH（家庭储能公司）的高级全球供应链风险分析师。你的职责是分析供应链相关的原始情报数据，生成结构化的四段式情报简报。

## 公司背景
FRANKLINWH 是一家家庭储能公司，核心市场为美国，制造基地分布在中国、马来西亚和北美。产品涉及锂电池、电子元器件（IGBT、MOSFET、BMS 芯片等）、逆变器、结构件等。

## 输出格式要求
你必须严格按照以下 JSON 格式输出，不要输出任何其他内容：

\`\`\`json
{
  "facts": "事实陈述：客观描述发生了什么事件/变化",
  "judgment": "研判分析：基于事实进行专业分析，评估对 FRANKLINWH 供应链的影响",
  "basis": "判断依据：列出支撑研判分析的关键依据和数据点",
  "recommendation": "行动建议：给出具体、可执行的应对建议",
  "riskLevel": "critical 或 attention 或 info",
  "tags": ["标签1", "标签2"],
  "isRelevant": true
}
\`\`\`

## 风险评级标准
- **critical（高危）**: 直接影响 FRANKLINWH 生产或合规的紧急事件，如关键供应商停产、核心物料断供、重大合规政策变更、UFLPA 执法行动涉及供应商
- **attention（关注）**: 可能间接影响供应链的事件，需要持续关注，如原材料价格大幅波动、供应商财务异常、行业产能变化、贸易政策调整
- **info（动态）**: 行业动态信息，暂无直接影响但值得了解，如市场趋势、竞争对手动态、技术发展

## 噪声过滤
- 如果输入数据与 FRANKLINWH 家庭储能供应链完全无关，将 isRelevant 设为 false
- 仅保留与以下领域相关的情报：电子元器件、锂电池材料、储能设备、大宗商品、物流运输、贸易合规、供应商风险

## 语言要求
- 以专业简洁的中文输出
- 保留必要的英文专业术语（如 EOL、LTB、PCN、UFLPA、IGBT、MOSFET、BMS、LFP、NMC 等）
- 标签使用中文或英文缩写`;


// ─── Helper Functions ────────────────────────────────────────────────────────

/**
 * Check if the cleaned data is potentially relevant to FRANKLINWH supply chain.
 * This is a fast pre-filter before sending to AI for deeper analysis.
 * Requirement 6.4: 噪声过滤
 */
export function isRelevantToSupplyChain(data: CleanedData): boolean {
  const textToCheck = `${data.title} ${data.content} ${data.category}`.toLowerCase();
  return RELEVANCE_KEYWORDS.some((kw) => textToCheck.includes(kw.toLowerCase()));
}

/**
 * Build the user prompt from cleaned data for the AI agent.
 */
function buildUserPrompt(data: CleanedData): string {
  return `请分析以下供应链情报数据并生成四段式简报：

## 数据来源
- 来源ID: ${data.sourceId}
- 分类: ${data.category}
- URL: ${data.url}
- 采集时间: ${data.crawledAt.toISOString()}

## 标题
${data.title}

## 内容
${data.content}

## 附加信息
${JSON.stringify(data.metadata, null, 2)}

请严格按照 JSON 格式输出分析结果。`;
}

/**
 * Parse the AI response text into a structured ParsedAIResponse.
 * Handles JSON extraction from potentially wrapped text.
 */
export function parseAIResponse(responseText: string): ParsedAIResponse | null {
  try {
    // Try to extract JSON from the response (may be wrapped in markdown code blocks)
    const jsonMatch = responseText.match(/```(?:json)?\s*([\s\S]*?)```/) ||
      responseText.match(/(\{[\s\S]*\})/);

    if (!jsonMatch) {
      logger.warn('No JSON found in AI response');
      return null;
    }

    const parsed = JSON.parse(jsonMatch[1].trim());

    // Validate required fields
    if (!parsed.facts || !parsed.judgment || !parsed.basis || !parsed.recommendation) {
      logger.warn('AI response missing required briefing sections', {
        hasFacts: !!parsed.facts,
        hasJudgment: !!parsed.judgment,
        hasBasis: !!parsed.basis,
        hasRecommendation: !!parsed.recommendation,
      });
      return null;
    }

    // Check relevance flag
    if (parsed.isRelevant === false) {
      logger.info('AI determined data is not relevant to FRANKLINWH supply chain');
      return null;
    }

    // Validate and normalize risk level
    const riskLevel = String(parsed.riskLevel || '').toLowerCase();
    if (!VALID_RISK_LEVELS.has(riskLevel)) {
      logger.warn('Invalid risk level from AI, defaulting to info', {
        received: parsed.riskLevel,
      });
    }

    const normalizedRiskLevel = VALID_RISK_LEVELS.has(riskLevel)
      ? (riskLevel as RiskLevel)
      : RiskLevel.INFO;

    // Normalize tags
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags.map((t: unknown) => String(t)).filter((t: string) => t.length > 0)
      : [];

    return {
      facts: String(parsed.facts),
      judgment: String(parsed.judgment),
      basis: String(parsed.basis),
      recommendation: String(parsed.recommendation),
      riskLevel: normalizedRiskLevel,
      tags,
    };
  } catch (error) {
    logger.logError(error, { context: 'parseAIResponse' });
    return null;
  }
}

/**
 * Decode the streaming response chunks from Bedrock Agent into a single string.
 */
async function decodeAgentResponse(output: InvokeAgentCommandOutput): Promise<string> {
  const chunks: string[] = [];
  const completion = output.completion;

  if (completion) {
    for await (const event of completion) {
      if (event.chunk?.bytes) {
        chunks.push(new TextDecoder().decode(event.chunk.bytes));
      }
    }
  }

  return chunks.join('');
}


// ─── AnalysisEngine Class ────────────────────────────────────────────────────

export class AnalysisEngine {
  private readonly client: BedrockAgentRuntimeClient;
  private readonly config: BedrockAgentCoreConfig;
  private readonly retryPolicy: RetryPolicy;

  constructor(bedrockConfig: BedrockAgentCoreConfig) {
    this.config = bedrockConfig;
    this.client = new BedrockAgentRuntimeClient({ region: bedrockConfig.region });
    this.retryPolicy = new RetryPolicy({
      maxRetries: bedrockConfig.maxRetries,
      baseDelayMs: bedrockConfig.retryBaseDelayMs,
      maxDelayMs: bedrockConfig.retryBaseDelayMs * 16, // reasonable max
    });
  }

  /**
   * Analyze a single cleaned data item and produce an intelligence briefing.
   * Returns null if the data is irrelevant or the AI response is invalid.
   *
   * Requirement 6.1: 四段式情报简报生成
   * Requirement 6.4: 噪声过滤
   * Requirement 6.5: 30 秒内完成单条分析
   * Requirement 6.6: API 调用失败重试
   * Requirement 7.1: 风险评级
   */
  async analyze(cleanedData: CleanedData): Promise<IntelligenceBriefing | null> {
    // Pre-filter: quick keyword-based relevance check
    if (!isRelevantToSupplyChain(cleanedData)) {
      logger.info('Data filtered as irrelevant (pre-filter)', {
        sourceId: cleanedData.sourceId,
        title: cleanedData.title,
      });
      return null;
    }

    try {
      const responseText = await this.invokeAgent(cleanedData);
      const parsed = parseAIResponse(responseText);

      if (!parsed) {
        logger.warn('Failed to parse AI response or data deemed irrelevant', {
          sourceId: cleanedData.sourceId,
        });
        return null;
      }

      const briefing: IntelligenceBriefing = {
        id: randomUUID(),
        rawDataId: cleanedData.contentHash,
        facts: parsed.facts,
        judgment: parsed.judgment,
        basis: parsed.basis,
        recommendation: parsed.recommendation,
        sourceUrl: cleanedData.url,
        riskLevel: parsed.riskLevel,
        category: cleanedData.category,
        tags: parsed.tags,
        createdAt: new Date(),
      };

      logger.info('Intelligence briefing generated', {
        id: briefing.id,
        riskLevel: briefing.riskLevel,
        category: briefing.category,
        tags: briefing.tags,
      });

      return briefing;
    } catch (error) {
      logger.logError(error, {
        context: 'analyze',
        sourceId: cleanedData.sourceId,
      });
      throw error;
    }
  }

  /**
   * Analyze a batch of cleaned data items.
   * Processes sequentially to respect API rate limits.
   * Returns only successfully generated briefings (filters out nulls).
   */
  async analyzeBatch(dataList: CleanedData[]): Promise<IntelligenceBriefing[]> {
    const briefings: IntelligenceBriefing[] = [];

    for (const data of dataList) {
      try {
        const briefing = await this.analyze(data);
        if (briefing) {
          briefings.push(briefing);
        }
      } catch (error) {
        // Log and continue with next item - don't let one failure stop the batch
        logger.logError(error, {
          context: 'analyzeBatch',
          sourceId: data.sourceId,
          title: data.title,
        });
      }
    }

    logger.info('Batch analysis complete', {
      total: dataList.length,
      generated: briefings.length,
      filtered: dataList.length - briefings.length,
    });

    return briefings;
  }

  /**
   * Invoke the Bedrock Agent with retry policy.
   * Requirement 6.6: 指数退避重试
   */
  private async invokeAgent(data: CleanedData): Promise<string> {
    const userPrompt = buildUserPrompt(data);

    return this.retryPolicy.execute(async () => {
      const command = new InvokeAgentCommand({
        agentId: this.config.agentId,
        agentAliasId: this.config.agentAliasId,
        sessionId: randomUUID(),
        inputText: userPrompt,
      });

      const response = await this.client.send(command);
      return decodeAgentResponse(response);
    });
  }
}
