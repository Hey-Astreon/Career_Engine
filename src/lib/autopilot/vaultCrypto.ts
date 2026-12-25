import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12; // Standard 96-bit IV for GCM
const AUTH_TAG_LENGTH = 16;

const TEST_ONLY_VAULT_SEED = "vitest-local-credential-vault-key";

/**
 * Derives a consistent 32-byte (256-bit) encryption key using SHA-256.
 * Fails fast outside test environments when neither CREDENTIAL_VAULT_KEY
 * nor NEXTAUTH_SECRET is configured.
 */
function getVaultKey(): Buffer {
  const customKey = process.env.CREDENTIAL_VAULT_KEY?.trim();
  const authSecret = process.env.NEXTAUTH_SECRET?.trim();
  const source = customKey || authSecret;

  if (!source) {
    if (process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
      return crypto.createHash("sha256").update(TEST_ONLY_VAULT_SEED).digest();
    }
    throw new Error(
      "[vaultCrypto] CREDENTIAL_VAULT_KEY or NEXTAUTH_SECRET is required outside test environments."
    );
  }

  return crypto.createHash("sha256").update(source).digest();
}

/**
 * Backwards-compatible legacy key derivation (raw 32-byte UTF-8 slice).
 * Used ONLY during decryptPassword when primary SHA-256 key verification fails.
 */
function getLegacySlicedVaultKey(): Buffer | null {
  const customKey = process.env.CREDENTIAL_VAULT_KEY?.trim();
  if (customKey && customKey.length >= 32) {
    return Buffer.from(customKey.slice(0, 32), "utf8");
  }
  return null;
}

function tryDecryptWithKey(
  iv: Buffer,
  authTag: Buffer,
  encryptedHex: string,
  key: Buffer
): string {
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  let decrypted = decipher.update(encryptedHex, "hex", "utf8");
  decrypted += decipher.final("utf8");
  return decrypted;
}

/**
 * Encrypts a plaintext password using AES-256-GCM.
 * Output format: "hex(iv):hex(authTag):hex(ciphertext)"
 */
export function encryptPassword(plainText: string): string {
  if (!plainText) return "";
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = getVaultKey();
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, { authTagLength: AUTH_TAG_LENGTH });

  let encrypted = cipher.update(plainText, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag();

  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted}`;
}

/**
 * Decrypts an AES-256-GCM ciphertext payload back into plaintext.
 * Falls back once to the legacy 32-byte UTF-8 slice key for older rows.
 */
export function decryptPassword(cipherPayload: string): string {
  if (!cipherPayload) return "";
  const parts = cipherPayload.split(":");
  if (parts.length !== 3) {
    // In case legacy unencrypted or mismatched string was stored
    return cipherPayload;
  }

  const primaryKey = getVaultKey();
  const [ivHex, authTagHex, encryptedHex] = parts;
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");

  try {
    return tryDecryptWithKey(iv, authTag, encryptedHex, primaryKey);
  } catch (primaryErr) {
    const legacyKey = getLegacySlicedVaultKey();
    if (legacyKey && !legacyKey.equals(primaryKey)) {
      try {
        return tryDecryptWithKey(iv, authTag, encryptedHex, legacyKey);
      } catch {
        // Fall through to unified log below
      }
    }
    console.error("[vaultCrypto] Decryption failed:", primaryErr);
    return "";
  }
}

/**
 * Generates an ATS-compliant, high-entropy password (16 characters)
 * Guaranteed to contain: Upper, Lower, Digits, and Special symbols.
 */
export function generateCompliantPassword(length = 16): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%^&*_-+=";
  const all = upper + lower + digits + symbols;

  // Guarantee at least one of each class
  const passwordChars = [
    upper[crypto.randomInt(0, upper.length)],
    lower[crypto.randomInt(0, lower.length)],
    digits[crypto.randomInt(0, digits.length)],
    symbols[crypto.randomInt(0, symbols.length)],
  ];

  for (let i = passwordChars.length; i < length; i++) {
    passwordChars.push(all[crypto.randomInt(0, all.length)]);
  }

  // Cryptographically shuffle array using Fisher-Yates
  for (let i = passwordChars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const temp = passwordChars[i];
    passwordChars[i] = passwordChars[j];
    passwordChars[j] = temp;
  }

  return passwordChars.join("");
}
