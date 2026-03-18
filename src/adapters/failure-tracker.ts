/**
 * FailureTracker - 连续失败计数和告警触发
 *
 * 当同一数据源连续 3 次失败时生成告警，告警内容包含数据源名称、URL、失败原因和上次成功时间。
 *
 * Requirements: 1.4, 10.2
 */

import { createLogger } from '../utils/logger.js';

/** 连续失败触发告警的阈值 */
export const FAILURE_ALERT_THRESHOLD = 3;

/** 告警对象 */
export interface FailureAlert {
  sourceName: string;
  url: string;
  reason: string;
  lastSuccessTime: Date | null;
}

/** 每个数据源的内部跟踪状态 */
interface SourceFailureState {
  consecutiveFailures: number;
  lastSuccessTime: Date | null;
}

/**
 * 可选的持久化委托接口，用于将失败/成功状态同步到数据库。
 * 与 DataSourceRepository 的 incrementFailures / recordSuccess 对齐。
 */
export interface FailurePersistence {
  incrementFailures(sourceId: string): Promise<number>;
  recordSuccess(sourceId: string): Promise<boolean>;
}

export class FailureTracker {
  private readonly states = new Map<string, SourceFailureState>();
  private readonly logger = createLogger('FailureTracker');
  private readonly persistence: FailurePersistence | null;

  constructor(persistence?: FailurePersistence) {
    this.persistence = persistence ?? null;
  }

  /**
   * 记录一次失败。返回告警对象（当连续失败次数达到阈值时），否则返回 null。
   */
  async recordFailure(
    sourceId: string,
    sourceName: string,
    url: string,
    reason: string,
  ): Promise<FailureAlert | null> {
    const state = this.getOrCreateState(sourceId);
    state.consecutiveFailures++;

    if (this.persistence) {
      await this.persistence.incrementFailures(sourceId);
    }

    this.logger.warn(`Data source failure recorded`, {
      sourceId,
      sourceName,
      consecutiveFailures: state.consecutiveFailures,
      reason,
    });

    if (state.consecutiveFailures >= FAILURE_ALERT_THRESHOLD) {
      const alert: FailureAlert = {
        sourceName,
        url,
        reason,
        lastSuccessTime: state.lastSuccessTime,
      };

      this.logger.logError(
        new Error(`Consecutive failure alert: ${sourceName} failed ${state.consecutiveFailures} times`),
        { sourceId, url, reason, lastSuccessTime: state.lastSuccessTime?.toISOString() ?? null },
      );

      return alert;
    }

    return null;
  }

  /**
   * 记录一次成功，重置连续失败计数。
   */
  async recordSuccess(sourceId: string): Promise<void> {
    const state = this.getOrCreateState(sourceId);
    state.consecutiveFailures = 0;
    state.lastSuccessTime = new Date();

    if (this.persistence) {
      await this.persistence.recordSuccess(sourceId);
    }

    this.logger.info(`Data source success recorded`, { sourceId });
  }

  /**
   * 获取指定数据源的连续失败次数。
   */
  getConsecutiveFailures(sourceId: string): number {
    return this.states.get(sourceId)?.consecutiveFailures ?? 0;
  }

  /**
   * 获取指定数据源的上次成功时间。
   */
  getLastSuccessTime(sourceId: string): Date | null {
    return this.states.get(sourceId)?.lastSuccessTime ?? null;
  }

  private getOrCreateState(sourceId: string): SourceFailureState {
    let state = this.states.get(sourceId);
    if (!state) {
      state = { consecutiveFailures: 0, lastSuccessTime: null };
      this.states.set(sourceId, state);
    }
    return state;
  }
}
