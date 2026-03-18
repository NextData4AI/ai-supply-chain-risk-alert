import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  FailureTracker,
  FAILURE_ALERT_THRESHOLD,
  type FailurePersistence,
  type FailureAlert,
} from './failure-tracker.js';

describe('FailureTracker', () => {
  let tracker: FailureTracker;

  beforeEach(() => {
    tracker = new FailureTracker();
  });

  const SOURCE_ID = 'ti-pcn';
  const SOURCE_NAME = 'TI PCN';
  const URL = 'https://ti.com/pcn';
  const REASON = 'network timeout';

  describe('recordFailure', () => {
    it('should return null when consecutive failures are below threshold', async () => {
      const result = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(result).toBeNull();
    });

    it('should return null after 2 consecutive failures (below threshold of 3)', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      const result = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(result).toBeNull();
    });

    it('should return alert on exactly 3 consecutive failures', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      const alert = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);

      expect(alert).not.toBeNull();
      expect(alert!.sourceName).toBe(SOURCE_NAME);
      expect(alert!.url).toBe(URL);
      expect(alert!.reason).toBe(REASON);
      expect(alert!.lastSuccessTime).toBeNull();
    });

    it('should continue returning alerts after threshold is exceeded', async () => {
      for (let i = 0; i < FAILURE_ALERT_THRESHOLD; i++) {
        await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      }
      // 4th failure should also trigger alert
      const alert = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(alert).not.toBeNull();
    });

    it('should include lastSuccessTime when source had a prior success', async () => {
      await tracker.recordSuccess(SOURCE_ID);
      const successTime = tracker.getLastSuccessTime(SOURCE_ID);

      for (let i = 0; i < FAILURE_ALERT_THRESHOLD; i++) {
        await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      }

      const alert = (await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON)) as FailureAlert;
      // After 3 failures above, the 4th triggers alert too, but let's check the 3rd
      // Actually we already have 3 + 1 = 4 failures, all >= threshold return alert
      // Let's redo: the 3rd call above already returned an alert
      expect(alert).not.toBeNull();
      expect(alert.lastSuccessTime).toEqual(successTime);
    });

    it('should track different sources independently', async () => {
      // Fail source A twice
      await tracker.recordFailure('src-a', 'Source A', 'https://a.com', 'err');
      await tracker.recordFailure('src-a', 'Source A', 'https://a.com', 'err');

      // Fail source B three times
      for (let i = 0; i < FAILURE_ALERT_THRESHOLD; i++) {
        await tracker.recordFailure('src-b', 'Source B', 'https://b.com', 'err');
      }

      expect(tracker.getConsecutiveFailures('src-a')).toBe(2);
      expect(tracker.getConsecutiveFailures('src-b')).toBe(3);
    });

    it('should use the latest reason in the alert', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, 'first error');
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, 'second error');
      const alert = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, 'third error');

      expect(alert).not.toBeNull();
      expect(alert!.reason).toBe('third error');
    });
  });

  describe('recordSuccess', () => {
    it('should reset consecutive failures to 0', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(tracker.getConsecutiveFailures(SOURCE_ID)).toBe(2);

      await tracker.recordSuccess(SOURCE_ID);
      expect(tracker.getConsecutiveFailures(SOURCE_ID)).toBe(0);
    });

    it('should set lastSuccessTime', async () => {
      const before = new Date();
      await tracker.recordSuccess(SOURCE_ID);
      const after = new Date();

      const lastSuccess = tracker.getLastSuccessTime(SOURCE_ID);
      expect(lastSuccess).not.toBeNull();
      expect(lastSuccess!.getTime()).toBeGreaterThanOrEqual(before.getTime());
      expect(lastSuccess!.getTime()).toBeLessThanOrEqual(after.getTime());
    });

    it('should prevent alert after reset even if failures resume', async () => {
      // 2 failures, then success, then 2 more failures = no alert
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordSuccess(SOURCE_ID);

      const r1 = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      const r2 = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);

      expect(r1).toBeNull();
      expect(r2).toBeNull();
      expect(tracker.getConsecutiveFailures(SOURCE_ID)).toBe(2);
    });

    it('should require 3 new consecutive failures after reset to trigger alert', async () => {
      // 2 failures -> success -> 3 failures -> alert
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordSuccess(SOURCE_ID);

      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      const alert = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);

      expect(alert).not.toBeNull();
      expect(alert!.lastSuccessTime).not.toBeNull();
    });
  });

  describe('getConsecutiveFailures', () => {
    it('should return 0 for unknown source', () => {
      expect(tracker.getConsecutiveFailures('unknown')).toBe(0);
    });

    it('should return current failure count', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(tracker.getConsecutiveFailures(SOURCE_ID)).toBe(1);

      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(tracker.getConsecutiveFailures(SOURCE_ID)).toBe(2);
    });
  });

  describe('getLastSuccessTime', () => {
    it('should return null for unknown source', () => {
      expect(tracker.getLastSuccessTime('unknown')).toBeNull();
    });

    it('should return null when source has never succeeded', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(tracker.getLastSuccessTime(SOURCE_ID)).toBeNull();
    });
  });

  describe('persistence integration', () => {
    let mockPersistence: FailurePersistence;

    beforeEach(() => {
      mockPersistence = {
        incrementFailures: vi.fn().mockResolvedValue(1),
        recordSuccess: vi.fn().mockResolvedValue(true),
      };
      tracker = new FailureTracker(mockPersistence);
    });

    it('should call incrementFailures on persistence when recording failure', async () => {
      await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      expect(mockPersistence.incrementFailures).toHaveBeenCalledWith(SOURCE_ID);
    });

    it('should call recordSuccess on persistence when recording success', async () => {
      await tracker.recordSuccess(SOURCE_ID);
      expect(mockPersistence.recordSuccess).toHaveBeenCalledWith(SOURCE_ID);
    });

    it('should still track failures correctly with persistence', async () => {
      for (let i = 0; i < FAILURE_ALERT_THRESHOLD; i++) {
        await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      }

      expect(mockPersistence.incrementFailures).toHaveBeenCalledTimes(FAILURE_ALERT_THRESHOLD);
      expect(tracker.getConsecutiveFailures(SOURCE_ID)).toBe(FAILURE_ALERT_THRESHOLD);
    });
  });

  describe('alert content validation', () => {
    it('should include all four required fields in alert', async () => {
      for (let i = 0; i < FAILURE_ALERT_THRESHOLD; i++) {
        await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);
      }

      // Get the alert from the threshold-reaching call
      // We need to re-trigger since the 3rd call already returned it
      const alert = await tracker.recordFailure(SOURCE_ID, SOURCE_NAME, URL, REASON);

      expect(alert).toHaveProperty('sourceName');
      expect(alert).toHaveProperty('url');
      expect(alert).toHaveProperty('reason');
      expect(alert).toHaveProperty('lastSuccessTime');
    });

    it('alert threshold constant should be 3', () => {
      expect(FAILURE_ALERT_THRESHOLD).toBe(3);
    });
  });
});
