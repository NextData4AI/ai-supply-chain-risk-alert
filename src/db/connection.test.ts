import { describe, it, expect, vi } from 'vitest';
import { createPool, closePool } from './connection.js';

describe('connection', () => {
  describe('createPool', () => {
    it('should create a pool with the provided config', () => {
      const pool = createPool({
        dbHost: 'localhost',
        dbPort: 5432,
        dbName: 'testdb',
        dbUser: 'user',
        dbPassword: 'pass',
      });
      expect(pool).toBeDefined();
      // Clean up — end the pool so it doesn't hang
      pool.end();
    });
  });

  describe('closePool', () => {
    it('should call pool.end()', async () => {
      const pool = createPool({
        dbHost: 'localhost',
        dbPort: 5432,
        dbName: 'testdb',
        dbUser: 'user',
        dbPassword: 'pass',
      });
      await closePool(pool);
      // After closing, attempting to connect should fail
      await expect(pool.query('SELECT 1')).rejects.toThrow();
    });
  });
});
