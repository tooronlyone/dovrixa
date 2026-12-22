"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Check,
  Clock,
  Copy,
  FileText,
  Lock,
  QrCode,
  ShieldAlert,
  Upload,
  X,
} from "lucide-react";
import {
  CUSTOM_AGENCY_BASE_AI_LIMIT,
  CUSTOM_AGENCY_BASE_PEOPLE_LIMIT,
  CUSTOM_AGENCY_BASE_PRICE_PKR,
  CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR,
  CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR,
  CUSTOM_AGENCY_MIN_AI_LIMIT,
  CUSTOM_AGENCY_MIN_PEOPLE_LIMIT,
  EXTRA_TOKENS_ID,
  EXTRA_TOKENS_PRICE_PER_M_PKR,
  calculateCustomAgencyPrice,
  type PlanDefinition,
} from "@/lib/plans";

const PINNED_QR_SHA256 = "1ba943095fd707749205b1cca072836f4fb4a0c390d8e90f0799e3b5b8c8306f";
const OFFICIAL_BANK_NAME = "Meezan Bank Limited";
const OFFICIAL_ACCOUNT_TITLE = "MUHAMMAD JAVEED";
const OFFICIAL_RAAST_ID = "MUHAMMAD JAVEED-2084";

export type PaymentRequestRecord = {
  id: string;
  planId: string;
  extraTokens?: number | null;
  amountPkr: number;
  transactionId: string;
  slipUrl: string;
  status: string;
  adminNote?: string | null;
  createdAt?: string;
};

type PaymentModalProps = {
  plan: PlanDefinition;
  /** Set when extra tokens (in millions) are bought for the current plan instead of a plan. */
  extraTokensM?: number | null;
  /** Extra tokens that would be lost by switching plans. */
  extraTokensLeft?: number;
  currentSubscription?: {
    planId: string;
    status: string;
    endsAt?: string | null;
  } | null;
  onClose: () => void;
  onSuccess: (payment: PaymentRequestRecord) => void;
};

async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export default function PaymentModal({ plan, extraTokensM = null, extraTokensLeft = 0, currentSubscription, onClose, onSuccess }: PaymentModalProps) {
  const isCustomAgency = !extraTokensM && plan.id === "custom_agency";
  const [customAiLimit, setCustomAiLimit] = useState<number>(
    Math.max(CUSTOM_AGENCY_MIN_AI_LIMIT, plan.aiLimit ?? CUSTOM_AGENCY_MIN_AI_LIMIT)
  );
  const [customPeopleLimit, setCustomPeopleLimit] = useState<number>(
    Math.max(CUSTOM_AGENCY_MIN_PEOPLE_LIMIT, plan.peopleLimit ?? CUSTOM_AGENCY_MIN_PEOPLE_LIMIT)
  );
  const effectivePricePkr = extraTokensM
    ? extraTokensM * EXTRA_TOKENS_PRICE_PER_M_PKR
    : isCustomAgency
    ? calculateCustomAgencyPrice(customAiLimit, customPeopleLimit)
    : plan.pricePkr;

  const isPlanSwitchWithActiveSub =
    !extraTokensM &&
    currentSubscription?.status === "active" &&
    currentSubscription.planId !== "free" &&
    currentSubscription.planId !== plan.id;
  const isSamePlanRenewal =
    !extraTokensM &&
    currentSubscription?.status === "active" &&
    currentSubscription.planId === plan.id;
  const [switchConfirmed, setSwitchConfirmed] = useState(!isPlanSwitchWithActiveSub);

  // Bank transfer states
  const [transactionId, setTransactionId] = useState("");
  const [notes, setNotes] = useState("");
  const [slipData, setSlipData] = useState<string | null>(null);
  const [slipName, setSlipName] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);

  const [qrVerified, setQrVerified] = useState(false);
  const [tamperAlert, setTamperAlert] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const qrGuardContainerRef = useRef<HTMLDivElement | null>(null);

  // Load QR via verified backend endpoint, check cryptographic SHA-256 on client, and draw onto locked canvas.
  // Runs once the bank section is visible (after a plan switch is confirmed), so the canvas exists.
  useEffect(() => {
    if (!switchConfirmed) return;
    let active = true;

    async function loadAndVerifyQr() {
      try {
        const res = await fetch("/api/billing/payment-qr", { cache: "no-store" });
        if (!res.ok) throw new Error("Failed to load verified QR code.");
        const buffer = await res.arrayBuffer();
        const digest = await sha256Hex(buffer);

        if (digest !== PINNED_QR_SHA256) {
          if (active) setTamperAlert(true);
          return;
        }

        const blob = new Blob([buffer], { type: "image/png" });
        const objectUrl = URL.createObjectURL(blob);
        const img = new window.Image();
        img.onload = () => {
          if (active && canvasRef.current) {
            const ctx = canvasRef.current.getContext("2d");
            if (ctx) {
              ctx.clearRect(0, 0, 200, 200);
              ctx.drawImage(img, 0, 0, 200, 200);
              setQrVerified(true);
            }
          }
          URL.revokeObjectURL(objectUrl);
        };
        img.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          if (active) setTamperAlert(true);
        };
        img.src = objectUrl;
      } catch {
        if (active) setTamperAlert(true);
      }
    }

    void loadAndVerifyQr();
    return () => {
      active = false;
    };
  }, [switchConfirmed]);

  // MutationObserver DOM Tampering Shield: detects if DevTools / extensions try to swap QR or bank text
  useEffect(() => {
    if (!switchConfirmed) return;
    const node = qrGuardContainerRef.current;
    if (!node) return;

    const observer = new MutationObserver(() => {
      const raastEl = node.querySelector("[data-qr-lock='raast']");
      const titleEl = node.querySelector("[data-qr-lock='title']");
      const canvasEl = node.querySelector("canvas[data-qr-lock='canvas']");
      const foreignImg = node.querySelector("img");

      if (
        foreignImg ||
        !canvasEl ||
        raastEl?.textContent?.trim() !== OFFICIAL_RAAST_ID ||
        titleEl?.textContent?.trim() !== OFFICIAL_ACCOUNT_TITLE
      ) {
        setTamperAlert(true);
      }
    });

    observer.observe(node, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
    });

    return () => observer.disconnect();
  }, [switchConfirmed]);

  function copyDetails() {
    if (tamperAlert) return;
    navigator.clipboard.writeText(`${OFFICIAL_ACCOUNT_TITLE} - 2084 (Meezan Bank)`);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;

    const allowed = ["image/png", "image/jpeg", "image/webp", "application/pdf"];
    if (!allowed.includes(file.type)) {
      setError("Only PNG, JPG, WebP, or PDF payment slips are permitted.");
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      setError("File size exceeds 8MB. Please upload a smaller image.");
      return;
    }

    setError("");
    setSlipName(file.name);

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setSlipData(result);
    };
    reader.onerror = () => {
      setError("Failed to read file.");
    };
    reader.readAsDataURL(file);
  }

  // Handle Manual Bank Slip Submission
  async function handleBankSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");

    if (tamperAlert || !qrVerified) {
      setError("Security Lock: Payment QR integrity verification failed. Close and reopen the modal.");
      return;
    }

    if (!transactionId.trim() || transactionId.trim().length < 4) {
      setError("Please enter a valid Transaction ID (at least 4 characters).");
      return;
    }

    if (!slipData) {
      setError("Please attach your payment receipt or slip screenshot.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/billing/payment-request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: extraTokensM ? EXTRA_TOKENS_ID : plan.id,
          amountPkr: effectivePricePkr,
          ...(extraTokensM ? { extraTokensM } : {}),
          ...(isCustomAgency ? { customAiLimit, customPeopleLimit } : {}),
          transactionId: transactionId.trim(),
          slipData,
          notes: notes.trim(),
          qrDigest: PINNED_QR_SHA256,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to submit payment request.");
      }

      onSuccess(data.request);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "An unexpected error occurred.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="payment-modal-backdrop" onClick={onClose}>
      <div className="payment-modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="payment-modal-header">
          <div className="payment-modal-title">
            <span className="badge-pill">{extraTokensM ? "EXTRA TOKENS" : "UPGRADE PLAN"}</span>
            <h2>{extraTokensM ? `Buy ${extraTokensM.toLocaleString()}M extra tokens` : `Upgrade to ${plan.name}`}</h2>
            {extraTokensM ? (
              <p>
                Pay <strong>PKR {effectivePricePkr.toLocaleString()}</strong> once. The tokens last until your {plan.name} plan ends
                {currentSubscription?.endsAt ? ` (${new Date(currentSubscription.endsAt).toLocaleDateString()})` : ""} or you switch plans.
              </p>
            ) : (
              <p>
                Pay <strong>PKR {effectivePricePkr.toLocaleString()}</strong> / month to activate {plan.name} features.
              </p>
            )}
          </div>
          <button type="button" className="payment-modal-close" onClick={onClose} aria-label="Close">
            <X size={20} />
          </button>
        </div>

        {/* Payment Method Header (Meezan Bank Manual Payment Only) */}
        <div style={{ padding: "10px 14px", borderRadius: "12px", background: "#eef2ff", border: "1px solid #c7d2fe", display: "flex", alignItems: "center", gap: "10px", marginBottom: "14px", fontSize: "13px", color: "#312e81" }}>
          <QrCode size={18} />
          <div>
            <strong>Meezan Bank / Raast Manual Transfer</strong>
            <span style={{ display: "block", fontSize: "12px", color: "#4338ca" }}>{extraTokensM ? "One-time payment" : "30-day subscription"} · Verified by Dovrixa Admin</span>
          </div>
        </div>

        {isCustomAgency && (
          <div style={{ padding: "14px", borderRadius: "12px", background: "#f8fafc", border: "1px solid #e2e8f0", marginBottom: "14px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "10px" }}>
              <strong style={{ fontSize: "13px", color: "#0f172a" }}>Configure Custom Team Capacity</strong>
              <span style={{ fontSize: "12px", fontWeight: 700, color: "#4338ca" }}>
                Total: PKR {effectivePricePkr.toLocaleString()}/mo
              </span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px", marginBottom: "10px" }}>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px", color: "#334155", fontWeight: 600 }}>
                <span>Humans (min {CUSTOM_AGENCY_MIN_PEOPLE_LIMIT})</span>
                <input
                  type="number"
                  min={CUSTOM_AGENCY_MIN_PEOPLE_LIMIT}
                  step={1}
                  value={customPeopleLimit}
                  onChange={(e) => {
                    const v = Math.floor(Number(e.target.value) || CUSTOM_AGENCY_MIN_PEOPLE_LIMIT);
                    setCustomPeopleLimit(Math.max(CUSTOM_AGENCY_MIN_PEOPLE_LIMIT, v));
                  }}
                  style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "14px", fontWeight: 700 }}
                />
                <small style={{ color: "#64748b", fontWeight: 400 }}>
                  PKR {CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR} / extra human above {CUSTOM_AGENCY_BASE_PEOPLE_LIMIT}
                </small>
              </label>
              <label style={{ display: "grid", gap: "4px", fontSize: "12px", color: "#334155", fontWeight: 600 }}>
                <span>AI Members (min {CUSTOM_AGENCY_MIN_AI_LIMIT})</span>
                <input
                  type="number"
                  min={CUSTOM_AGENCY_MIN_AI_LIMIT}
                  step={1}
                  value={customAiLimit}
                  onChange={(e) => {
                    const v = Math.floor(Number(e.target.value) || CUSTOM_AGENCY_MIN_AI_LIMIT);
                    setCustomAiLimit(Math.max(CUSTOM_AGENCY_MIN_AI_LIMIT, v));
                  }}
                  style={{ padding: "8px 10px", borderRadius: "8px", border: "1px solid #cbd5e1", fontSize: "14px", fontWeight: 700 }}
                />
                <small style={{ color: "#64748b", fontWeight: 400 }}>
                  PKR {CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR} / extra AI above {CUSTOM_AGENCY_BASE_AI_LIMIT}
                </small>
              </label>
            </div>
            <div style={{ fontSize: "12px", color: "#475569", borderTop: "1px solid #e2e8f0", paddingTop: "8px", display: "flex", flexWrap: "wrap", gap: "10px" }}>
              <span>Base ({CUSTOM_AGENCY_BASE_AI_LIMIT} AIs + {CUSTOM_AGENCY_BASE_PEOPLE_LIMIT} Humans): <strong>PKR {CUSTOM_AGENCY_BASE_PRICE_PKR.toLocaleString()}</strong></span>
              <span>+ {customPeopleLimit - CUSTOM_AGENCY_BASE_PEOPLE_LIMIT} Humans: <strong>PKR {((customPeopleLimit - CUSTOM_AGENCY_BASE_PEOPLE_LIMIT) * CUSTOM_AGENCY_EXTRA_PEOPLE_PRICE_PKR).toLocaleString()}</strong></span>
              <span>+ {customAiLimit - CUSTOM_AGENCY_BASE_AI_LIMIT} AIs: <strong>PKR {((customAiLimit - CUSTOM_AGENCY_BASE_AI_LIMIT) * CUSTOM_AGENCY_EXTRA_AI_PRICE_PKR).toLocaleString()}</strong></span>
            </div>
          </div>
        )}

        {isSamePlanRenewal && (
          <div style={{ padding: "10px 14px", borderRadius: "10px", background: "#ecfdf5", border: "1px solid #a7f3d0", color: "#065f46", fontSize: "13px", marginBottom: "14px" }}>
            <strong>Early Renewal:</strong> 30 days will be added on top of your current expiry date ({currentSubscription?.endsAt ? new Date(currentSubscription.endsAt).toLocaleDateString() : "current period"}). Remaining days are preserved.
          </div>
        )}

        {isPlanSwitchWithActiveSub && !switchConfirmed && (
          <div style={{ padding: "16px", borderRadius: "12px", background: "#fffbeb", border: "1px solid #fde68a", color: "#92400e", marginBottom: "16px" }}>
            <strong style={{ display: "block", fontSize: "14px", marginBottom: "6px" }}>
              Your current {currentSubscription?.planId.replace("_", " ").toUpperCase()} subscription will be cancelled
            </strong>
            <p style={{ fontSize: "13px", margin: "0 0 12px 0", lineHeight: 1.5 }}>
              Switching to <strong>{plan.name}</strong> while your current plan is active will immediately cancel your previous subscription when this payment is approved, and start a fresh 30-day {plan.name} cycle.
              {extraTokensLeft > 0 && <> Your <strong>{extraTokensLeft.toLocaleString()} unused extra tokens</strong> will also end.</>}
            </p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => setSwitchConfirmed(true)}
              style={{ padding: "8px 16px", borderRadius: "8px", fontWeight: 700, cursor: "pointer" }}
            >
              Continue to Payment
            </button>
          </div>
        )}

        {/* METHOD 2: MANUAL BANK TRANSFER */}
        {switchConfirmed && (
          <form onSubmit={handleBankSubmit} className="payment-modal-body">
            {tamperAlert ? (
              <div className="qr-tamper-alert" role="alert">
                <ShieldAlert size={22} />
                <div>
                  <strong>Security Integrity Alert — QR Tampering Detected</strong>
                  <p>
                    The official Meezan Bank QR code or receiver details appear modified or failed cryptographic verification.
                    Submissions are locked to protect your funds. Please refresh the page cleanly without browser extensions.
                  </p>
                </div>
              </div>
            ) : (
              <div className="payment-qr-section" ref={qrGuardContainerRef}>
                <div className="qr-container" onContextMenu={(e) => e.preventDefault()}>
                  <div className="qr-lock-pill">
                    <Lock size={11} /> SHA-256 Locked
                  </div>
                  <canvas
                    ref={canvasRef}
                    data-qr-lock="canvas"
                    width={200}
                    height={200}
                    className="qr-canvas-locked"
                    aria-label="Official Meezan Bank Payment QR Code"
                  />
                  <span className="qr-caption">
                    {qrVerified ? "Verified Official Meezan QR" : "Verifying QR integrity…"}
                  </span>
                </div>

                <div className="bank-details-box">
                  <div className="bank-detail-item">
                    <span className="label">Bank Name</span>
                    <strong className="value">{OFFICIAL_BANK_NAME}</strong>
                  </div>
                  <div className="bank-detail-item">
                    <span className="label">Account Title</span>
                    <strong className="value" data-qr-lock="title">
                      {OFFICIAL_ACCOUNT_TITLE}
                    </strong>
                  </div>
                  <div className="bank-detail-item">
                    <span className="label">QR Reference / Raast ID</span>
                    <strong className="value font-mono" data-qr-lock="raast">
                      {OFFICIAL_RAAST_ID}
                    </strong>
                  </div>
                  <div className="bank-detail-item">
                    <span className="label">Payable Amount</span>
                    <strong className="value amount-highlight">
                      PKR {effectivePricePkr.toLocaleString()}
                    </strong>
                  </div>

                  <button type="button" className="copy-details-btn" onClick={copyDetails}>
                    {copied ? (
                      <>
                        <Check size={14} /> Copied to clipboard
                      </>
                    ) : (
                      <>
                        <Copy size={14} /> Copy Account Details
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            <div className="payment-instructions-alert">
              <Clock size={18} />
              <span>
                After sending payment, enter the <strong>Transaction ID</strong> and upload your <strong>Receipt / Slip</strong> below.
                Manual verification typically takes <strong>2 to 3 business days</strong>.{" "}
                <Link
                  href="/terms"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: "underline", fontWeight: 700 }}
                >
                  Read Terms &amp; Conditions
                </Link>
              </span>
            </div>

            <div className="payment-form-fields">
              <label className="field-block">
                <span className="field-label">Transaction ID / Reference Number *</span>
                <input
                  type="text"
                  required
                  disabled={tamperAlert}
                  placeholder="e.g. 034918239401 or TRX-8921"
                  value={transactionId}
                  onChange={(e) => setTransactionId(e.target.value)}
                  className="field-input"
                />
              </label>

              <div className="field-block">
                <span className="field-label">Payment Slip / Screenshot Attachment *</span>
                <div className="slip-upload-area">
                  <input
                    type="file"
                    id="slip-upload-input"
                    disabled={tamperAlert}
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onChange={handleFileChange}
                    style={{ display: "none" }}
                  />
                  {!slipData ? (
                    <label htmlFor="slip-upload-input" className="slip-dropzone">
                      <Upload size={24} />
                      <strong>Upload Payment Receipt / Screenshot</strong>
                      <span>PNG, JPG, WebP, or PDF up to 8MB</span>
                    </label>
                  ) : (
                    <div className="slip-preview-box">
                      {slipData.startsWith("data:image/") ? (
                        <div className="slip-preview-thumb">
                          <img src={slipData} alt="Slip Preview" />
                        </div>
                      ) : (
                        <div className="slip-preview-file">
                          <FileText size={32} />
                          <span>{slipName}</span>
                        </div>
                      )}
                      <div className="slip-preview-meta">
                        <span className="filename">{slipName}</span>
                        <label htmlFor="slip-upload-input" className="change-slip-btn">
                          Change File
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <label className="field-block">
                <span className="field-label">Additional Note (Optional)</span>
                <input
                  type="text"
                  disabled={tamperAlert}
                  placeholder="e.g. Sent from Meezan / Easypaisa account"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="field-input"
                />
              </label>
            </div>

            {error && <div className="payment-error-alert">{error}</div>}

            <div className="payment-modal-footer">
              <button type="button" className="btn-secondary" onClick={onClose} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                disabled={submitting || tamperAlert || !qrVerified}
              >
                {submitting ? "Submitting payment…" : "Submit Payment for Verification"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
