import { createHash } from "crypto";
import { OFFICIAL_QR_BASE64, OFFICIAL_QR_BYTES, OFFICIAL_QR_SHA256 } from "./payment-qr-data";

/**
 * Cryptographically pinned Official Meezan Bank Payment QR metadata.
 * Cannot be altered via request payloads, admin API, client DOM, or runtime overrides.
 */
export const OFFICIAL_PAYMENT_QR = {
  bankName: "Meezan Bank Limited",
  accountTitle: "MUHAMMAD JAVEED",
  raastId: "MUHAMMAD JAVEED-2084",
  sha256: OFFICIAL_QR_SHA256,
  expectedBytes: OFFICIAL_QR_BYTES,
} as const;

export async function loadVerifiedQrPng(): Promise<Buffer> {
  const buffer = Buffer.from(OFFICIAL_QR_BASE64, "base64");
  const digest = createHash("sha256").update(buffer).digest("hex");

  if (buffer.length !== OFFICIAL_PAYMENT_QR.expectedBytes || digest !== OFFICIAL_PAYMENT_QR.sha256) {
    throw new Error("SECURITY_ALERT: Payment QR code integrity check failed.");
  }

  return buffer;
}
