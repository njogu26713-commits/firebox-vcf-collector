import nodemailer from "nodemailer";
import { makeVcfFilename } from "./vcf";

export interface CampaignCompletionEmail {
  to: string;
  campaignTitle: string;
  targetContacts: number;
}

export function isCampaignEmailConfigured(): boolean {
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

export async function sendCampaignCompletionEmail({
  to,
  campaignTitle,
  targetContacts,
}: CampaignCompletionEmail): Promise<void> {
  const safeTitle = campaignTitle.replace(/[\r\n]/g, " ");
  await createTransporter().sendMail({
    from: sender(),
    to,
    subject: `Your VCF campaign is complete: ${safeTitle}`,
    text: `Your campaign “${safeTitle}” has reached its target of ${targetContacts} contacts. The completed VCF is being emailed to the participants who provided an email address.`,
    html: `<p>Your campaign <strong>${escapeHtml(safeTitle)}</strong> has reached its target of <strong>${targetContacts} contacts</strong>.</p><p>The completed VCF is being emailed to the participants who provided an email address.</p>`,
  });
}

export async function sendCampaignVcfEmails({
  recipients,
  campaignTitle,
  vcfContent,
}: {
  recipients: string[];
  campaignTitle: string;
  vcfContent: string;
}): Promise<void> {
  if (!recipients.length) return;
  const title = campaignTitle.replace(/[\r\n]/g, " ");
  const transporter = createTransporter();
  const batchSize = 50;
  for (let index = 0; index < recipients.length; index += batchSize) {
    const batch = recipients.slice(index, index + batchSize);
    await transporter.sendMail({
      from: sender(),
      bcc: batch,
      subject: `Your completed VCF: ${title}`,
      text: `The campaign “${title}” is full. The completed VCF contact file is attached. This file contains the contacts collected for the campaign.`,
      html: `<p>The campaign <strong>${escapeHtml(title)}</strong> is full.</p><p>The completed VCF contact file is attached. It contains the contacts collected for the campaign.</p>`,
      attachments: [{
        filename: makeVcfFilename(title),
        content: vcfContent,
        contentType: "text/vcard; charset=utf-8",
      }],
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
