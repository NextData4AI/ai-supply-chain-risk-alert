/**
 * Scheduler - 基于 node-cron 的定时任务调度器
 *
 * 配置三个定时任务：
 * - 爬取任务 (默认 04:00)
 * - 分析任务 (默认 06:00)
 * - 推送任务 (默认 08:00)
 *
 * 支持手动触发 crawl / analysis / push 任务。
 *
 * Requirements: 10.1, 10.3
 */

import cron, { type ScheduledTask } from 'node-cron';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('Scheduler');

export interface SchedulerConfig {
  crawlCron: string;
  analysisCron: string;
  pushCron: string;
}

export type TaskType = 'crawl' | 'analysis' | 'push';
export type TaskCallback = () => Promise<void>;

export interface SchedulerCallbacks {
  crawl: TaskCallback;
  analysis: TaskCallback;
  push: TaskCallback;
}

const DEFAULT_CONFIG: SchedulerConfig = {
  crawlCron: '0 4 * * *',
  analysisCron: '0 6 * * *',
  pushCron: '0 8 * * *',
};

export class Scheduler {
  private readonly config: SchedulerConfig;
  private readonly callbacks: SchedulerCallbacks;
  private readonly tasks: Map<TaskType, ScheduledTask> = new Map();
  private running = false;

  constructor(config: Partial<SchedulerConfig>, callbacks: SchedulerCallbacks) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.callbacks = callbacks;
  }

  /**
   * 启动所有定时任务。
   */
  start(): void {
    if (this.running) {
      logger.warn('Scheduler is already running');
      return;
    }

    this.scheduleTask('crawl', this.config.crawlCron, this.callbacks.crawl);
    this.scheduleTask('analysis', this.config.analysisCron, this.callbacks.analysis);
    this.scheduleTask('push', this.config.pushCron, this.callbacks.push);

    this.running = true;
    logger.info('Scheduler started', {
      crawlCron: this.config.crawlCron,
      analysisCron: this.config.analysisCron,
      pushCron: this.config.pushCron,
    });
  }

  /**
   * 停止所有定时任务。
   */
  stop(): void {
    if (!this.running) {
      logger.warn('Scheduler is not running');
      return;
    }

    for (const [taskType, task] of this.tasks) {
      task.stop();
      logger.info(`Stopped task: ${taskType}`);
    }
    this.tasks.clear();
    this.running = false;
    logger.info('Scheduler stopped');
  }

  /**
   * 手动触发指定类型的任务。
   */
  async triggerManual(taskType: TaskType): Promise<void> {
    const callback = this.callbacks[taskType];
    if (!callback) {
      throw new Error(`Unknown task type: ${taskType}`);
    }

    logger.info(`Manually triggering task: ${taskType}`);
    const startTime = Date.now();

    try {
      await callback();
      const duration = Date.now() - startTime;
      logger.info(`Manual task completed: ${taskType}`, { durationMs: duration });
    } catch (error) {
      const duration = Date.now() - startTime;
      logger.logError(error, { taskType, durationMs: duration, trigger: 'manual' });
      throw error;
    }
  }

  /**
   * 返回调度器是否正在运行。
   */
  isRunning(): boolean {
    return this.running;
  }

  /**
   * 返回当前配置。
   */
  getConfig(): Readonly<SchedulerConfig> {
    return { ...this.config };
  }

  private scheduleTask(taskType: TaskType, cronExpr: string, callback: TaskCallback): void {
    if (!cron.validate(cronExpr)) {
      throw new Error(`Invalid cron expression for ${taskType}: ${cronExpr}`);
    }

    const task = cron.schedule(cronExpr, async () => {
      logger.info(`Cron triggered task: ${taskType}`);
      const startTime = Date.now();

      try {
        await callback();
        const duration = Date.now() - startTime;
        logger.info(`Cron task completed: ${taskType}`, { durationMs: duration });
      } catch (error) {
        const duration = Date.now() - startTime;
        logger.logError(error, { taskType, durationMs: duration, trigger: 'cron' });
      }
    });

    this.tasks.set(taskType, task);
    logger.info(`Scheduled task: ${taskType} with cron: ${cronExpr}`);
  }
}
