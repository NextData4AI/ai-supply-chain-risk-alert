import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { loadConfig, safeConfigForLogging, type AppConfig } from './config.js';

describe('Config', () => {
  const originalEnv = process.env;

  beforeEach(() => {
    // Reset env to a clean state with all required vars
    process.env = {
      ...originalEnv,
      DB_HOST: 'db.example.com',
      DB_PORT: '5433',
      DB_NAME: 'testdb',
      DB_USER: 'testuser',
      DB_PASSWORD: 'testpass',
      AWS_REGION: 'us-west-2',
      BEDROCK_AGENT_ID: 'agent-123',
      BEDROCK_AGENT_ALIAS_ID: 'alias-456',
      DINGTALK_WEBHOOK_URL: 'https://oapi.dingtalk.com/robot/send?token=abc',
      DINGTALK_SECRET: 'SEC-secret-123',
      QICHACHA_API_KEY: 'qcc-key-789',
      QICHACHA_API_SECRET: 'qcc-secret-012',
      OCTOPART_API_KEY: 'octo-key-345',
      CRAWL_CRON: '0 5 * * *',
      ANALYSIS_CRON: '0 7 * * *',
      PUSH_CRON: '0 9 * * *',
      ENCRYPTION_KEY: 'enc-key-678',
      LOG_LEVEL: 'debug',
    };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('loadConfig', () => {
    it('should load config from environment variables', () => {
      const config = loadConfig();

      expect(config.dbHost).toBe('db.example.com');
      expect(config.dbPort).toBe(5433);
      expect(config.dbName).toBe('testdb');
      expect(config.dbUser).toBe('testuser');
      expect(config.dbPassword).toBe('testpass');
      expect(config.awsRegion).toBe('us-west-2');
      expect(config.bedrockAgentId).toBe('agent-123');
      expect(config.dingtalkWebhookUrl).toBe('https://oapi.dingtalk.com/robot/send?token=abc');
      expect(config.dingtalkSecret).toBe('SEC-secret-123');
      expect(config.qichachaApiKey).toBe('qcc-key-789');
      expect(config.octopartApiKey).toBe('octo-key-345');
      expect(config.crawlCron).toBe('0 5 * * *');
      expect(config.logLevel).toBe('debug');
    });

    it('should use default values when env vars are not set', () => {
      // Remove optional vars to test defaults
      delete process.env.DB_HOST;
      delete process.env.DB_PORT;
      delete process.env.CRAWL_CRON;
      delete process.env.LOG_LEVEL;

      const config = loadConfig();

      expect(config.dbHost).toBe('localhost');
      expect(config.dbPort).toBe(5432);
      expect(config.crawlCron).toBe('0 4 * * *');
      expect(config.logLevel).toBe('info');
    });
  });

  describe('safeConfigForLogging', () => {
    it('should mask sensitive fields with ***', () => {
      const config = loadConfig();
      const safe = safeConfigForLogging(config);

      // Sensitive fields should be masked
      expect(safe.dbPassword).toBe('***');
      expect(safe.dingtalkSecret).toBe('***');
      expect(safe.dingtalkWebhookUrl).toBe('***');
      expect(safe.qichachaApiKey).toBe('***');
      expect(safe.qichachaApiSecret).toBe('***');
      expect(safe.octopartApiKey).toBe('***');
      expect(safe.encryptionKey).toBe('***');
    });

    it('should not mask non-sensitive fields', () => {
      const config = loadConfig();
      const safe = safeConfigForLogging(config);

      expect(safe.dbHost).toBe('db.example.com');
      expect(safe.dbPort).toBe(5433);
      expect(safe.dbName).toBe('testdb');
      expect(safe.awsRegion).toBe('us-west-2');
      expect(safe.logLevel).toBe('debug');
    });

    it('should not contain any plaintext API keys', () => {
      const config = loadConfig();
      const safe = safeConfigForLogging(config);
      const safeStr = JSON.stringify(safe);

      // Ensure no sensitive values leak
      expect(safeStr).not.toContain('testpass');
      expect(safeStr).not.toContain('SEC-secret-123');
      expect(safeStr).not.toContain('qcc-key-789');
      expect(safeStr).not.toContain('qcc-secret-012');
      expect(safeStr).not.toContain('octo-key-345');
      expect(safeStr).not.toContain('enc-key-678');
    });
  });
});
