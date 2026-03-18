/**
 * BriefingValidator - 简报格式校验器
 *
 * 校验 IntelligenceBriefing 的四段式结构完整性、来源 URL 有效性和风险等级合法性。
 * 不合规简报记录日志并丢弃。
 *
 * Requirements: 6.2, 6.7, 7.2
 */

import { type IntelligenceBriefing, RiskLevel } from './analysis-engine.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('BriefingValidator');

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ValidationResult {
  isValid: boolean;
  errors: string[];
}

// ─── Constants ───────────────────────────────────────────────────────────────

const VALID_RISK_LEVELS: ReadonlySet<string> = new Set([
  RiskLevel.CRITICAL,
  RiskLevel.ATTENTION,
  RiskLevel.INFO,
]);

/**
 * Lightweight URL validation: must start with http:// or https:// and contain
 * at least one dot in the host portion. We intentionally avoid the full URL
 * spec to keep the validator fast and dependency-free.
 */
const URL_PATTERN = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;

// ─── Validator ───────────────────────────────────────────────────────────────

export class BriefingValidator {
  /**
   * Run all validations and return a combined result.
   */
  validate(briefing: IntelligenceBriefing): ValidationResult {
    const errors: string[] = [];

    if (!this.hasAllSections(briefing)) {
      errors.push('四段式结构不完整：facts、judgment、basis、recommendation 必须非空');
    }

    if (!this.hasSourceUrl(briefing)) {
      errors.push('sourceUrl 缺失或不是有效的 URL');
    }

    if (!this.hasValidRiskLevel(briefing)) {
      errors.push(`riskLevel 无效：必须为 critical、attention 或 info 之一，当前值为 "${briefing.riskLevel}"`);
    }

    const isValid = errors.length === 0;

    if (!isValid) {
      logger.warn('简报校验不通过，将丢弃该简报', {
        briefingId: briefing.id,
        rawDataId: briefing.rawDataId,
        errors,
      });
    }

    return { isValid, errors };
  }

  /**
   * 校验四段式结构完整性：facts、judgment、basis、recommendation 均非空。
   */
  hasAllSections(briefing: IntelligenceBriefing): boolean {
    return (
      isNonEmptyString(briefing.facts) &&
      isNonEmptyString(briefing.judgment) &&
      isNonEmptyString(briefing.basis) &&
      isNonEmptyString(briefing.recommendation)
    );
  }

  /**
   * 校验 sourceUrl 非空且为有效 URL。
   */
  hasSourceUrl(briefing: IntelligenceBriefing): boolean {
    if (!isNonEmptyString(briefing.sourceUrl)) {
      return false;
    }
    return URL_PATTERN.test(briefing.sourceUrl);
  }

  /**
   * 校验 riskLevel 为三个有效值之一（critical / attention / info）。
   */
  hasValidRiskLevel(briefing: IntelligenceBriefing): boolean {
    return VALID_RISK_LEVELS.has(briefing.riskLevel);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function isNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.trim().length > 0;
}
