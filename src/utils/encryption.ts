/**
 * Encryption - AES-256-GCM 加密/解密工具
 *
 * 用于 API 密钥等敏感信息的加密存储。
 * 加密输出格式: base64(IV + authTag + ciphertext)
 * - IV: 12 bytes
 * - Auth Tag: 16 bytes
 * - Ciphertext: variable length
 */

import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const KEY_LENGTH = 32; // 256 bits

/**
 * 使用 AES-256-GCM 加密明文字符串。
 *
 * @param plaintext - 待加密的明文
 * @param key - 32 字节的加密密钥
 * @returns base64 编码的密文（包含 IV + authTag + ciphertext）
 */
export function encrypt(plaintext: string, key: Buffer): string {
  if (key.length !== KEY_LENGTH) {
    throw new Error(`Encryption key must be exactly ${KEY_LENGTH} bytes, got ${key.length}`);
  }

  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);

  const authTag = cipher.getAuthTag();

  // Pack: IV (12) + authTag (16) + ciphertext
  const packed = Buffer.concat([iv, authTag, encrypted]);
  return packed.toString('base64');
}

/**
 * 使用 AES-256-GCM 解密密文字符串。
 *
 * @param ciphertext - base64 编码的密文（由 encrypt 生成）
 * @param key - 32 字节的加密密钥（必须与加密时相同）
 * @returns 解密后的明文
 */
export function decrypt(ciphertext: string, key: Buffer): string {
  if (key.length !== KEY_LENGTH) {
    throw new Error(`Encryption key must be exactly ${KEY_LENGTH} bytes, got ${key.length}`);
  }

  const packed = Buffer.from(ciphertext, 'base64');

  if (packed.length < IV_LENGTH + AUTH_TAG_LENGTH) {
    throw new Error('Invalid ciphertext: too short');
  }

  const iv = packed.subarray(0, IV_LENGTH);
  const authTag = packed.subarray(IV_LENGTH, IV_LENGTH + AUTH_TAG_LENGTH);
  const encrypted = packed.subarray(IV_LENGTH + AUTH_TAG_LENGTH);

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);

  return decrypted.toString('utf8');
}

/**
 * 生成一个随机的 256 位加密密钥。
 */
export function generateEncryptionKey(): Buffer {
  return randomBytes(KEY_LENGTH);
}
