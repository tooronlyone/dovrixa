import { timingSafeEqual } from "crypto";

/**
 * Constant-time string comparison to prevent timing side-channel attacks.
 */
export function safeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    // Compare against self to keep constant-time execution profile
    timingSafeEqual(bufA, bufA);
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

/**
 * Verifies base64 data URLs for profile avatars (strictly PNG, JPEG, or WebP; NO SVG/scripts/external URLs).
 */
export function verifyAvatarDataUrl(dataUrl: string): { valid: boolean; error?: string } {
  const trimmed = dataUrl.trim();
  const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) {
    return { valid: false, error: "Profile photo must be a valid PNG, JPEG, or WebP image." };
  }

  if (trimmed.length > 4_000_000) {
    return { valid: false, error: "Profile photo is too large (max 4 MB)." };
  }

  const mime = match[1].toLowerCase();
  const b64 = match[2];
  let head: Buffer;
  try {
    head = Buffer.from(b64.slice(0, 32), "base64");
  } catch {
    return { valid: false, error: "Corrupted image encoding." };
  }

  if (!matchesMagicBytes(mime, head)) {
    return { valid: false, error: "Image file signature does not match its declared format." };
  }

  return { valid: true };
}

/**
 * Verifies base64 data URLs for payment slips (strictly PNG, JPEG, WebP, or PDF; blocks SVG, HTML, XSS vectors).
 */
export function verifyPaymentSlipDataUrl(dataUrl: string): { valid: boolean; error?: string } {
  const trimmed = dataUrl.trim();
  const match = /^data:(image\/(?:png|jpeg|webp)|application\/pdf);base64,([A-Za-z0-9+/=]+)$/i.exec(trimmed);
  if (!match) {
    return { valid: false, error: "Payment slip must be a valid PNG, JPG, WebP image, or PDF receipt." };
  }

  if (trimmed.length > 11_500_000) {
    return { valid: false, error: "Payment slip exceeds maximum size limit (8MB)." };
  }

  const mime = match[1].toLowerCase();
  const b64 = match[2];
  let head: Buffer;
  try {
    head = Buffer.from(b64.slice(0, 32), "base64");
  } catch {
    return { valid: false, error: "Corrupted payment slip file." };
  }

  if (!matchesMagicBytes(mime, head)) {
    return { valid: false, error: "File header does not match PNG, JPEG, WebP, or PDF format." };
  }

  return { valid: true };
}

function matchesMagicBytes(mime: string, buf: Buffer): boolean {
  if (buf.length < 4) return false;
  if (mime === "image/png") {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === "image/jpeg") {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === "image/webp") {
    return (
      buf.length >= 12 &&
      buf.subarray(0, 4).toString("ascii") === "RIFF" &&
      buf.subarray(8, 12).toString("ascii") === "WEBP"
    );
  }
  if (mime === "application/pdf") {
    return buf.subarray(0, 5).toString("ascii") === "%PDF-";
  }
  return false;
}
