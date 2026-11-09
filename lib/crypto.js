'use strict';
/* 加密原语：scrypt 派生 KEK + AES-256-GCM 信封加密 */

const crypto = require('crypto');

const KDF = { n: 32768, r: 8, p: 1, maxmem: 128 * 1024 * 1024, keyLen: 32 };

function randomBytesB64(size) {
  return crypto.randomBytes(size).toString('base64');
}

function deriveKek(password, saltB64, params = KDF) {
  const salt = Buffer.from(saltB64, 'base64');
  return crypto.scryptSync(String(password), salt, params.keyLen, {
    N: params.n,
    r: params.r,
    p: params.p,
    maxmem: params.maxmem,
  });
}

/** 返回可直接 JSON 序列化的信封 { v, iv, tag, data } */
function seal(plain, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(Buffer.from(plain)), cipher.final()]);
  return {
    v: 1,
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
    data: data.toString('base64'),
  };
}

/** 密钥不对或内容被篡改都会抛错 */
function open(envelope, key) {
  const iv = Buffer.from(envelope.iv, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(envelope.data, 'base64')), decipher.final()]);
}

function newMasterKey() {
  return crypto.randomBytes(32);
}

/** 二进制大块（图片之类）：头部 12 字节 IV + 16 字节 tag + 密文，避免 base64 膨胀一倍 */
function sealBuffer(plainBuf, key) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const data = Buffer.concat([cipher.update(Buffer.from(plainBuf)), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]);
}

function openBuffer(sealed, key) {
  const iv = sealed.subarray(0, 12);
  const tag = sealed.subarray(12, 28);
  const data = sealed.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

function hashPasswordForLog(password) {
  // 仅用于给错误日志一个不可逆的短标识，避免把密码写进日志
  return crypto.createHash('sha256').update(String(password)).digest('hex').slice(0, 8);
}

module.exports = { KDF, randomBytesB64, deriveKek, seal, open, sealBuffer, openBuffer, newMasterKey, hashPasswordForLog };
