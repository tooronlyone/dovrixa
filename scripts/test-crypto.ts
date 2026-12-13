import assert from "node:assert/strict";
import { clearCryptoKeyCache, decryptText, encryptText, isEncryptedValue } from "../lib/crypto";

function run() {
  process.env.SESSION_SECRET = "test-session-secret-only";
  process.env.ENCRYPTION_MASTER_KEY = "master-secret-v1-super-strong-key";
  process.env.ENCRYPTION_KEY_ID = "k1";
  delete process.env.ENCRYPTION_LEGACY_KEYS;
  clearCryptoKeyCache();

  const orgA = "org:11111111-1111-1111-1111-111111111111";
  const orgB = "org:22222222-2222-2222-2222-222222222222";
  const sample = "Confidential board decision: launch Q3 budget 🚀 اردو ٹیسٹ";

  // 1. Round-trip encryption & decryption
  const cipherA = encryptText(sample, orgA, "board");
  assert.equal(isEncryptedValue(cipherA), true, "Ciphertext should have enc:v2 prefix");
  assert.notEqual(cipherA, sample, "Ciphertext must not equal plaintext");
  assert.equal(decryptText(cipherA, orgA, "board"), sample, "Valid org & AAD must decrypt");
  console.log("PASS 1: Round-trip AES-256-GCM encryption & decryption");

  // 2. Tampered ciphertext (flip character in ciphertext / tag)
  const parts = cipherA.split(":");
  const lastIdx = parts.length - 1;
  const origCipherPart = parts[lastIdx];
  const flipped = (origCipherPart[0] === "A" ? "B" : "A") + origCipherPart.slice(1);
  parts[lastIdx] = flipped;
  const tampered = parts.join(":");
  assert.equal(
    decryptText(tampered, orgA, "board"),
    "[Encrypted message unavailable]",
    "Tampered ciphertext must fail authentication",
  );
  console.log("PASS 2: Tampered ciphertext rejected");

  // 3. Wrong AAD (cross-channel swap: board -> dm)
  assert.equal(
    decryptText(cipherA, orgA, "dm"),
    "[Encrypted message unavailable]",
    "Wrong AAD must fail authentication",
  );
  console.log("PASS 3: Wrong AAD rejected");

  // 4. Unauthorized / Cross-organization access (orgA -> orgB)
  assert.equal(
    decryptText(cipherA, orgB, "board"),
    "[Encrypted message unavailable]",
    "Different organization key must not decrypt ciphertext",
  );
  console.log("PASS 4: Cross-organization / unauthorized org access blocked");

  // 5. Key management isolation (changing SESSION_SECRET does not break ENCRYPTION_MASTER_KEY)
  process.env.SESSION_SECRET = "compromised-and-rotated-session-secret";
  clearCryptoKeyCache();
  assert.equal(
    decryptText(cipherA, orgA, "board"),
    sample,
    "SESSION_SECRET change must not affect org encryption when ENCRYPTION_MASTER_KEY is separate",
  );
  console.log("PASS 5: SESSION_SECRET isolation verified");

  // 6. Master secret rotation (k1 -> k2, keeping k1 in ENCRYPTION_LEGACY_KEYS)
  process.env.ENCRYPTION_KEY_ID = "k2";
  process.env.ENCRYPTION_MASTER_KEY = "master-secret-v2-brand-new-key";
  process.env.ENCRYPTION_LEGACY_KEYS = "k1:master-secret-v1-super-strong-key";
  clearCryptoKeyCache();

  const cipherV2 = encryptText("Post-rotation message", orgA, "board");
  assert.equal(cipherV2.startsWith("enc:v2:k2:"), true, "New messages must use k2");
  assert.equal(decryptText(cipherA, orgA, "board"), sample, "Old k1 message must still decrypt after rotation");
  assert.equal(decryptText(cipherV2, orgA, "board"), "Post-rotation message", "New k2 message must decrypt");
  console.log("PASS 6: Zero-downtime master secret rotation verified");

  // 7. Legacy plaintext backward-compatibility
  assert.equal(decryptText("Legacy plain message", orgA, "board"), "Legacy plain message");
  console.log("PASS 7: Legacy plaintext backward-compatibility verified");
}

run();
