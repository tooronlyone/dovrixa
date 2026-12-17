import nodemailer from "nodemailer";

export type OtpPurpose = "register" | "reset_password";

interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

interface CfSocket {
  readable: ReadableStream<Uint8Array>;
  writable: WritableStream<Uint8Array>;
  close(): Promise<void>;
  startTls?(): CfSocket;
}

function isPlaceholder(value: string | undefined): boolean {
  if (!value) return true;
  const trimmed = value.trim().toLowerCase();
  return (
    !trimmed ||
    trimmed.includes("enter your gmail") ||
    trimmed.includes("enter generated password")
  );
}

function getSmtpConfig(): SmtpConfig {
  const host = (process.env.SMTP_HOST || "smtp.gmail.com").trim();
  const port = Number(process.env.SMTP_PORT || "587");
  const secure = (process.env.SMTP_SECURE || "false").trim().toLowerCase() === "true";
  const user = process.env.SMTP_USER?.trim() || "";
  const pass = (process.env.SMTP_PASS?.trim() || "").replace(/\s+/g, "");
  const rawFrom = process.env.SMTP_FROM?.trim() || "";

  if (isPlaceholder(user) || isPlaceholder(pass)) {
    throw new Error(
      "SMTP is not configured. Please enter your Gmail address and generated App Password in .env.local (SMTP_USER & SMTP_PASS)."
    );
  }

  const from = isPlaceholder(rawFrom) ? `Dovrixa <${user}>` : rawFrom;
  return { host, port: Number.isFinite(port) ? port : 587, secure, user, pass, from };
}

function extractAddress(raw: string): string {
  const match = raw.match(/<([^>]+)>/);
  return (match ? match[1] : raw).trim();
}

function isCloudflareWorker(): boolean {
  return typeof (globalThis as { WebSocketPair?: unknown }).WebSocketPair !== "undefined";
}

function dotStuff(body: string): string {
  return body.replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
}

async function sendViaCloudflareSocket(
  cfg: SmtpConfig,
  mail: { from: string; to: string; subject: string; text: string; html: string }
) {
  // @ts-expect-error cloudflare:sockets is provided at runtime by Cloudflare Workers
  const { connect } = (await import("cloudflare:sockets")) as {
    connect: (
      address: { hostname: string; port: number },
      options?: { secureTransport?: "on" | "off" | "starttls"; allowHalfOpen?: boolean }
    ) => CfSocket;
  };

  let socket: CfSocket = connect(
    { hostname: cfg.host, port: cfg.port },
    { secureTransport: cfg.secure ? "on" : "starttls", allowHalfOpen: false }
  );

  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  let reader = socket.readable.getReader();
  let writer = socket.writable.getWriter();
  let buffer = "";

  async function readResponse(): Promise<{ code: number; text: string }> {
    while (true) {
      const lines = buffer.split("\r\n");
      // Keep incomplete trailing fragment in buffer
      buffer = lines.pop() ?? "";

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        // Final SMTP response line has a space after the 3-digit code (e.g. "250 OK")
        if (/^\d{3} /.test(line)) {
          const code = Number(line.slice(0, 3));
          const full = lines.slice(0, i + 1).join("\n");
          return { code, text: full };
        }
      }

      const { value, done } = await reader.read();
      if (done) {
        throw new Error(`SMTP connection closed unexpectedly (${buffer || "EOF"})`);
      }
      buffer += decoder.decode(value, { stream: true });
    }
  }

  async function sendLine(line: string) {
    await writer.write(encoder.encode(`${line}\r\n`));
  }

  async function command(line: string, expectedCodes: number[]): Promise<{ code: number; text: string }> {
    await sendLine(line);
    const res = await readResponse();
    if (!expectedCodes.includes(res.code)) {
      throw new Error(`SMTP error ${res.code}: ${res.text}`);
    }
    return res;
  }

  try {
    const greeting = await readResponse();
    if (greeting.code !== 220) {
      throw new Error(`SMTP greeting failed (${greeting.code}): ${greeting.text}`);
    }

    const ehloHost = extractAddress(cfg.from).split("@")[1] || "dovrixa.d-hag.com";
    await command(`EHLO ${ehloHost}`, [250]);

    if (!cfg.secure && typeof socket.startTls === "function") {
      await command("STARTTLS", [220]);
      reader.releaseLock();
      writer.releaseLock();
      socket = socket.startTls();
      reader = socket.readable.getReader();
      writer = socket.writable.getWriter();
      buffer = "";
      await command(`EHLO ${ehloHost}`, [250]);
    }

    await command("AUTH LOGIN", [334]);
    await command(Buffer.from(cfg.user, "utf8").toString("base64"), [334]);
    await command(Buffer.from(cfg.pass, "utf8").toString("base64"), [235]);

    const envelopeFrom = extractAddress(cfg.from);
    const envelopeTo = extractAddress(mail.to);
    await command(`MAIL FROM:<${envelopeFrom}>`, [250]);
    await command(`RCPT TO:<${envelopeTo}>`, [250, 251]);
    await command("DATA", [354]);

    const boundary = `----=_Dovrixa_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    const mime = [
      `From: ${mail.from}`,
      `To: ${mail.to}`,
      `Subject: ${mail.subject}`,
      `Date: ${new Date().toUTCString()}`,
      `MIME-Version: 1.0`,
      `Content-Type: multipart/alternative; boundary="${boundary}"`,
      ``,
      `--${boundary}`,
      `Content-Type: text/plain; charset="utf-8"`,
      `Content-Transfer-Encoding: 8bit`,
      ``,
      dotStuff(mail.text),
      ``,
      `--${boundary}`,
      `Content-Type: text/html; charset="utf-8"`,
      `Content-Transfer-Encoding: 8bit`,
      ``,
      dotStuff(mail.html),
      ``,
      `--${boundary}--`,
      `.`,
    ].join("\r\n");

    await writer.write(encoder.encode(`${mime}\r\n`));
    const dataRes = await readResponse();
    if (dataRes.code !== 250) {
      throw new Error(`SMTP DATA rejected (${dataRes.code}): ${dataRes.text}`);
    }

    try {
      await sendLine("QUIT");
    } catch {
      // Ignore QUIT errors after successful delivery
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
    try {
      writer.releaseLock();
    } catch {
      // ignore
    }
    try {
      await socket.close();
    } catch {
      // ignore
    }
  }
}

export async function sendOtpEmail(params: {
  to: string;
  code: string;
  purpose: OtpPurpose;
  expiresMinutes?: number;
}) {
  const { to, code, purpose, expiresMinutes = 10 } = params;
  const cfg = getSmtpConfig();

  const isReset = purpose === "reset_password";
  const subject = isReset
    ? `Dovrixa Password Reset Code: ${code}`
    : `Dovrixa Verification Code: ${code}`;
  const title = isReset ? "Reset your Dovrixa password" : "Verify your email address";
  const subtitle = isReset
    ? "Use the one-time verification code below to reset your Dovrixa account password."
    : "Enter the one-time verification code below to complete your Dovrixa account registration.";

  const text = [
    title,
    "",
    subtitle,
    "",
    `Your OTP Code: ${code}`,
    "",
    `This code expires in ${expiresMinutes} minutes. If you did not request this, you can safely ignore this email.`,
  ].join("\n");

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#0b1120; color:#f8fafc; padding:32px 16px;">
      <div style="max-width:460px; margin:0 auto; background:#111827; border:1px solid rgba(255,255,255,0.1); border-radius:14px; padding:28px;">
        <div style="font-size:18px; font-weight:700; color:#f8fafc; margin-bottom:14px;"><img src="https://dovrixa.d-hag.com/brand/app-icon-192.png" width="32" height="32" alt="" style="vertical-align:middle; margin-right:10px; border-radius:8px;">Dovrixa</div>
        <h2 style="margin:0 0 8px; font-size:20px; color:#f8fafc;">${title}</h2>
        <p style="margin:0 0 22px; font-size:14px; line-height:1.5; color:#94a3b8;">${subtitle}</p>
        <div style="background:#0f172a; border:1px dashed rgba(96,165,250,0.5); border-radius:10px; padding:16px; text-align:center; margin-bottom:20px;">
          <div style="font-size:11px; text-transform:uppercase; letter-spacing:0.12em; color:#94a3b8; margin-bottom:6px;">One-Time Passcode</div>
          <div style="font-size:32px; font-weight:800; letter-spacing:0.25em; color:#ffffff; font-family:monospace;">${code}</div>
        </div>
        <p style="margin:0; font-size:12px; line-height:1.5; color:#64748b;">
          This code expires in <strong style="color:#cbd5e1;">${expiresMinutes} minutes</strong>. Never share this code with anyone.
        </p>
      </div>
    </div>
  `;

  await deliver(cfg, { to, subject, text, html });
}

async function deliver(cfg: SmtpConfig, mail: { to: string; subject: string; text: string; html: string }) {
  if (isCloudflareWorker()) {
    await sendViaCloudflareSocket(cfg, { from: cfg.from, ...mail });
    return;
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
  });

  await transporter.sendMail({ from: cfg.from, ...mail });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);
}

/** Home page "Setup help" form: sends the request to the Dovrixa team inbox. */
export async function sendContactRequestEmail(params: { name: string; phone: string; email: string; message: string; ip: string }) {
  const cfg = getSmtpConfig();
  const to =
    process.env.CONTACT_EMAIL?.trim() ||
    (process.env.PLATFORM_OWNER_EMAILS || process.env.MASTER_ADMIN_EMAIL || "").split(",").map((e) => e.trim()).find((e) => e.includes("@")) ||
    cfg.user;
  // Strip line breaks so the visitor's name cannot add mail headers.
  const subjectName = params.name.replace(/[\r\n]+/g, " ").slice(0, 80);
  const subject = `Dovrixa setup help request from ${subjectName}`;
  const phone = params.phone || "—";
  const email = params.email || "—";
  const text = [`Name: ${params.name}`, `WhatsApp / phone: ${phone}`, `Email: ${email}`, `IP: ${params.ip}`, "", params.message].join("\n");
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size:14px; line-height:1.5; color:#0f172a;">
      <h2 style="margin:0 0 12px; font-size:18px;">New setup help request</h2>
      <p style="margin:0 0 4px;"><strong>Name:</strong> ${escapeHtml(params.name)}</p>
      <p style="margin:0 0 4px;"><strong>WhatsApp / phone:</strong> ${escapeHtml(phone)}</p>
      <p style="margin:0 0 4px;"><strong>Email:</strong> ${escapeHtml(email)}</p>
      <p style="margin:0 0 12px; color:#64748b;"><strong>IP:</strong> ${escapeHtml(params.ip)}</p>
      <div style="white-space:pre-wrap; padding:12px; background:#f1f5f9; border-radius:8px;">${escapeHtml(params.message)}</div>
    </div>
  `;
  await deliver(cfg, { to, subject, text, html });
}
