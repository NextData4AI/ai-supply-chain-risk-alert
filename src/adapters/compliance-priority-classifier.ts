/**
 * CompliancePriorityClassifier - 合规数据优先级分类工具
 *
 * 当合规政策数据内容包含 FRANKLINWH 供应链相关关键词时，
 * 将该数据标记为高优先级。关键词涵盖电池、电子元器件、储能设备等品类。
 *
 * Validates: Requirements 4.3
 */

/**
 * FRANKLINWH 供应链相关关键词列表（中英文）。
 * 涵盖电池、电子元器件、储能设备等核心品类。
 */
export const SUPPLY_CHAIN_KEYWORDS: readonly string[] = [
  // 中文关键词
  '电池',
  '电子元器件',
  '储能设备',
  '储能',
  '锂电池',
  '碳酸锂',
  '光伏',
  '逆变器',
  '半导体',
  '芯片',
  '电容',
  '电阻',
  '二极管',
  '晶体管',
  '太阳能',
  '新能源',
  // 英文关键词
  'lithium',
  'battery',
  'energy storage',
  'solar',
  'inverter',
  'semiconductor',
  'capacitor',
  'resistor',
  'diode',
  'transistor',
  'photovoltaic',
  'lithium-ion',
  'li-ion',
  'bms',
  'battery management',
  'energy system',
  'power electronics',
  'franklinwh',
] as const;

export type CompliancePriority = 'high' | 'normal';

export interface ClassificationResult {
  priority: CompliancePriority;
  matchedKeywords: string[];
}

/**
 * 对合规政策数据内容进行优先级分类。
 *
 * 当内容包含任一 FRANKLINWH 供应链相关关键词时，标记为高优先级。
 * 匹配不区分大小写。
 *
 * @param content - 合规政策数据的文本内容
 * @param keywords - 可选的自定义关键词列表，默认使用 SUPPLY_CHAIN_KEYWORDS
 * @returns 分类结果，包含优先级和匹配到的关键词
 */
export function classifyCompliancePriority(
  content: string,
  keywords: readonly string[] = SUPPLY_CHAIN_KEYWORDS,
): ClassificationResult {
  if (!content || content.trim().length === 0) {
    return { priority: 'normal', matchedKeywords: [] };
  }

  const lowerContent = content.toLowerCase();
  const matchedKeywords: string[] = [];

  for (const keyword of keywords) {
    if (lowerContent.includes(keyword.toLowerCase())) {
      matchedKeywords.push(keyword);
    }
  }

  return {
    priority: matchedKeywords.length > 0 ? 'high' : 'normal',
    matchedKeywords,
  };
}
