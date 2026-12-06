import { sha256 } from 'js-sha256';

const HASH_LENGTH = 32;

/**
 * HKDF-SHA256 (RFC 5869) with no salt, one 32-byte block, as hex: a key for
 * one purpose drawn from a random master key, so no two ciphers share a key.
 * `info` is ASCII.
 */
export function hkdfSha256(ikm: string, info: string): string {
  const prk = sha256.hmac.arrayBuffer(new Uint8Array(HASH_LENGTH), ikm);
  const firstBlock = [...Array.from(info, char => char.charCodeAt(0)), 1];
  return sha256.hmac.hex(prk, firstBlock);
}
