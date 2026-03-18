/**
 * RetryPolicy - 指数退避重试策略工具类
 *
 * 用于爬取引擎、AI 分析引擎、钉钉推送等场景的统一重试机制。
 * 延迟计算公式: delay = min(baseDelayMs * 2^attempt, maxDelayMs)
 */

export interface RetryConfig {
  maxRetries: number;
  baseDelayMs: number;
  maxDelayMs: number;
}

export const defaultRetryConfig: RetryConfig = {
  maxRetries: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
};

export class RetryPolicy {
  private readonly config: RetryConfig;

  constructor(config: Partial<RetryConfig> = {}) {
    this.config = { ...defaultRetryConfig, ...config };
  }

  /**
   * 计算第 attempt 次重试的延迟时间（毫秒）。
   * attempt 从 0 开始（第一次重试 = attempt 0）。
   */
  calculateDelay(attempt: number): number {
    const delay = this.config.baseDelayMs * Math.pow(2, attempt);
    return Math.min(delay, this.config.maxDelayMs);
  }

  /**
   * 执行带重试的异步操作。
   * 首次调用 fn 不算重试；失败后最多重试 maxRetries 次。
   */
  async execute<T>(fn: () => Promise<T>): Promise<T> {
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.config.maxRetries; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error;
        if (attempt < this.config.maxRetries) {
          const delay = this.calculateDelay(attempt);
          await this.sleep(delay);
        }
      }
    }

    throw lastError;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }
}
