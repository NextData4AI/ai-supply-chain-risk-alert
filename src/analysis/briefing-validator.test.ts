/**
 * Unit tests for BriefingValidator
 *
 * Tests cover:
 * - Full validation pass for valid briefings
 * - Four-section completeness (facts, judgment, basis, recommendation)
 * - Source URL validation (empty, invalid, valid)
 * - Risk level validation (valid enum values, invalid values)
 * - Combined validation with multiple errors
 * - Edge cases: whitespace-only strings, missing fields
 *
 * Requirements: 6.2, 6.7, 7.2
 */

import { describe, it, expect } from 'vitest';
import { BriefingValidator, type ValidationResult } from './briefing-validator.js';
import { RiskLevel, type IntelligenceBriefing } from './analysis-engine.js';

// ─── Test Helpers ────────────────────────────────────────────────────────────

function makeValidBriefing(overrides: Partial<IntelligenceBriefing> = {}): IntelligenceBriefing {
  return {
    id: 'test-id-001',
    rawDataId: 'raw-data-001',
    facts: '碳酸锂价格本周上涨 5%',
    judgment: '短期内价格将持续走高',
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

describe('BriefingValidator', () => {
  const validator = new BriefingValidator();

  describe('validate', () => {
    it('should return valid for a complete briefing', () => {
      const result = validator.validate(makeValidBriefing());
      expect(result.isValid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should collect all errors when multiple fields are invalid', () => {
      const briefing = makeValidBriefing({
        facts: '',
        sourceUrl: '',
        riskLevel: 'unknown' as RiskLevel,
      });
      const result = validator.validate(briefing);
      expect(result.isValid).toBe(false);
      expect(result.errors).toHaveLength(3);
    });
  });

  describe('hasAllSections', () => {
    it('should return true when all four sections are non-empty', () => {
      expect(validator.hasAllSections(makeValidBriefing())).toBe(true);
    });

    it.each([
      ['facts', { facts: '' }],
      ['judgment', { judgment: '' }],
      ['basis', { basis: '' }],
      ['recommendation', { recommendation: '' }],
    ])('should return false when %s is empty', (_field, override) => {
      expect(validator.hasAllSections(makeValidBriefing(override))).toBe(false);
    });

    it.each([
      ['facts', { facts: '   ' }],
      ['judgment', { judgment: '\t\n' }],
      ['basis', { basis: '  ' }],
      ['recommendation', { recommendation: ' ' }],
    ])('should return false when %s is whitespace-only', (_field, override) => {
      expect(validator.hasAllSections(makeValidBriefing(override))).toBe(false);
    });
  });

  describe('hasSourceUrl', () => {
    it('should return true for a valid https URL', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: 'https://example.com/page' }))).toBe(true);
    });

    it('should return true for a valid http URL', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: 'http://example.com/page' }))).toBe(true);
    });

    it('should return false for an empty string', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: '' }))).toBe(false);
    });

    it('should return false for whitespace-only string', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: '   ' }))).toBe(false);
    });

    it('should return false for a string without protocol', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: 'example.com/page' }))).toBe(false);
    });

    it('should return false for ftp protocol', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: 'ftp://example.com/file' }))).toBe(false);
    });

    it('should return true for URL with query params and fragments', () => {
      expect(validator.hasSourceUrl(makeValidBriefing({ sourceUrl: 'https://example.com/page?q=test#section' }))).toBe(true);
    });
  });

  describe('hasValidRiskLevel', () => {
    it.each([
      [RiskLevel.CRITICAL],
      [RiskLevel.ATTENTION],
      [RiskLevel.INFO],
    ])('should return true for valid risk level: %s', (level) => {
      expect(validator.hasValidRiskLevel(makeValidBriefing({ riskLevel: level }))).toBe(true);
    });

    it.each([
      ['high' as RiskLevel],
      ['low' as RiskLevel],
      ['medium' as RiskLevel],
      ['' as RiskLevel],
      ['CRITICAL' as RiskLevel],
    ])('should return false for invalid risk level: %s', (level) => {
      expect(validator.hasValidRiskLevel(makeValidBriefing({ riskLevel: level }))).toBe(false);
    });
  });

  describe('validate – error messages', () => {
    it('should include section error when a section is missing', () => {
      const result = validator.validate(makeValidBriefing({ facts: '' }));
      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('四段式结构不完整'))).toBe(true);
    });

    it('should include sourceUrl error when URL is invalid', () => {
      const result = validator.validate(makeValidBriefing({ sourceUrl: 'not-a-url' }));
      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('sourceUrl'))).toBe(true);
    });

    it('should include riskLevel error when level is invalid', () => {
      const result = validator.validate(makeValidBriefing({ riskLevel: 'bad' as RiskLevel }));
      expect(result.isValid).toBe(false);
      expect(result.errors.some(e => e.includes('riskLevel'))).toBe(true);
    });
  });
});
