import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH_BYTES = 12;
const TAG_LENGTH_BYTES = 16;
const REQUIRED_KEY_BYTES = 32;

export const CURRENT_KEY_VERSION = 1;

/**
 * Validates and returns the 32-byte encryption key from APP_ENCRYPTION_KEY.
 * Throws a descriptive error if missing or invalid length.
 */
export function assertEncryptionKey(): Buffer {
  const raw = process.env.APP_ENCRYPTION_KEY;
  if (!raw || raw.trim().length === 0) {
    throw new Error(
      "APP_ENCRYPTION_KEY is missing. Generate one with `npm run gen:secrets` (must be 32 bytes, base64-encoded)."
    );
  }

  const key = Buffer.from(raw.trim(), "base64");
  if (key.length !== REQUIRED_KEY_BYTES) {
    throw new Error(
      `APP_ENCRYPTION_KEY must decode to exactly ${REQUIRED_KEY_BYTES} bytes (got ${key.length} bytes).`
    );
  }

  return key;
}

/**
 * Encrypts a plaintext secret using AES-256-GCM with a random 12-byte IV.
 * Returns `iv:tag:ciphertext` encoded as base64.
 */
export function encrypt(plaintext: string): string {
  const key = assertEncryptionKey();
  const iv = randomBytes(IV_LENGTH_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH_BYTES });

  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();

  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

/**
 * Decrypts an `iv:tag:ciphertext` base64 payload using AES-256-GCM.
 * Fails loudly if the key is wrong or the ciphertext has been tampered with.
 */
export function decrypt(payload: string, keyVersion: number = CURRENT_KEY_VERSION): string {
  if (keyVersion !== CURRENT_KEY_VERSION) {
    throw new Error(`Unsupported encryption key_version: ${keyVersion}`);
  }

  const key = assertEncryptionKey();
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Decryption failed: malformed encrypted payload.");
  }

  const [ivB64, tagB64, ciphertextB64] = parts;
  if (!ivB64 || !tagB64 || !ciphertextB64) {
    throw new Error("Decryption failed: incomplete encrypted payload.");
  }

  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(ciphertextB64, "base64");

  if (iv.length !== IV_LENGTH_BYTES || tag.length !== TAG_LENGTH_BYTES) {
    throw new Error("Decryption failed: invalid IV or authentication tag length.");
  }

  try {
    const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_LENGTH_BYTES });
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    throw new Error("Decryption failed: invalid APP_ENCRYPTION_KEY or corrupted ciphertext.");
  }
}

/**
 * Masks an API key so only the last 4 characters are visible.
 */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length <= 4) {
    return "••••";
  }
  return `••••${trimmed.slice(-4)}`;
}
