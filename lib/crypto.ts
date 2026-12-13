import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "crypto";

const PREFIX_V1 = "enc:v1:";
const PREFIX_V2 = "enc:v2:";
const keyCache = new Map<string, Buffer>();

type KeyRing = {
  activeId: string;
  keys: Map<string, Buffer>;
  orderedSecrets: Buffer[];
};

function parseKeyRing(): KeyRing {
  const activeId = (process.env.ENCRYPTION_KEY_ID || "k1").trim() || "k1";
  const primaryRaw =
    process.env.ENCRYPTION_MASTER_KEY ||
    process.env.SESSION_SECRET ||
    "orvexa-local-dev-encryption-key";
  const primaryBuf = Buffer.from(primaryRaw, "utf8");

  const keys = new Map<string, Buffer>();
  const orderedSecrets: Buffer[] = [primaryBuf];
  keys.set(activeId, primaryBuf);

  // Optional comma-separated legacy keys for zero-downtime secret rotation:
  // Format: "k0:old_secret_here,legacy:older_secret" or just "old_secret_here"
  const legacyRaw = process.env.ENCRYPTION_LEGACY_KEYS || "";
  if (legacyRaw.trim()) {
    for (const entry of legacyRaw.split(",")) {
      const trimmed = entry.trim();
      if (!trimmed) continue;
      const colonIdx = trimmed.indexOf(":");
      if (colonIdx > 0) {
        const id = trimmed.slice(0, colonIdx).trim();
        const secret = Buffer.from(trimmed.slice(colonIdx + 1).trim(), "utf8");
        if (id && secret.length > 0 && !keys.has(id)) {
          keys.set(id, secret);
          orderedSecrets.push(secret);
        }
      } else {
        orderedSecrets.push(Buffer.from(trimmed, "utf8"));
      }
    }
  }

  // Always allow fallback to SESSION_SECRET if ENCRYPTION_MASTER_KEY was newly introduced
  if (process.env.ENCRYPTION_MASTER_KEY && process.env.SESSION_SECRET) {
    const sessionBuf = Buffer.from(process.env.SESSION_SECRET, "utf8");
    if (!orderedSecrets.some((b) => b.equals(sessionBuf))) {
      orderedSecrets.push(sessionBuf);
    }
  }

  return { activeId, keys, orderedSecrets };
}

function deriveKey(masterSecret: Buffer, scopeId: string, cacheTag: string): Buffer {
  const cacheKey = `${cacheTag}:${scopeId}:${masterSecret.subarray(0, 8).toString("hex")}`;
  const cached = keyCache.get(cacheKey);
  if (cached) return cached;
  const derived = Buffer.from(
    hkdfSync("sha256", masterSecret, Buffer.from("dovrixa-at-rest-v1", "utf8"), Buffer.from(scopeId, "utf8"), 32),
  );
  if (keyCache.size > 500) keyCache.clear();
  keyCache.set(cacheKey, derived);
  return derived;
}

export function isEncryptedValue(value: string | null | undefined): boolean {
  return typeof value === "string" && (value.startsWith(PREFIX_V1) || value.startsWith(PREFIX_V2));
}

/**
 * Encrypts a string using AES-256-GCM with a key-versioned per-organization HKDF-derived key and AAD binding.
 */
export function encryptText(plaintext: string, scopeId: string, aad: string): string {
  if (!plaintext) return plaintext;
  if (isEncryptedValue(plaintext)) return plaintext;

  const { activeId, keys } = parseKeyRing();
  const masterSecret = keys.get(activeId)!;
  const key = deriveKey(masterSecret, scopeId, activeId);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX_V2}${activeId}:${iv.toString("base64url")}:${tag.toString("base64url")}:${encrypted.toString("base64url")}`;
}

function tryDecryptWithSecret(
  ivB64: string,
  tagB64: string,
  dataB64: string,
  masterSecret: Buffer,
  scopeId: string,
  aad: string,
  cacheTag: string,
): string | null {
  try {
    const iv = Buffer.from(ivB64, "base64url");
    const tag = Buffer.from(tagB64, "base64url");
    const data = Buffer.from(dataB64, "base64url");
    if (iv.length !== 12 || tag.length !== 16) return null;
    const key = deriveKey(masterSecret, scopeId, cacheTag);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(aad, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

/**
 * Decrypts AES-256-GCM ciphertext (supports v1 & key-versioned v2 rotation).
 * Legacy plaintext values are returned as-is.
 */
export function decryptText(value: string, scopeId: string, aad: string): string {
  if (!value) return value;

  if (value.startsWith(PREFIX_V2)) {
    const parts = value.slice(PREFIX_V2.length).split(":");
    if (parts.length !== 4) return "[Encrypted message unavailable]";
    const [keyId, ivB64, tagB64, dataB64] = parts;
    const { keys, orderedSecrets } = parseKeyRing();
    const matched = keys.get(keyId);
    if (matched) {
      const out = tryDecryptWithSecret(ivB64, tagB64, dataB64, matched, scopeId, aad, keyId);
      if (out !== null) return out;
    }
    for (let i = 0; i < orderedSecrets.length; i += 1) {
      const out = tryDecryptWithSecret(ivB64, tagB64, dataB64, orderedSecrets[i], scopeId, aad, `fallback-${i}`);
      if (out !== null) return out;
    }
    return "[Encrypted message unavailable]";
  }

  if (value.startsWith(PREFIX_V1)) {
    const parts = value.slice(PREFIX_V1.length).split(":");
    if (parts.length !== 3) return "[Encrypted message unavailable]";
    const [ivB64, tagB64, dataB64] = parts;
    const { orderedSecrets } = parseKeyRing();
    for (let i = 0; i < orderedSecrets.length; i += 1) {
      const out = tryDecryptWithSecret(ivB64, tagB64, dataB64, orderedSecrets[i], scopeId, aad, `v1-${i}`);
      if (out !== null) return out;
    }
    return "[Encrypted message unavailable]";
  }

  return value;
}

export function clearCryptoKeyCache() {
  keyCache.clear();
}
