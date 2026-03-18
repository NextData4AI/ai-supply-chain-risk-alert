/**
 * MarkdownFormatter - Markdown 格式化器
 *
 * 负责将情报简报格式化为钉钉机器人可推送的 Markdown 格式消息。
 * - 每日汇总格式化（按风险等级排序：critical → attention → info）
 * - 单条简报格式化（含风险等级标识、标题、摘要）
 * - 风险等级徽章格式化（●高危/●关注/●动态）
 *
 * Requirements: 7.4, 8.1, 8.2
 */

import { RiskLevel, type IntelligenceBriefing } from '../analysis/analysis-engine.js';

// Risk level sort priority: lower number = higher priority
const RISK_LEVEL_PRIORITY: Record<RiskLevel, number> = {
  [RiskLevel.CRITICAL]: 0,
  [RiskLevel.ATTENTION]: 1,
  [RiskLevel.INFO]: 2,
};

const RISK_BADGES: Record<RiskLevel, string> = {
  [RiskLevel.CRITICAL]: '●高危',
  [RiskLevel.ATTENTION]: '●关注',
  [RiskLevel.INFO]: '●动态',
};

export class MarkdownFormatter {
  /**
   * 格式化每日汇总消息
   *
   * Requirement 7.4: 按风险等级从高到低排序（critical → attention → info）
   * Requirement 8.1: 汇总为 Markdown 格式消息
   */
  formatDailyDigest(briefings: IntelligenceBriefing[]): string {
    if (briefings.length === 0) {
      return '# 📋 每日供应链情报简报\n\n> 今日暂无新情报。';
    }

    const sorted = [...briefings].sort(
      (a, b) => RISK_LEVEL_PRIORITY[a.riskLevel] - RISK_LEVEL_PRIORITY[b.riskLevel],
    );

    const lines: string[] = [
      '# 📋 每日供应链情报简报',
      '',
      `> 共 ${briefings.length} 条情报`,
      '',
    ];

    for (const briefing of sorted) {
      lines.push(this.formatSingleBriefing(briefing));
      lines.push('');
      lines.push('---');
      lines.push('');
    }

    // Remove trailing separator
    if (lines.length >= 2) {
      lines.splice(-2);
    }

    return lines.join('\n');
  }

  /**
   * 格式化单条简报
   *
   * Requirement 8.2: 包含风险等级标识、简报标题和摘要
   */
  formatSingleBriefing(briefing: IntelligenceBriefing): string {
    const badge = this.formatRiskBadge(briefing.riskLevel);
    const title = briefing.facts.split(/[。\n]/)[0] || briefing.facts;
    const summary = briefing.judgment;

    const lines: string[] = [
      `### ${badge} ${title}`,
      '',
      summary,
    ];

    if (briefing.sourceUrl) {
      lines.push('');
      lines.push(`[查看来源](${briefing.sourceUrl})`);
    }

    return lines.join('\n');
  }

  /**
   * 格式化风险等级徽章
   *
   * Requirement 8.2: ●高危/●关注/●动态
   */
  formatRiskBadge(level: RiskLevel): string {
    return RISK_BADGES[level] ?? '●未知';
  }
}
