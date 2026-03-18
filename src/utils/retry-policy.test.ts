import { describe, it, expect, vi } from 'vitest';
import { RetryPolicy, defaultRetryConfig } from './retry-policy.js';

describe('RetryPolicy', () => {
  describe('calculateDelay', () => {
    it('should compute exponential backoff: baseDelay * 2^attempt', () => {
      const policy = new RetryPolicy({ baseDelayMs: 1000, maxDelayMs: 30000 });
      expect(policy.calculateDelay(0)).toBe(1000);  // 1000 * 2^0
      expect(policy.calculateDelay(1)).toBe(2000);  // 1000 * 2^1
      expect(policy.calculateDelay(2)).toBe(4000);  // 1000 * 2^2
      expect(policy.calculateDelay(3)).toBe(8000);  // 1000 * 2^3
    });

    it('should cap delay at maxDelayMs', () => {
      const policy = new RetryPolicy({ baseDelayMs: 1000, maxDelayMs: 5000 });
      expect(policy.calculateDelay(0)).toBe(1000);
      expect(policy.calculateDelay(1)).toBe(2000);
      expect(policy.calculateDelay(2)).toBe(4000);
      expect(policy.calculateDelay(3)).toBe(5000); // capped
      expect(policy.calculateDelay(10)).toBe(5000); // still capped
    });

    it('should handle baseDelayMs of 0', () => {
      const policy = new RetryPolicy({ baseDelayMs: 0, maxDelayMs: 5000 });
      expect(policy.calculateDelay(0)).toBe(0);
      expect(policy.calculateDelay(5)).toBe(0);
    });

    it('should handle maxDelayMs equal to baseDelayMs', () => {
      const policy = new RetryPolicy({ baseDelayMs: 500, maxDelayMs: 500 });
      expect(policy.calculateDelay(0)).toBe(500);
      expect(policy.calculateDelay(1)).toBe(500);
    });
  });

  describe('defaultRetryConfig', () => {
    it('should have expected default values', () => {
      expect(defaultRetryConfig).toEqual({
        maxRetries: 3,
        baseDelayMs: 1000,
        maxDelayMs: 30000,
      });
    });

    it('should use defaults when no config provided', () => {
      const policy = new RetryPolicy();
      expect(policy.calculateDelay(0)).toBe(defaultRetryConfig.baseDelayMs);
    });
  });

  describe('execute', () => {
    it('should return result on first success without retrying', async () => {
      const policy = new RetryPolicy({ maxRetries: 3, baseDelayMs: 1, maxDelayMs: 10 });
      const fn = vi.fn().mockResolvedValue('ok');

      const result = await policy.execute(fn);

      expect(result).toBe('ok');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should retry on failure and return result on eventual success', async () => {
      const policy = new RetryPolicy({ maxRetries: 3, baseDelayMs: 1, maxDelayMs: 10 });
      const fn = vi.fn()
        .mockRejectedValueOnce(new Error('fail 1'))
        .mockRejectedValueOnce(new Error('fail 2'))
        .mockResolvedValue('recovered');

      const result = await policy.execute(fn);

      expect(result).toBe('recovered');
      expect(fn).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
    });

    it('should throw last error after exhausting all retries', async () => {
      const policy = new RetryPolicy({ maxRetries: 2, baseDelayMs: 1, maxDelayMs: 10 });
      const fn = vi.fn().mockRejectedValue(new Error('persistent failure'));

      await expect(policy.execute(fn)).rejects.toThrow('persistent failure');
      expect(fn).toHaveBeenCalledTimes(3); // 1 initial + 2 retries
    });

    it('should call fn exactly maxRetries + 1 times on persistent failure', async () => {
      const policy = new RetryPolicy({ maxRetries: 3, baseDelayMs: 1, maxDelayMs: 10 });
      const fn = vi.fn().mockRejectedValue(new Error('always fails'));

      await expect(policy.execute(fn)).rejects.toThrow('always fails');
      expect(fn).toHaveBeenCalledTimes(4); // 1 initial + 3 retries
    });

    it('should wait with exponential backoff between retries', async () => {
      const policy = new RetryPolicy({ maxRetries: 3, baseDelayMs: 100, maxDelayMs: 1000 });
      const fn = vi.fn().mockRejectedValue(new Error('fail'));

      const start = Date.now();
      await expect(policy.execute(fn)).rejects.toThrow('fail');
      const elapsed = Date.now() - start;

      // Expected delays: 100 + 200 + 400 = 700ms minimum
      // Allow some tolerance for timer imprecision
      expect(elapsed).toBeGreaterThanOrEqual(600);
    });

    it('should work with maxRetries = 0 (no retries)', async () => {
      const policy = new RetryPolicy({ maxRetries: 0, baseDelayMs: 1, maxDelayMs: 10 });
      const fn = vi.fn().mockRejectedValue(new Error('no retry'));

      await expect(policy.execute(fn)).rejects.toThrow('no retry');
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it('should preserve the original error type', async () => {
      const policy = new RetryPolicy({ maxRetries: 1, baseDelayMs: 1, maxDelayMs: 10 });

      class CustomError extends Error {
        constructor(public code: number) {
          super('custom');
        }
      }

      const fn = vi.fn().mockRejectedValue(new CustomError(42));

      try {
        await policy.execute(fn);
        expect.unreachable('should have thrown');
      } catch (err) {
        expect(err).toBeInstanceOf(CustomError);
        expect((err as CustomError).code).toBe(42);
      }
    });
  });
});
