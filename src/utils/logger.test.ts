import { describe, it, expect } from 'vitest';
import { Logger, createLogger, logger } from './logger.js';

describe('Logger', () => {
  describe('logError', () => {
    it('should return entry with all four required fields non-empty for Error instances', () => {
      const log = new Logger('CrawlerEngine');
      const entry = log.logError(new Error('connection timeout'));

      expect(entry.timestamp).toBeTruthy();
      expect(entry.component).toBe('CrawlerEngine');
      expect(entry.errorType).toBe('Error');
      expect(entry.stack).toBeTruthy();
      expect(entry.stack).toContain('connection timeout');
      expect(entry.message).toBe('connection timeout');
      expect(entry.level).toBe('error');
    });

    it('should capture custom error class name as errorType', () => {
      class NetworkError extends Error {
        constructor(message: string) {
          super(message);
          this.name = 'NetworkError';
        }
      }

      const log = new Logger('AdapterManager');
      const entry = log.logError(new NetworkError('DNS resolution failed'));

      expect(entry.errorType).toBe('NetworkError');
      expect(entry.component).toBe('AdapterManager');
      expect(entry.message).toBe('DNS resolution failed');
      expect(entry.stack).toBeTruthy();
    });

    it('should handle string errors', () => {
      const log = new Logger('Scheduler');
      const entry = log.logError('something went wrong');

      expect(entry.timestamp).toBeTruthy();
      expect(entry.component).toBe('Scheduler');
      expect(entry.errorType).toBe('UnknownError');
      expect(entry.stack).toBeTruthy();
      expect(entry.message).toBe('something went wrong');
    });

    it('should handle null/undefined errors', () => {
      const log = new Logger('AnalysisEngine');

      const entryNull = log.logError(null);
      expect(entryNull.timestamp).toBeTruthy();
      expect(entryNull.component).toBe('AnalysisEngine');
      expect(entryNull.errorType).toBe('UnknownError');
      expect(entryNull.stack).toBeTruthy();

      const entryUndef = log.logError(undefined);
      expect(entryUndef.timestamp).toBeTruthy();
      expect(entryUndef.component).toBe('AnalysisEngine');
      expect(entryUndef.errorType).toBe('UnknownError');
      expect(entryUndef.stack).toBeTruthy();
    });

    it('should handle object errors without stack', () => {
      const log = new Logger('PushService');
      const entry = log.logError({ code: 500, reason: 'internal' });

      expect(entry.timestamp).toBeTruthy();
      expect(entry.component).toBe('PushService');
      expect(entry.errorType).toBeTruthy();
      expect(entry.stack).toBeTruthy();
    });

    it('should produce valid ISO timestamp', () => {
      const log = new Logger('TestComponent');
      const entry = log.logError(new Error('test'));

      const parsed = new Date(entry.timestamp);
      expect(parsed.getTime()).not.toBeNaN();
    });

    it('should ensure all four required fields are non-empty strings', () => {
      const log = new Logger('Validator');
      const entry = log.logError(new TypeError('invalid type'));

      // Property 14: timestamp, component, errorType, stack must all be non-empty
      expect(typeof entry.timestamp).toBe('string');
      expect(entry.timestamp.length).toBeGreaterThan(0);

      expect(typeof entry.component).toBe('string');
      expect(entry.component.length).toBeGreaterThan(0);

      expect(typeof entry.errorType).toBe('string');
      expect(entry.errorType.length).toBeGreaterThan(0);

      expect(typeof entry.stack).toBe('string');
      expect(entry.stack.length).toBeGreaterThan(0);
    });
  });

  describe('child', () => {
    it('should create a child logger with a different component name', () => {
      const parent = new Logger('System');
      const child = parent.child('CrawlerEngine');
      const entry = child.logError(new Error('test'));

      expect(entry.component).toBe('CrawlerEngine');
    });
  });

  describe('createLogger', () => {
    it('should create a logger with the given component name', () => {
      const log = createLogger('MyComponent');
      const entry = log.logError(new Error('test'));

      expect(entry.component).toBe('MyComponent');
    });
  });

  describe('default logger', () => {
    it('should be a Logger instance with component "system"', () => {
      expect(logger).toBeInstanceOf(Logger);
      const entry = logger.logError(new Error('test'));
      expect(entry.component).toBe('system');
    });
  });
});
