import { createHash } from "node:crypto";
import nodemailer from "nodemailer";
import { makeVcfFilename } from "./vcf";

export interface CampaignCompletionEmail {
  to: string;
  campaignTitle: string;
  targetContacts: number;
}

function usesResend(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

function hasResendConfig(): boolean {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM);
}

export function isCampaignEmailConfigured(): boolean {
  if (usesResend()) return hasResendConfig();
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function createTransporter() {
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASS;
  if (!user || !password) {
    throw new Error("Email delivery is not configured");
  }

  const port = Number(process.env.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid port number");
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    auth: { user, pass: password.replace(/\s/g, "") },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });
}

function sender() {
  return {
    name: process.env.SMTP_FROM_NAME || "Firebox VCF Collector",
    address: process.env.SMTP_FROM || process.env.SMTP_USER!,
  };
}

async function sendWithResend(payload: Record<string, unknown>, idempotencyKey?: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  if (!apiKey || !from) {
    throw new Error("Set both RESEND_API_KEY and RESEND_FROM to use Resend");
  }

  const headers: Record<string, string> = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers,
    body: JSON.stringify({ ...payload, from }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) {
    // Keep provider response bodies and credentials out of app logs.
    throw new Error(`Resend API returned HTTP ${response.status}`);
  }
}

export async function sendCampaignCompletionEmail({
  to,
  campaignTitle,
  targetContacts,
}: CampaignCompletionEmail): Promise<void> {
  const safeTitle = campaignTitle.replace(/[\r\n]/g, " ");
  const text = `Your campaign “${safeTitle}” has reached its target of ${targetContacts} contacts. The owner can now email the completed VCF to participants from the Firebox dashboard.`;
  const html = `<p>Your campaign <strong>${escapeHtml(safeTitle)}</strong> has reached its target of <strong>${targetContacts} contacts</strong>.</p><p>You can now email the completed VCF to participants from the Firebox dashboard.</p>`;

  if (usesResend()) {
    await sendWithResend({ to: [to], subject: `Your VCF campaign is complete: ${safeTitle}`, text, html });
    return;
  }

  await createTransporter().sendMail({
    from: sender(),
    to,
    subject: `Your VCF campaign is complete: ${safeTitle}`,
    text,
    html,
  });
}

export async function sendCampaignVcfEmails({
  recipients,
  campaignTitle,
  vcfContent,
  campaignId,
  sendId,
}: {
  recipients: string[];
  campaignTitle: string;
  vcfContent: string;
  campaignId: string;
  sendId: string;
}): Promise<void> {
  if (!recipients.length) return;
  const title = campaignTitle.replace(/[\r\n]/g, " ");
  const filename = makeVcfFilename(title);
  const text = `The campaign “${title}” is full. The completed VCF contact file is attached. This file contains the contacts collected for the campaign.\n\nWant to build a contact list for your own group, event, business, or community? Create a Firebox VCF campaign, share its page with people, and collect their contact details in one place. When you are ready, download the contacts as a VCF file and import them into your phone.\n\nStart your own VCF campaign: https://vcf2.firebox.live`;
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;color:#172033;line-height:1.6;max-width:600px;margin:0 auto;padding:24px"><p style="margin:0 0 8px;color:#b45309;font-size:12px;font-weight:bold;letter-spacing:1px;text-transform:uppercase">Your contact file is ready</p><h2 style="margin:0 0 16px;font-size:22px">${escapeHtml(title)}</h2><p>The campaign is full. The completed VCF contact file is attached to this email.</p><div style="margin:24px 0;padding:16px 18px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px"><p style="margin:0 0 8px;font-weight:bold">Build a contact list for your own group, event, business, or community.</p><p style="margin:0">Create a Firebox VCF campaign, share its page, and collect people’s contact details in one place. When you are ready, download the contacts as a VCF file and import them into your phone.</p><p style="margin:18px 0 4px"><a href="https://vcf2.firebox.live" style="display:inline-block;background:#ea580c;color:#ffffff;text-decoration:none;font-weight:bold;padding:12px 20px;border-radius:7px">Start your own VCF campaign</a></p><p style="margin:10px 0 0;font-size:13px;color:#475569">Or visit <a href="https://vcf2.firebox.live" style="color:#c2410c">vcf2.firebox.live</a>.</p></div><p style="margin:24px 0 0;font-size:12px;color:#64748b">Firebox VCF Collector</p></div>`;

  if (usesResend()) {
    const content = Buffer.from(vcfContent, "utf8").toString("base64");
    for (const recipient of recipients) {
      const idempotencyKey = `vcf-${createHash("sha256").update(`${campaignId}:${sendId}:${recipient}`).digest("hex")}`;
      await sendWithResend({
        to: [recipient],
        subject: `Your completed VCF: ${title}`,
        text,
        html,
        attachments: [{ filename, content }],
      }, idempotencyKey);
    }
    return;
  }

  const transporter = createTransporter();
  const batchSize = 50;
  for (let index = 0; index < recipients.length; index += batchSize) {
    const batch = recipients.slice(index, index + batchSize);
    await transporter.sendMail({
      from: sender(),
      bcc: batch,
      subject: `Your completed VCF: ${title}`,
      text,
      html,
      attachments: [{ filename, content: vcfContent, contentType: "text/vcard; charset=utf-8" }],
    });
  }
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  })[char]!);
}
