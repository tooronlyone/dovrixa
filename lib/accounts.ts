import { randomBytes } from "crypto";

export function normalizeEmail(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function normalizePhone(value: unknown) {
  if (typeof value !== "string") return "";
  const raw = value.trim();
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15) return "";
  return `+${digits}`;
}

export function validEmail(email: string) {
  return email.length <= 180 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export function validPassword(password: string) {
  return password.length >= 8 && password.length <= 72 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

export function organizationSlug(name: string) {
  const base = name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 120) || "workspace";
  return `${base}-${randomBytes(4).toString("hex")}`;
}

export function generateRandomDvaId(): string {
  const num = Math.floor(100 + Math.random() * 9900);
  return `DVA_${num}`;
}
