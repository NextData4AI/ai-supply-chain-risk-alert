/**
 * DingTalkPushService - 钉钉 Webhook 推送服务
 *
 * 负责：
 * - 每日定时推送（汇总当日所有简报）
 * - 高危情报即时推送（critical risk level）
 * - 集成 RetryPolicy 实现推送失败重试
 * - 推送完成后写入 PUSH_RECORD 表
 *
 * 钉钉 Webhook 签名：HMAC-SHA256(timestamp + "\n" + secret)
 *
 * Requirements: 7.3, 8.1, 8.3, 8.4, 8.5
 */

import { createHmac, randomUUID } from 'node:crypto';
import axios from 'axios';
import type { IntelligenceBriefing } from '../analysis/analysis-engine.js';
import { MarkdownFormatter } from './markdown-formatter.js';
import { RetryPolicy } from '../utils/retry-policy.js';
import type { PushRecordRepository, PushRecord } from '../db/repositories/push-record-repository.js';
import { createLogger } from '../utils/logger.js';

const logger = createLogger('DingTalkPushService');

export interface DingTalkConfig {
  webhookUrl: string;
  secret: string;
  maxRetries: number; // 默认 3
}

export interface DingTalkPushRecord {
  id: string;
  pushedAt: Date;
  status: 'success' | 'failed';
  briefingIds: string[];
  messageSummary: string;
  retryCount: number;
}

/**
 * 计算钉钉 Webhook 签名
 * sign = Base64(HmacSHA256(timestamp + "\n" + secret, secret))
 */
export function computeSignature(timestamp: number, secret: string): string {
  const stringToSign = `${timestamp}\n${secret}`;
  const hmac = createHmac('sha256', secret);
  hmac.update(stringToSign);
  return hmac.digest('base64');
}

/**
 * 构建带签名的 Webhook URL
 */
export function buildSignedUrl(webhookUrl: string, secret: string, timestamp: number): string {
  const sign = computeSignature(timestamp, secret);
  return `${webhookUrl}&timestamp=${timestamp}&sign=${encodeURIComponent(sign)}`;
}

export class DingTalkPushService {
  private readonly config: DingTalkConfig;
  private readonly formatter: MarkdownFormatter;
  private readonly retryPolicy: RetryPolicy;
  private readonly pushRecordRepo: PushRecordRepository | null;

  constructor(
    config: DingTalkConfig,
    pushRecordRepo?: PushRecordRepository,
    formatter?: MarkdownFormatter,
  ) {
    this.config = config;
    this.formatter = formatter ?? new MarkdownFormatter();
    this.pushRecordRepo = pushRecordRepo ?? null;
    this.retryPolicy = new RetryPolicy({
      maxRetries: config.maxRetries,
      baseDelayMs: 1000,
      maxDelayMs: 30000,
    });
  }

  /**
   * 每日定时推送 - 汇总当日所有简报
   *
   * Requirement 8.1: 将当日所有情报简报汇总为 Markdown 格式消息推送
   * Requirement 8.3: 5 分钟内完成推送
   * Requirement 8.4: 推送失败重试 3 次
   * Requirement 8.5: 推送记录写入 PUSH_RECORD 表
   */
  async pushDaily(briefings: IntelligenceBriefing[]): Promise<DingTalkPushRecord> {
    const briefingIds = briefings.map((b) => b.id);
    const markdown = this.formatter.formatDailyDigest(briefings);
    const title = `📋 每日供应链情报简报（${briefings.length} 条）`;

    return this.sendAndRecord(title, markdown, briefingIds);
  }

  /**
   * 高危情报即时推送
   *
   * Requirement 7.3: critical 风险等级的简报立即触发推送
   * Requirement 8.4: 推送失败重试 3 次
   * Requirement 8.5: 推送记录写入 PUSH_RECORD 表
   */
  async pushUrgent(briefing: IntelligenceBriefing): Promise<DingTalkPushRecord> {
    const markdown = this.formatter.formatSingleBriefing(briefing);
    const title = `🚨 高危情报：${briefing.facts.split(/[。\n]/)[0] || briefing.facts}`;

    return this.sendAndRecord(title, markdown, [briefing.id]);
  }

  /**
   * 发送 Webhook 消息并记录推送结果
   */
  private async sendAndRecord(
    title: string,
    markdownText: string,
    briefingIds: string[],
  ): Promise<DingTalkPushRecord> {
    let retryCount = 0;
    let status: 'success' | 'failed' = 'failed';

    try {
      await this.retryPolicy.execute(async () => {
        retryCount++;
        await this.sendWebhook(title, markdownText);
      });
      status = 'success';
      // retryCount counts total attempts; the first attempt is not a retry
      retryCount = retryCount - 1;
    } catch (error) {
      status = 'failed';
      retryCount = this.config.maxRetries;
      logger.logError(error, {
        context: 'sendAndRecord',
        briefingIds,
      });
    }

    const record: DingTalkPushRecord = {
      id: randomUUID(),
      pushedAt: new Date(),
      status,
      briefingIds,
      messageSummary: title,
      retryCount,
    };

    // Persist to PUSH_RECORD table
    await this.persistRecord(record);

    logger.info('Push completed', {
      id: record.id,
      status: record.status,
      retryCount: record.retryCount,
      briefingCount: briefingIds.length,
    });

    return record;
  }

  /**
   * 发送钉钉 Webhook 请求
   * 使用 HMAC-SHA256 签名
   */
  private async sendWebhook(title: string, markdownText: string): Promise<void> {
    const timestamp = Date.now();
    const url = buildSignedUrl(this.config.webhookUrl, this.config.secret, timestamp);

    const body = {
      msgtype: 'markdown',
      markdown: {
        title,
        text: markdownText,
      },
    };

    const response = await axios.post(url, body, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 10000,
    });

    // DingTalk returns errcode 0 for success
    if (response.data?.errcode !== 0) {
      throw new Error(
        `DingTalk API error: errcode=${response.data?.errcode}, errmsg=${response.data?.errmsg}`,
      );
    }
  }

  /**
   * 持久化推送记录到 PUSH_RECORD 表
   * Requirement 8.5
   */
  private async persistRecord(record: DingTalkPushRecord): Promise<void> {
    if (!this.pushRecordRepo) {
      logger.warn('PushRecordRepository not configured, skipping persistence');
      return;
    }

    try {
      await this.pushRecordRepo.create({
        pushedAt: record.pushedAt,
        status: record.status,
        messageSummary: record.messageSummary,
        retryCount: record.retryCount,
      });
    } catch (error) {
      // Don't let persistence failure break the push flow
      logger.logError(error, {
        context: 'persistRecord',
        recordId: record.id,
      });
    }
  }
}
