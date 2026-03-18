import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { SchedulerCallbacks, TaskType } from './scheduler.js';

// Mock node-cron before importing Scheduler
const mockSchedule = vi.fn();
const mockValidate = vi.fn();

vi.mock('node-cron', () => ({
  default: {
    schedule: mockSchedule,
    validate: mockValidate,
  },
}));

// Import after mocking
const { Scheduler } = await import('./scheduler.js');

function createMockCallbacks(): SchedulerCallbacks {
  return {
    crawl: vi.fn().mockResolvedValue(undefined),
    analysis: vi.fn().mockResolvedValue(undefined),
    push: vi.fn().mockResolvedValue(undefined),
  };
}

function createMockTask() {
  return { stop: vi.fn() };
}

describe('Scheduler', () => {
  let callbacks: SchedulerCallbacks;

  beforeEach(() => {
    vi.clearAllMocks();
    callbacks = createMockCallbacks();
    mockValidate.mockReturnValue(true);
    mockSchedule.mockReturnValue(createMockTask());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('constructor', () => {
    it('should use default cron expressions when none provided', () => {
      const scheduler = new Scheduler({}, callbacks);
      const config = scheduler.getConfig();
      expect(config.crawlCron).toBe('0 4 * * *');
      expect(config.analysisCron).toBe('0 6 * * *');
      expect(config.pushCron).toBe('0 8 * * *');
    });

    it('should allow overriding cron expressions', () => {
      const scheduler = new Scheduler({ crawlCron: '0 3 * * *' }, callbacks);
      const config = scheduler.getConfig();
      expect(config.crawlCron).toBe('0 3 * * *');
      expect(config.analysisCron).toBe('0 6 * * *');
    });
  });

  describe('start', () => {
    it('should schedule all three tasks', () => {
      const scheduler = new Scheduler({}, callbacks);
      scheduler.start();

      expect(mockSchedule).toHaveBeenCalledTimes(3);
      expect(mockSchedule).toHaveBeenCalledWith('0 4 * * *', expect.any(Function));
      expect(mockSchedule).toHaveBeenCalledWith('0 6 * * *', expect.any(Function));
      expect(mockSchedule).toHaveBeenCalledWith('0 8 * * *', expect.any(Function));
      expect(scheduler.isRunning()).toBe(true);
    });

    it('should not schedule again if already running', () => {
      const scheduler = new Scheduler({}, callbacks);
      scheduler.start();
      scheduler.start();

      expect(mockSchedule).toHaveBeenCalledTimes(3);
    });

    it('should throw on invalid cron expression', () => {
      mockValidate.mockReturnValue(false);
      const scheduler = new Scheduler({ crawlCron: 'invalid' }, callbacks);

      expect(() => scheduler.start()).toThrow('Invalid cron expression');
    });

    it('should invoke the callback when cron fires', async () => {
      let cronHandler: (() => Promise<void>) | undefined;
      mockSchedule.mockImplementation((_expr: string, handler: () => Promise<void>) => {
        // Capture the first scheduled handler (crawl)
        if (!cronHandler) cronHandler = handler;
        return createMockTask();
      });

      const scheduler = new Scheduler({}, callbacks);
      scheduler.start();

      expect(cronHandler).toBeDefined();
      await cronHandler!();
      expect(callbacks.crawl).toHaveBeenCalledOnce();
    });

    it('should not throw when cron callback fails', async () => {
      const error = new Error('crawl failed');
      (callbacks.crawl as ReturnType<typeof vi.fn>).mockRejectedValue(error);

      let cronHandler: (() => Promise<void>) | undefined;
      mockSchedule.mockImplementation((_expr: string, handler: () => Promise<void>) => {
        if (!cronHandler) cronHandler = handler;
        return createMockTask();
      });

      const scheduler = new Scheduler({}, callbacks);
      scheduler.start();

      // Cron handler should catch errors internally
      await expect(cronHandler!()).resolves.toBeUndefined();
    });
  });

  describe('stop', () => {
    it('should stop all scheduled tasks', () => {
      const mockTasks = [createMockTask(), createMockTask(), createMockTask()];
      let idx = 0;
      mockSchedule.mockImplementation(() => mockTasks[idx++]);

      const scheduler = new Scheduler({}, callbacks);
      scheduler.start();
      scheduler.stop();

      for (const task of mockTasks) {
        expect(task.stop).toHaveBeenCalledOnce();
      }
      expect(scheduler.isRunning()).toBe(false);
    });

    it('should be safe to call stop when not running', () => {
      const scheduler = new Scheduler({}, callbacks);
      expect(() => scheduler.stop()).not.toThrow();
    });

    it('should allow restarting after stop', () => {
      const scheduler = new Scheduler({}, callbacks);
      scheduler.start();
      scheduler.stop();
      scheduler.start();

      expect(mockSchedule).toHaveBeenCalledTimes(6); // 3 + 3
      expect(scheduler.isRunning()).toBe(true);
    });
  });

  describe('triggerManual', () => {
    it.each<TaskType>(['crawl', 'analysis', 'push'])(
      'should execute %s callback',
      async (taskType) => {
        const scheduler = new Scheduler({}, callbacks);
        await scheduler.triggerManual(taskType);
        expect(callbacks[taskType]).toHaveBeenCalledOnce();
      },
    );

    it('should work even when scheduler is not started', async () => {
      const scheduler = new Scheduler({}, callbacks);
      expect(scheduler.isRunning()).toBe(false);
      await scheduler.triggerManual('crawl');
      expect(callbacks.crawl).toHaveBeenCalledOnce();
    });

    it('should propagate errors from the callback', async () => {
      const error = new Error('analysis failed');
      (callbacks.analysis as ReturnType<typeof vi.fn>).mockRejectedValue(error);

      const scheduler = new Scheduler({}, callbacks);
      await expect(scheduler.triggerManual('analysis')).rejects.toThrow('analysis failed');
    });
  });
});
