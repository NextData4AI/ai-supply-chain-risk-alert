/**
 * Logger - 基于 winston 的结构化日志工具
 *
 * 确保错误日志包含时间戳、组件名称、错误类型和堆栈信息。
 * 支持创建带组件名称的子日志器。
 */

import winston from 'winston';

export interface ErrorLogEntry {
  timestamp: string;
  component: string;
  errorType: string;
  stack: string;
  message: string;
  level: string;
}

/**
 * 从未知错误值中提取结构化字段。
 */
function extractErrorInfo(error: unknown): {
  errorType: string;
  stack: string;
  message: string;
} {
  if (error instanceof Error) {
    return {
      errorType: error.constructor.name || 'Error',
      stack: error.stack || new Error(error.message).stack || 'no stack available',
      message: error.message || 'unknown error',
    };
  }

  const message = String(error) || 'unknown error';
  return {
    errorType: typeof error === 'object' && error !== null
      ? error.constructor?.name || 'UnknownError'
      : 'UnknownError',
    stack: new Error(message).stack || 'no stack available',
    message,
  };
}

/**
 * 创建 winston 日志器实例。
 */
function createWinstonLogger(): winston.Logger {
  return winston.createLogger({
    level: process.env.LOG_LEVEL || 'info',
    format: winston.format.combine(
      winston.format.timestamp({ format: 'YYYY-MM-DDTHH:mm:ss.SSSZ' }),
      winston.format.json(),
    ),
    transports: [
      new winston.transports.Console(),
    ],
  });
}

export class Logger {
  private readonly winstonLogger: winston.Logger;
  private readonly component: string;

  constructor(component: string, winstonLogger?: winston.Logger) {
    this.component = component;
    this.winstonLogger = winstonLogger ?? createWinstonLogger();
  }

  /**
   * 创建带组件名称的子日志器。
   */
  child(component: string): Logger {
    return new Logger(component, this.winstonLogger);
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.winstonLogger.info(message, { component: this.component, ...meta });
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.winstonLogger.warn(message, { component: this.component, ...meta });
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    this.winstonLogger.debug(message, { component: this.component, ...meta });
  }

  /**
   * 记录错误日志，确保包含时间戳、组件名称、错误类型和堆栈信息。
   * 返回结构化的 ErrorLogEntry 以便测试验证。
   */
  logError(error: unknown, meta?: Record<string, unknown>): ErrorLogEntry {
    const { errorType, stack, message } = extractErrorInfo(error);
    const timestamp = new Date().toISOString();

    const entry: ErrorLogEntry = {
      timestamp,
      component: this.component,
      errorType,
      stack,
      message,
      level: 'error',
    };

    this.winstonLogger.error(message, {
      component: this.component,
      errorType,
      stack,
      timestamp,
      ...meta,
    });

    return entry;
  }
}

/**
 * 创建指定组件的日志器。
 */
export function createLogger(component: string): Logger {
  return new Logger(component);
}

/** 默认日志器实例 */
export const logger = createLogger('system');
