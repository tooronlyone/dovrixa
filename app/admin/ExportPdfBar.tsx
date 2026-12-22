"use client";

import { useState } from "react";
import { FileDown } from "lucide-react";

export type ExportRecordType = "visitors" | "requests" | "activity" | "plans";

export type ExportOption = {
  type: ExportRecordType;
  label: string;
};

function escHtml(value: unknown): string {
  return String(value ?? "—").replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      case "'":
        return "&#39;";
      default:
        return ch;
    }
  });
}

function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString();
}

function buildColumnsAndRows(
  type: ExportRecordType,
  rows: Record<string, unknown>[],
): { title: string; headers: string[]; cells: string[][] } {
  if (type === "visitors") {
    return {
      title: "Visitor IP Address Records",
      headers: ["IP Address", "Visits", "Account", "Last Page / Query", "Source / UTM", "First Seen", "Last Seen", "User Agent"],
      cells: rows.map((r) => {
        const utm = [
          r.lastUtmSource ? `src=${r.lastUtmSource}` : null,
          r.lastUtmMedium ? `med=${r.lastUtmMedium}` : null,
          r.lastUtmCampaign ? `cmp=${r.lastUtmCampaign}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        const ref = r.lastReferrer ? String(r.lastReferrer) : "Direct";
        const source = utm ? `${ref} (${utm})` : ref;
        const page = r.lastQueryString ? `${r.lastPath || "/"}${r.lastQueryString}` : String(r.lastPath || "/");
        const acct = r.userName ? `${r.userName} (${r.userEmail || ""})` : "Guest";
        return [
          String(r.ipAddress || "—"),
          String(r.visitCount ?? 0),
          acct,
          page,
          source,
          fmtDateTime(r.firstSeenAt as string | null),
          fmtDateTime(r.lastSeenAt as string | null),
          String(r.userAgent || "—").slice(0, 120),
        ];
      }),
    };
  }

  if (type === "requests") {
    return {
      title: "Visitor Request History Records",
      headers: ["Time", "IP Address", "Method", "Path / Query", "Referrer / UTM", "User"],
      cells: rows.map((r) => {
        const utm = [
          r.utmSource ? `src=${r.utmSource}` : null,
          r.utmMedium ? `med=${r.utmMedium}` : null,
          r.utmCampaign ? `cmp=${r.utmCampaign}` : null,
        ]
          .filter(Boolean)
          .join(" · ");
        const ref = r.referrer ? String(r.referrer) : "Direct";
        const source = utm ? `${ref} (${utm})` : ref;
        const path = r.queryString ? `${r.path || "/"}${r.queryString}` : String(r.path || "/");
        return [
          fmtDateTime(r.createdAt as string | null),
          String(r.ipAddress || "—"),
          String(r.method || "GET"),
          path,
          source,
          r.userName ? `${r.userName} (${r.userEmail || ""})` : "Guest",
        ];
      }),
    };
  }

  if (type === "activity") {
    return {
      title: "Admin & Security Activity Records",
      headers: ["Time", "Event", "Done By", "Account", "IP Address", "Details"],
      cells: rows.map((r) => [
        fmtDateTime(r.createdAt as string | null),
        String(r.event || "").replace(/_/g, " "),
        String(r.actor || "—"),
        String(r.email || "—"),
        String(r.ipAddress || "—"),
        String(r.detail || "—"),
      ]),
    };
  }

  return {
    title: "Plan & Subscription History Records",
    headers: ["Time", "Workspace", "Event", "Plan Change", "Period", "Note"],
    cells: rows.map((r) => [
      fmtDateTime(r.createdAt as string | null),
      String(r.organizationName || "—"),
      String(r.eventType || "").replace(/_/g, " "),
      `${String(r.fromPlanId || "free").toUpperCase()} -> ${String(r.toPlanId || "").toUpperCase()}`,
      r.startsAt
        ? `${new Date(String(r.startsAt)).toLocaleDateString()} -> ${r.endsAt ? new Date(String(r.endsAt)).toLocaleDateString() : "—"}`
        : "—",
      String(r.note || "—"),
    ]),
  };
}

function openPrintablePdfWindow(
  type: ExportRecordType,
  rows: Record<string, unknown>[],
  rangeLabel: string,
) {
  const { title, headers, cells } = buildColumnsAndRows(type, rows);
  const win = window.open("", "_blank", "width=1120,height=780");
  if (!win) {
    throw new Error("Pop-up blocked. Please allow pop-ups for dovrixa.d-hag.com to export PDF.");
  }

  const headHtml = headers.map((h) => `<th>${escHtml(h)}</th>`).join("");
  const bodyHtml =
    cells.length === 0
      ? `<tr><td colspan="${headers.length}" style="text-align:center;padding:24px;color:#64748b;">No records found in this range.</td></tr>`
      : cells
          .map((row) => `<tr>${row.map((cell) => `<td>${escHtml(cell)}</td>`).join("")}</tr>`)
          .join("");

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>${escHtml(title)} — Dovrixa</title>
  <style>
    @page { size: A4 landscape; margin: 12mm; }
    * { box-sizing: border-box; }
    body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; color: #0f172a; margin: 0; padding: 20px; background: #fff; }
    .top { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; border-bottom: 2px solid #e2e8f0; padding-bottom: 12px; margin-bottom: 16px; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    .meta { font-size: 12px; color: #475569; line-height: 1.5; }
    .print-btn { padding: 8px 14px; background: #4f46e5; color: #fff; border: 0; border-radius: 8px; font-weight: 600; font-size: 12px; cursor: pointer; }
    table { width: 100%; border-collapse: collapse; font-size: 11px; }
    thead { display: table-header-group; }
    th { background: #f1f5f9; color: #334155; text-align: left; padding: 7px 8px; border: 1px solid #cbd5e1; font-weight: 700; }
    td { padding: 6px 8px; border: 1px solid #e2e8f0; vertical-align: top; word-break: break-word; }
    tr:nth-child(even) td { background: #f8fafc; }
    @media print {
      body { padding: 0; }
      .print-btn { display: none; }
    }
  </style>
</head>
<body>
  <div class="top">
    <div>
      <h1>Dovrixa — ${escHtml(title)}</h1>
      <div class="meta">
        <strong>Range:</strong> ${escHtml(rangeLabel)}<br />
        <strong>Total Records:</strong> ${cells.length} &nbsp;|&nbsp; <strong>Generated:</strong> ${escHtml(new Date().toLocaleString())}
      </div>
    </div>
    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </div>
  <table>
    <thead><tr>${headHtml}</tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
  setTimeout(() => {
    win.print();
  }, 250);
}

export default function ExportPdfBar({ options }: { options: ExportOption[] }) {
  const [mode, setMode] = useState<"complete" | "range">("complete");
  const [fromLocal, setFromLocal] = useState("");
  const [toLocal, setToLocal] = useState("");
  const [busyType, setBusyType] = useState<ExportRecordType | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleExport(opt: ExportOption) {
    setError(null);
    if (mode === "range") {
      if (!fromLocal && !toLocal) {
        setError("Select a 'From' or 'To' date & time, or switch to Complete.");
        return;
      }
      if (fromLocal && toLocal && new Date(fromLocal).getTime() > new Date(toLocal).getTime()) {
        setError("'From' date & time must be earlier than 'To' date & time.");
        return;
      }
    }

    setBusyType(opt.type);
    try {
      const qs = new URLSearchParams({ type: opt.type });
      if (mode === "range") {
        if (fromLocal) qs.set("from", new Date(fromLocal).toISOString());
        if (toLocal) qs.set("to", new Date(toLocal).toISOString());
      }
      const res = await fetch(`/api/admin/export?${qs.toString()}`);
      const payload = (await res.json()) as {
        rows?: Record<string, unknown>[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(payload.error || "Export failed.");
      }

      const rangeLabel =
        mode === "complete"
          ? "Complete (All Records)"
          : `${fromLocal ? new Date(fromLocal).toLocaleString() : "Start"} -> ${toLocal ? new Date(toLocal).toLocaleString() : "Now"}`;

      openPrintablePdfWindow(opt.type, payload.rows || [], rangeLabel);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to export PDF.");
    } finally {
      setBusyType(null);
    }
  }

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "12px",
        padding: "12px 14px",
        marginBottom: "18px",
        borderRadius: "12px",
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
        <span style={{ fontSize: "12px", fontWeight: 700, color: "#334155" }}>PDF Export Range:</span>
        <button
          type="button"
          onClick={() => {
            setMode("complete");
            setError(null);
          }}
          style={{
            padding: "5px 11px",
            borderRadius: "999px",
            fontSize: "12px",
            fontWeight: 600,
            border: mode === "complete" ? "1px solid #4f46e5" : "1px solid #cbd5e1",
            background: mode === "complete" ? "#4f46e5" : "#ffffff",
            color: mode === "complete" ? "#ffffff" : "#334155",
            cursor: "pointer",
          }}
        >
          Complete (All)
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("range");
            setError(null);
          }}
          style={{
            padding: "5px 11px",
            borderRadius: "999px",
            fontSize: "12px",
            fontWeight: 600,
            border: mode === "range" ? "1px solid #4f46e5" : "1px solid #cbd5e1",
            background: mode === "range" ? "#4f46e5" : "#ffffff",
            color: mode === "range" ? "#ffffff" : "#334155",
            cursor: "pointer",
          }}
        >
          Manual Date &amp; Time
        </button>

        {mode === "range" && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
            <label style={{ fontSize: "12px", color: "#475569", display: "flex", alignItems: "center", gap: "4px" }}>
              From:
              <input
                type="datetime-local"
                value={fromLocal}
                onChange={(e) => setFromLocal(e.target.value)}
                style={{
                  padding: "4px 8px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "12px",
                  background: "#fff",
                }}
              />
            </label>
            <label style={{ fontSize: "12px", color: "#475569", display: "flex", alignItems: "center", gap: "4px" }}>
              To:
              <input
                type="datetime-local"
                value={toLocal}
                onChange={(e) => setToLocal(e.target.value)}
                style={{
                  padding: "4px 8px",
                  borderRadius: "8px",
                  border: "1px solid #cbd5e1",
                  fontSize: "12px",
                  background: "#fff",
                }}
              />
            </label>
          </div>
        )}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
        {options.map((opt) => (
          <button
            key={opt.type}
            type="button"
            disabled={busyType !== null}
            onClick={() => void handleExport(opt)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "7px 12px",
              borderRadius: "8px",
              border: "1px solid #4f46e5",
              background: "#eef2ff",
              color: "#3730a3",
              fontSize: "12px",
              fontWeight: 700,
              cursor: busyType ? "wait" : "pointer",
              opacity: busyType && busyType !== opt.type ? 0.6 : 1,
            }}
          >
            <FileDown size={14} />
            {busyType === opt.type ? "Preparing PDF..." : opt.label}
          </button>
        ))}
      </div>

      {error && (
        <div style={{ width: "100%", fontSize: "12px", color: "#b91c1c", fontWeight: 600 }}>
          {error}
        </div>
      )}
    </div>
  );
}
