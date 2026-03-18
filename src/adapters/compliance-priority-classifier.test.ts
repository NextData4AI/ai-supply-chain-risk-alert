import { describe, it, expect } from 'vitest';
import {
  classifyCompliancePriority,
  SUPPLY_CHAIN_KEYWORDS,
  type ClassificationResult,
} from './compliance-priority-classifier.js';

describe('classifyCompliancePriority', () => {
  describe('high priority classification', () => {
    it('should mark content with Chinese keyword "电池" as high priority', () => {
      const result = classifyCompliancePriority('新规定涉及电池进口关税调整');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('电池');
    });

    it('should mark content with "battery" as high priority', () => {
      const result = classifyCompliancePriority('New tariff on battery imports from China');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('battery');
    });

    it('should mark content with "lithium" as high priority', () => {
      const result = classifyCompliancePriority('Lithium supply chain restrictions updated');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('lithium');
    });

    it('should mark content with "energy storage" as high priority', () => {
      const result = classifyCompliancePriority('Energy storage equipment tariff review');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('energy storage');
    });

    it('should mark content with "储能设备" as high priority', () => {
      const result = classifyCompliancePriority('储能设备出口管制新规');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('储能设备');
    });

    it('should mark content with "semiconductor" as high priority', () => {
      const result = classifyCompliancePriority('Semiconductor export controls tightened');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('semiconductor');
    });

    it('should mark content with "franklinwh" as high priority', () => {
      const result = classifyCompliancePriority('FranklinWH mentioned in trade review');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('franklinwh');
    });
  });

  describe('case insensitivity', () => {
    it('should match keywords case-insensitively', () => {
      const result = classifyCompliancePriority('BATTERY LITHIUM SEMICONDUCTOR');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('lithium');
      expect(result.matchedKeywords).toContain('battery');
      expect(result.matchedKeywords).toContain('semiconductor');
    });

    it('should match mixed case keywords', () => {
      const result = classifyCompliancePriority('New Li-Ion battery regulations');
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('li-ion');
    });
  });

  describe('multiple keyword matches', () => {
    it('should return all matched keywords', () => {
      const result = classifyCompliancePriority(
        'New tariff on battery and semiconductor imports, affecting energy storage systems'
      );
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('battery');
      expect(result.matchedKeywords).toContain('semiconductor');
      expect(result.matchedKeywords).toContain('energy storage');
      expect(result.matchedKeywords.length).toBeGreaterThanOrEqual(3);
    });
  });

  describe('normal priority classification', () => {
    it('should mark unrelated content as normal priority', () => {
      const result = classifyCompliancePriority('Agricultural import quotas adjusted for 2024');
      expect(result.priority).toBe('normal');
      expect(result.matchedKeywords).toEqual([]);
    });

    it('should mark generic trade content as normal priority', () => {
      const result = classifyCompliancePriority('General trade agreement signed between nations');
      expect(result.priority).toBe('normal');
      expect(result.matchedKeywords).toEqual([]);
    });
  });

  describe('edge cases', () => {
    it('should return normal priority for empty content', () => {
      const result = classifyCompliancePriority('');
      expect(result.priority).toBe('normal');
      expect(result.matchedKeywords).toEqual([]);
    });

    it('should return normal priority for whitespace-only content', () => {
      const result = classifyCompliancePriority('   \n\t  ');
      expect(result.priority).toBe('normal');
      expect(result.matchedKeywords).toEqual([]);
    });

    it('should support custom keyword list', () => {
      const customKeywords = ['custom-keyword', 'test-term'];
      const result = classifyCompliancePriority('This contains custom-keyword', customKeywords);
      expect(result.priority).toBe('high');
      expect(result.matchedKeywords).toContain('custom-keyword');
    });

    it('should return normal priority when custom keywords do not match', () => {
      const customKeywords = ['custom-keyword'];
      const result = classifyCompliancePriority('No match here', customKeywords);
      expect(result.priority).toBe('normal');
      expect(result.matchedKeywords).toEqual([]);
    });
  });

  describe('SUPPLY_CHAIN_KEYWORDS constant', () => {
    it('should contain both Chinese and English keywords', () => {
      const hasChineseKeyword = SUPPLY_CHAIN_KEYWORDS.some((k) => /[\u4e00-\u9fff]/.test(k));
      const hasEnglishKeyword = SUPPLY_CHAIN_KEYWORDS.some((k) => /^[a-zA-Z]/.test(k));
      expect(hasChineseKeyword).toBe(true);
      expect(hasEnglishKeyword).toBe(true);
    });

    it('should include core supply chain keywords', () => {
      expect(SUPPLY_CHAIN_KEYWORDS).toContain('电池');
      expect(SUPPLY_CHAIN_KEYWORDS).toContain('储能设备');
      expect(SUPPLY_CHAIN_KEYWORDS).toContain('电子元器件');
      expect(SUPPLY_CHAIN_KEYWORDS).toContain('lithium');
      expect(SUPPLY_CHAIN_KEYWORDS).toContain('battery');
      expect(SUPPLY_CHAIN_KEYWORDS).toContain('energy storage');
    });
  });
});
