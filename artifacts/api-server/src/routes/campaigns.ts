import { Router } from "express";
import { randomBytes } from "crypto";
import { parsePhoneNumberFromString } from "libphonenumber-js";
import { Campaign, Contact, EmailUsage, User } from "../lib/models";
import { isCampaignEmailConfigured, sendCampaignCompletionEmail, sendCampaignVcfEmails } from "../lib/email";
import { buildVcfContent, makeVcfFilename } from "../lib/vcf";
import { requireAuth } from "../middlewares/requireAuth";

const router = Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function reserveEmailUse(campaignId: unknown, email: string): Promise<boolean> {
  try {
    await EmailUsage.updateOne(
      { campaignId, email },
      { $setOnInsert: { uses: 0 } },
      { upsert: true },
    );
  } catch (error: any) {
    // A parallel first use can create the unique (campaign,email) row first.
    if (error?.code !== 11000) throw error;
  }
  const reservation = await EmailUsage.findOneAndUpdate(
    { campaignId, email, uses: { $lt: 3 } },
    { $inc: { uses: 1 } },
    { new: true },
  );
  return Boolean(reservation);
}

async function releaseEmailUse(campaignId: unknown, email: string): Promise<void> {
  await EmailUsage.updateOne(
    { campaignId, email, uses: { $gt: 0 } },
    { $inc: { uses: -1 } },
  );
}

function makeShareToken() {
  return randomBytes(8).toString("hex");
}

function formatCampaign(campaign: any, contactsCollected: number) {
  const remaining = Math.max(0, campaign.targetContacts - contactsCollected);
  const progress = campaign.targetContacts > 0
    ? Math.min(100, Math.round((contactsCollected / campaign.targetContacts) * 100))
    : 0;
  const host = process.env.REPLIT_DEV_DOMAIN
    ? `https://${process.env.REPLIT_DEV_DOMAIN}`
    : "http://localhost:80";
  return {
    id: campaign._id,
    title: campaign.title,
    description: campaign.description ?? null,
    status: campaign.status,
    targetContacts: campaign.targetContacts,
    shareToken: campaign.shareToken,
    vcfDownloaded: campaign.vcfDownloaded,
    vcfEmailSentAt: campaign.vcfEmailSentAt ?? null,
    allowedCountryCode: campaign.allowedCountryCode ?? null,
    requireWhatsapp: campaign.requireWhatsapp ?? false,
    groupLink: campaign.groupLink ?? null,
    nextVcfUrl: campaign.nextVcfUrl ?? null,
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    contactsCollected,
    remainingContacts: remaining,
    progressPercent: progress,
    shareLink: `${host}/submit/${campaign.shareToken}`,
  };
}

// GET /campaigns — only the signed-in user's campaigns
router.get("/campaigns", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const campaigns = await Campaign.find({ userId }).sort({ createdAt: 1 });
  const results = await Promise.all(
    campaigns.map(async (c) => {
      const count = await Contact.countDocuments({ campaignId: c._id });
      return formatCampaign(c, count);
    })
  );
  res.json(results);
});

// POST /campaigns — max 3 per user
router.post("/campaigns", requireAuth, async (req, res) => {
  const userId = (req as any).userId;

  const existing = await Campaign.countDocuments({ userId });
  if (existing >= 3) {
    res.status(403).json({ error: "Campaign limit reached. You can have a maximum of 3 VCF campaigns." });
    return;
  }

  const { title, description, targetContacts, status, allowedCountryCode, requireWhatsapp, groupLink } = req.body;
  if (!title || typeof title !== "string" || title.trim().length === 0) {
    res.status(400).json({ error: "title is required" });
    return;
  }
  const target = Number(targetContacts);
  if (!Number.isInteger(target) || target < 1) {
    res.status(400).json({ error: "targetContacts must be a positive integer" });
    return;
  }
  const validStatuses = ["draft", "active", "completed"];
  const resolvedStatus = status && validStatuses.includes(status) ? status : "draft";
  const resolvedCountryCode =
    allowedCountryCode && typeof allowedCountryCode === "string"
      ? allowedCountryCode.toUpperCase().trim()
      : null;
  const campaign = await Campaign.create({
    userId,
    title: title.trim(),
    description: description ? String(description).trim() : null,
    targetContacts: target,
    status: resolvedStatus,
    shareToken: makeShareToken(),
    allowedCountryCode: resolvedCountryCode,
    requireWhatsapp: requireWhatsapp === true,
    groupLink: typeof groupLink === "string" && groupLink.trim() ? groupLink.trim() : null,
  });
  res.status(201).json(formatCampaign(campaign, 0));
});

// GET /campaigns/by-token/:token (public — used by the submission page)
router.get("/campaigns/by-token/:token", async (req, res) => {
  let campaign;
  try {
    campaign = await Campaign.findOne({ shareToken: req.params.token });
  } catch {
    res.status(503).json({ error: "Service temporarily unavailable" });
    return;
  }
  if (!campaign) { res.status(404).json({ error: "Campaign not found" }); return; }
  const count = await Contact.countDocuments({ campaignId: campaign._id });
  res.json(formatCampaign(campaign, count));
});

// GET /campaigns/:id — only owner can access
router.get("/campaigns/:id", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const campaign = await Campaign.findOne({ _id: req.params.id, userId }).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Not found" }); return; }
  const count = await Contact.countDocuments({ campaignId: campaign._id });
  res.json(formatCampaign(campaign, count));
});

// PATCH /campaigns/:id — only owner can update
router.patch("/campaigns/:id", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const { title, description, targetContacts, status, allowedCountryCode, requireWhatsapp, groupLink, nextVcfUrl } = req.body;
  const updates: Record<string, any> = {};
  if (title !== undefined) {
    if (typeof title !== "string" || title.trim().length === 0) {
      res.status(400).json({ error: "title must be a non-empty string" }); return;
    }
    updates.title = title.trim();
  }
  if (description !== undefined) updates.description = description ? String(description).trim() : null;
  if (targetContacts !== undefined) {
    const t = Number(targetContacts);
    if (!Number.isInteger(t) || t < 1) { res.status(400).json({ error: "targetContacts must be a positive integer" }); return; }
    updates.targetContacts = t;
  }
  const validStatuses = ["draft", "active", "completed"];
  if (status !== undefined) {
    if (!validStatuses.includes(status)) { res.status(400).json({ error: "Invalid status" }); return; }
    updates.status = status;
  }
  if (allowedCountryCode !== undefined) {
    updates.allowedCountryCode =
      allowedCountryCode && typeof allowedCountryCode === "string"
        ? allowedCountryCode.toUpperCase().trim()
        : null;
  }
  if (requireWhatsapp !== undefined) {
    updates.requireWhatsapp = requireWhatsapp === true;
  }
  if (groupLink !== undefined) {
    updates.groupLink = typeof groupLink === "string" && groupLink.trim() ? groupLink.trim() : null;
  }
  if (nextVcfUrl !== undefined) {
    if (nextVcfUrl === null || (typeof nextVcfUrl === "string" && !nextVcfUrl.trim())) {
      updates.nextVcfUrl = null;
    } else {
      try {
        const parsed = new URL(nextVcfUrl);
        if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('Invalid protocol');
        updates.nextVcfUrl = parsed.toString();
      } catch {
        res.status(400).json({ error: "nextVcfUrl must be a valid http or https URL" }); return;
      }
    }
  }
  const campaign = await Campaign.findOneAndUpdate({ _id: req.params.id, userId }, updates, { new: true }).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Not found" }); return; }
  const count = await Contact.countDocuments({ campaignId: campaign._id });
  res.json(formatCampaign(campaign, count));
});

// DELETE /campaigns/:id — only owner can delete
router.delete("/campaigns/:id", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const campaign = await Campaign.findOneAndDelete({ _id: req.params.id, userId }).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Not found" }); return; }
  await Contact.deleteMany({ campaignId: campaign._id });
  await EmailUsage.deleteMany({ campaignId: campaign._id });
  res.status(204).end();
});

// GET /campaigns/:id/vcf — only owner
router.get("/campaigns/:id/vcf", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const campaign = await Campaign.findOne({ _id: req.params.id, userId }).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Not found" }); return; }
  const collected = await Contact.countDocuments({ campaignId: campaign._id });
  if (collected < campaign.targetContacts) {
    res.status(403).json({ error: "Target not yet reached" });
    return;
  }
  const contacts = await Contact.find({ campaignId: campaign._id });
  const escapeVCardText = (value: string) => value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
  const vcfContent = buildVcfContent(contacts);
  await Campaign.findByIdAndUpdate(campaign._id, { vcfDownloaded: true });
  const filename = makeVcfFilename(campaign.title);
  res.setHeader("Content-Type", "text/vcard; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`);
  res.send(vcfContent);
});

// GET /campaigns/:id/contacts — only owner
router.get("/campaigns/:id/contacts", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const campaign = await Campaign.findOne({ _id: req.params.id, userId }).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Not found" }); return; }
  const contacts = await Contact.find({ campaignId: campaign._id });
  res.json(contacts);
});

// POST /campaigns/:id/contacts (public — submission page)
router.post("/campaigns/:id/contacts", async (req, res) => {
  const campaign = await Campaign.findById(req.params.id).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Campaign not found" }); return; }
  if (campaign.status !== "active") { res.status(400).json({ error: "Campaign is not accepting submissions" }); return; }

  const { name, phone, email, consent } = req.body;
  if (!name || typeof name !== "string" || name.trim().length === 0) {
    res.status(400).json({ error: "name is required" }); return;
  }
  if (!phone || typeof phone !== "string" || phone.trim().length < 7) {
    res.status(400).json({ error: "valid phone is required" }); return;
  }
  const normalizedEmail = typeof email === "string" ? email.trim().toLowerCase() : "";
  if (normalizedEmail.length > 254 || !EMAIL_RE.test(normalizedEmail)) {
    res.status(400).json({ error: "valid email is required" }); return;
  }
  if (!consent) {
    res.status(400).json({ error: "consent is required" }); return;
  }

  const normalizedPhone = phone.trim();

  // Country code restriction check
  if (campaign.allowedCountryCode) {
    const parsed = parsePhoneNumberFromString(normalizedPhone);
    if (!parsed || !parsed.isValid() || parsed.country !== campaign.allowedCountryCode) {
      res.status(400).json({
        error: `This campaign only accepts phone numbers from ${campaign.allowedCountryCode}. Please include your country dial code (e.g. +254 for Kenya).`,
        code: "COUNTRY_RESTRICTED",
        allowedCountryCode: campaign.allowedCountryCode,
      });
      return;
    }
  }

  // Block duplicate phone
  const existing = await Contact.findOne({ campaignId: campaign._id, phone: normalizedPhone });
  if (existing) {
    res.status(409).json({ error: "This phone number has already been submitted to this campaign" }); return;
  }

  const emailUseReserved = await reserveEmailUse(campaign._id, normalizedEmail);
  if (!emailUseReserved) {
    res.status(429).json({ error: "This email has reached the maximum of 3 contact submissions for this campaign." });
    return;
  }

  let contact;
  try {
    contact = await Contact.create({
      campaignId: campaign._id,
      name: name.trim(),
      phone: normalizedPhone,
      email: normalizedEmail,
    });
  } catch (err: any) {
    await releaseEmailUse(campaign._id, normalizedEmail).catch((releaseError) => {
      console.error("Could not release participant email quota", releaseError);
    });
    if (err.code === 11000) {
      // Race with a concurrent submission for the same phone — unique index caught it
      res.status(409).json({ error: "This phone number has already been submitted to this campaign" }); return;
    }
    throw err;
  }

  const count = await Contact.countDocuments({ campaignId: campaign._id });
  if (count >= campaign.targetContacts) {
    const completedCampaign = await Campaign.findOneAndUpdate(
      { _id: campaign._id, status: { $ne: "completed" } },
      { $set: { status: "completed" } },
      { new: true },
    );
    if (completedCampaign?.userId && isCampaignEmailConfigured()) {
      try {
        const owner = await User.findById(completedCampaign.userId).select("email emailNotifications");
        if (owner && owner.emailNotifications !== false) {
          await sendCampaignCompletionEmail({
            to: owner.email,
            campaignTitle: completedCampaign.title,
            targetContacts: completedCampaign.targetContacts,
          });
        }
      } catch (error) {
        // Owner alert failure must not make a valid public contact submission fail.
        console.error("Campaign completion alert could not be sent", error);
      }
    }
  }

  res.status(201).json(contact);
});

// POST /campaigns/:id/email-vcf — owner manually emails the completed VCF to participants
router.post("/campaigns/:id/email-vcf", requireAuth, async (req, res) => {
  const userId = (req as any).userId;
  const campaign = await Campaign.findOne({ _id: req.params.id, userId }).catch(() => null);
  if (!campaign) { res.status(404).json({ error: "Not found" }); return; }
  const count = await Contact.countDocuments({ campaignId: campaign._id });
  if (campaign.status !== "completed" || count < campaign.targetContacts) {
    res.status(400).json({ error: "The campaign must reach its target before emailing the VCF." });
    return;
  }
  if (!isCampaignEmailConfigured()) {
    res.status(503).json({ error: "Email delivery is not configured. Add RESEND_API_KEY and RESEND_FROM, or SMTP settings on a host that permits SMTP." });
    return;
  }

  const contacts = await Contact.find({ campaignId: campaign._id }).select("name phone email");
  const recipients = [...new Set(contacts
    .map((entry: any) => String(entry.email ?? "").trim().toLowerCase())
    .filter((address: string) => EMAIL_RE.test(address)))];
  if (!recipients.length) {
    res.status(400).json({ error: "No participant email addresses are available for this campaign." });
    return;
  }

  const claimed = await Campaign.findOneAndUpdate(
    {
      _id: campaign._id,
      userId,
      status: "completed",
      vcfEmailSentAt: null,
      vcfEmailSending: { $ne: true },
    },
    { $set: { vcfEmailSending: true } },
    { new: true },
  );
  if (!claimed) {
    res.status(409).json({ error: campaign.vcfEmailSentAt ? "The VCF email has already been sent." : "The VCF email is already being sent." });
    return;
  }

  try {
    await sendCampaignVcfEmails({
      recipients,
      campaignTitle: campaign.title,
      vcfContent: buildVcfContent(contacts),
      campaignId: String(campaign._id),
    });
    const sentAt = new Date();
    await Campaign.findByIdAndUpdate(campaign._id, {
      $set: { vcfEmailSentAt: sentAt, vcfEmailSending: false },
    });
    res.json({ sentCount: recipients.length, sentAt });
  } catch (error) {
    await Campaign.findByIdAndUpdate(campaign._id, { $set: { vcfEmailSending: false } }).catch(() => null);
    console.error("Owner-triggered VCF email could not be sent", error);
    res.status(502).json({ error: "The VCF could not be emailed. Please try again." });
  }
});

export default router;
