import { describe, it, expect } from 'vitest';
import { encrypt, decrypt, generateEncryptionKey } from './encryption.js';

describe('Encryption', () => {
  const key = generateEncryptionKey();

  describe('encrypt / decrypt round-trip', () => {
    it('should decrypt back to the original plaintext', () => {
      const plaintext = 'my-secret-api-key-12345';
      const ciphertext = encrypt(plaintext, key);
      const decrypted = decrypt(ciphertext, key);
      expect(decrypted).toBe(plaintext);
    });

    it('should handle empty string', () => {
      const plaintext = '';
      const ciphertext = encrypt(plaintext, key);
      const decrypted = decrypt(ciphertext, key);
      expect(decrypted).toBe(plaintext);
    });

    it('should handle unicode characters', () => {
      const plaintext = '密钥测试🔑こんにちは';
      const ciphertext = encrypt(plaintext, key);
      const decrypted = decrypt(ciphertext, key);
      expect(decrypted).toBe(plaintext);
    });

    it('should handle long strings', () => {
      const plaintext = 'x'.repeat(10000);
      const ciphertext = encrypt(plaintext, key);
      const decrypted = decrypt(ciphertext, key);
      expect(decrypted).toBe(plaintext);
    });
  });

  describe('ciphertext does not contain plaintext', () => {
    it('should not contain the original plaintext in the ciphertext', () => {
      const plaintext = 'sk-abc123-very-secret-key';
      const ciphertext = encrypt(plaintext, key);

      // The base64 ciphertext should not contain the original plaintext
      expect(ciphertext).not.toContain(plaintext);

      // Also check the raw bytes
      const raw = Buffer.from(ciphertext, 'base64');
      expect(raw.toString('utf8')).not.toContain(plaintext);
    });
  });

  describe('produces unique ciphertexts', () => {
    it('should produce different ciphertexts for the same plaintext (random IV)', () => {
      const plaintext = 'same-key-different-output';
      const ct1 = encrypt(plaintext, key);
      const ct2 = encrypt(plaintext, key);
      expect(ct1).not.toBe(ct2);
    });
  });

  describe('key validation', () => {
    it('should reject keys shorter than 32 bytes', () => {
      const shortKey = Buffer.alloc(16);
      expect(() => encrypt('test', shortKey)).toThrow('Encryption key must be exactly 32 bytes');
    });

    it('should reject keys longer than 32 bytes', () => {
      const longKey = Buffer.alloc(64);
      expect(() => encrypt('test', longKey)).toThrow('Encryption key must be exactly 32 bytes');
    });
  });

  describe('tamper detection', () => {
    it('should fail to decrypt with a different key', () => {
      const plaintext = 'secret';
      const ciphertext = encrypt(plaintext, key);
      const wrongKey = generateEncryptionKey();
      expect(() => decrypt(ciphertext, wrongKey)).toThrow();
    });

    it('should fail to decrypt corrupted ciphertext', () => {
      const plaintext = 'secret';
      const ciphertext = encrypt(plaintext, key);
      const raw = Buffer.from(ciphertext, 'base64');
      // Flip a byte in the encrypted portion
      raw[raw.length - 1] ^= 0xff;
      const corrupted = raw.toString('base64');
      expect(() => decrypt(corrupted, key)).toThrow();
    });

    it('should reject ciphertext that is too short', () => {
      const tooShort = Buffer.alloc(10).toString('base64');
      expect(() => decrypt(tooShort, key)).toThrow('Invalid ciphertext: too short');
    });
  });

  describe('generateEncryptionKey', () => {
    it('should generate a 32-byte key', () => {
      const k = generateEncryptionKey();
      expect(k.length).toBe(32);
    });

    it('should generate unique keys', () => {
      const k1 = generateEncryptionKey();
      const k2 = generateEncryptionKey();
      expect(k1.equals(k2)).toBe(false);
    });
  });
});
