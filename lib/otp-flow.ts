export type PendingOtpFlow =
  | {
      purpose: "register";
      displayName: string;
      organizationName: string;
      email: string;
      phone: string;
      password: string;
      acceptedTerms: boolean;
      marketingOptIn?: boolean;
      sentAt: number;
    }
  | {
      purpose: "reset_password";
      email: string;
      sentAt: number;
    };

const STORAGE_KEY = "dovrixa_pending_otp_flow";

export function savePendingOtpFlow(flow: PendingOtpFlow): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(flow));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function readPendingOtpFlow(): PendingOtpFlow | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PendingOtpFlow>;
    if (!parsed || typeof parsed.email !== "string") return null;
    if (parsed.purpose === "register") {
      if (
        typeof parsed.displayName !== "string" ||
        typeof parsed.organizationName !== "string" ||
        typeof parsed.phone !== "string" ||
        typeof parsed.password !== "string" ||
        parsed.acceptedTerms !== true
      ) {
        return null;
      }
      return parsed as PendingOtpFlow;
    }
    if (parsed.purpose === "reset_password") {
      return parsed as PendingOtpFlow;
    }
    return null;
  } catch {
    return null;
  }
}

export function clearPendingOtpFlow(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export interface VerifiedResetState {
  email: string;
  verifiedAt: number;
}

const RESET_STATE_KEY = "dovrixa_verified_reset_state";

export function saveVerifiedResetState(state: VerifiedResetState): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(RESET_STATE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

export function readVerifiedResetState(): VerifiedResetState | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(RESET_STATE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<VerifiedResetState>;
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.verifiedAt !== "number") {
      return null;
    }
    if (Date.now() - parsed.verifiedAt > 10 * 60 * 1000) {
      return null;
    }
    return parsed as VerifiedResetState;
  } catch {
    return null;
  }
}

export function clearVerifiedResetState(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(RESET_STATE_KEY);
  } catch {
    // Ignore storage errors
  }
}
