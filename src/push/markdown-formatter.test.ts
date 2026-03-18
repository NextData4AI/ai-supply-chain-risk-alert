/**
 * Unit tests for MarkdownFormatter
 *
 * Tests cover:
 * - Risk badge formatting (●高危/●关注/●动态)
 * - Single briefing formatting (badge, title, summary, source link)
 * - Daily digest formatting (sorting by risk level, Markdown structure)
 * - Edge cases: empty list, single item, missing sourceUrl
 *
 * Requirements: 7.4, 8.1, 8.2
 */

import { describe, it, expect } from 'vitest';
import { MarkdownFormatter } from './markdown-formatter.js';
import { RiskLevel, type IntelligenceBriefing } from '../analysis/analysis-engine.js';

// ─── Test Helpers ────────────────────────────────────────────────────────────

function makeBriefing(overrides: Partial<IntelligenceBriefing> = {}): IntelligenceBriefing {
  return {
    id: 'test-id-001',
    rawDataId: 'raw-data-001',
    facts: '碳酸锂价格本周上涨 5%。市场供给偏紧。',
    judgment: '短期内价格将持续走高，建议关注采购窗口',
    basis: '供给端减产叠加需求旺季',
    recommendation: '建议提前锁定采购合同',
    sourceUrl: 'https://example.com/article/123',
    riskLevel: RiskLevel.ATTENTION,
    category: 'battery_material',
    tags: ['lithium', 'price'],
    createdAt: new Date(),
    ...overrides,
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────────

describe('MarkdownFormatter', () => {
  const formatter = new MarkdownFormatter();

  describe('formatRiskBadge', () => {
    it('should return ●高危 for critical', () => {
      expect(formatter.formatRiskBadge(RiskLevel.CRITICAL)).toBe('●高危');
    });

    it('should return ●关注 for attention', () => {
      expect(formatter.formatRiskBadge(RiskLevel.ATTENTION)).toBe('●关注');
    });

    it('should return ●动态 for info', () => {
      expect(formatter.formatRiskBadge(RiskLevel.INFO)).toBe('●动态');
    });

    it('should return ●未知 for an unrecognized level', () => {
      expect(formatter.formatRiskBadge('unknown' as RiskLevel)).toBe('●未知');
    });
  });

  describe('formatSingleBriefing', () => {
    it('should include risk badge in the heading', () => {
      const result = formatter.formatSingleBriefing(makeBriefing({ riskLevel: RiskLevel.CRITICAL }));
      expect(result).toContain('●高危');
    });

    it('should include the title extracted from facts (first sentence)', () => {
      const result = formatter.formatSingleBriefing(makeBriefing({
        facts: '碳酸锂价格本周上涨 5%。市场供给偏紧。',
      }));
      expect(result).toContain('碳酸锂价格本周上涨 5%');
    });

    it('should include the judgment as summary', () => {
      const result = formatter.formatSingleBriefing(makeBriefing());
      expect(result).toContain('短期内价格将持续走高，建议关注采购窗口');
    });

    it('should include source URL link', () => {
      const result = formatter.formatSingleBriefing(makeBriefing({
        sourceUrl: 'https://example.com/test',
      }));
      expect(result).toContain('[查看来源](https://example.com/test)');
    });

    it('should not include source link when sourceUrl is empty', () => {
      const result = formatter.formatSingleBriefing(makeBriefing({ sourceUrl: '' }));
      expect(result).not.toContain('查看来源');
    });

    it('should use full facts as title when no sentence delimiter exists', () => {
      const result = formatter.formatSingleBriefing(makeBriefing({
        facts: 'TI 发布 PCN 通知',
      }));
      expect(result).toContain('TI 发布 PCN 通知');
    });

    it('should format as valid Markdown heading', () => {
      const result = formatter.formatSingleBriefing(makeBriefing());
      expect(result).toMatch(/^### /);
    });
  });

  describe('formatDailyDigest', () => {
    it('should return empty state message for no briefings', () => {
      const result = formatter.formatDailyDigest([]);
      expect(result).toContain('每日供应链情报简报');
      expect(result).toContain('暂无新情报');
    });

    it('should include total count', () => {
      const briefings = [makeBriefing(), makeBriefing({ id: 'test-002' })];
      const result = formatter.formatDailyDigest(briefings);
      expect(result).toContain('共 2 条情报');
    });

    it('should sort briefings by risk level: critical → attention → info', () => {
      const briefings = [
        makeBriefing({ id: '1', riskLevel: RiskLevel.INFO, facts: 'INFO事件' }),
        makeBriefing({ id: '2', riskLevel: RiskLevel.CRITICAL, facts: 'CRITICAL事件' }),
        makeBriefing({ id: '3', riskLevel: RiskLevel.ATTENTION, facts: 'ATTENTION事件' }),
      ];

      const result = formatter.formatDailyDigest(briefings);

      const criticalIdx = result.indexOf('●高危');
      const attentionIdx = result.indexOf('●关注');
      const infoIdx = result.indexOf('●动态');

      expect(criticalIdx).toBeLessThan(attentionIdx);
      expect(attentionIdx).toBeLessThan(infoIdx);
    });

    it('should not mutate the original array', () => {
      const briefings = [
        makeBriefing({ id: '1', riskLevel: RiskLevel.INFO }),
        makeBriefing({ id: '2', riskLevel: RiskLevel.CRITICAL }),
      ];
      const originalOrder = briefings.map(b => b.id);

      formatter.formatDailyDigest(briefings);

      expect(briefings.map(b => b.id)).toEqual(originalOrder);
    });

    it('should include each briefing badge and title', () => {
      const briefings = [
        makeBriefing({ id: '1', riskLevel: RiskLevel.CRITICAL, facts: 'TI 停产通知' }),
        makeBriefing({ id: '2', riskLevel: RiskLevel.INFO, facts: '铜价小幅波动' }),
      ];

      const result = formatter.formatDailyDigest(briefings);

      expect(result).toContain('●高危');
      expect(result).toContain('TI 停产通知');
      expect(result).toContain('●动态');
      expect(result).toContain('铜价小幅波动');
    });

    it('should include separators between briefings', () => {
      const briefings = [
        makeBriefing({ id: '1' }),
        makeBriefing({ id: '2' }),
      ];
      const result = formatter.formatDailyDigest(briefings);
      expect(result).toContain('---');
    });

    it('should handle a single briefing without trailing separator', () => {
      const result = formatter.formatDailyDigest([makeBriefing()]);
      expect(result).not.toMatch(/---\s*$/);
    });

    it('should include the main heading', () => {
      const result = formatter.formatDailyDigest([makeBriefing()]);
      expect(result).toContain('# 📋 每日供应链情报简报');
    });

    it('should preserve stable sort for same risk level', () => {
      const briefings = [
        makeBriefing({ id: '1', riskLevel: RiskLevel.ATTENTION, facts: '第一条关注' }),
        makeBriefing({ id: '2', riskLevel: RiskLevel.ATTENTION, facts: '第二条关注' }),
      ];

      const result = formatter.formatDailyDigest(briefings);
      const firstIdx = result.indexOf('第一条关注');
      const secondIdx = result.indexOf('第二条关注');

      expect(firstIdx).toBeLessThan(secondIdx);
    });
  });
});
