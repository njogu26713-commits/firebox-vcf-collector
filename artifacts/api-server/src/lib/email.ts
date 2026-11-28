import nodemailer from "nodemailer";

export interface CampaignCompletionEmail {
  to: string;
  campaignTitle: string;
  targetContacts: number;
}

export function isCampaignEmailConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

export async function sendCampaignCompletionEmail({
  to,
  campaignTitle,
  targetContacts,
}: CampaignCompletionEmail): Promise<void> {
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASS;
  if (!user || !password) {
    throw new Error("Email delivery is not configured");
  }

  const port = Number(process.env.SMTP_PORT || 465);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_PORT must be a valid port number");
  }

  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === "true" : port === 465,
    auth: {
      user,
      // Gmail displays App Passwords grouped with spaces; SMTP expects the raw value.
      pass: password.replace(/\s/g, ""),
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const safeTitle = campaignTitle.replace(/[\r\n]/g, " ");
  const fromAddress = process.env.SMTP_FROM || user;
  const fromName = process.env.SMTP_FROM_NAME || "Firebox VCF Collector";
  await transporter.sendMail({
    from: { name: fromName, address: fromAddress },
    to,
    subject: `Your VCF campaign is complete: ${safeTitle}`,
    text: `Your campaign “${safeTitle}” has reached its target of ${targetContacts} contacts. You can now download the VCF file from your Firebox dashboard.`,
    html: `<p>Your campaign <strong>${escapeHtml(safeTitle)}</strong> has reached its target of <strong>${targetContacts} contacts</strong>.</p><p>You can now download the VCF file from your Firebox dashboard.</p>`,
  });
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
