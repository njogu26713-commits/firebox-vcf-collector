import { mongoose } from "./mongodb";

const { Schema, model, models } = mongoose;

const userSchema = new Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
    passwordHash: { type: String, required: true },
    name: { type: String, default: null, trim: true },
    emailNotifications: { type: Boolean, default: true },
  },
  { timestamps: true }
);

const contactSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true, index: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
  },
  { timestamps: true }
);

// Prevent duplicate phone submissions per campaign at the DB level (race-safe)
contactSchema.index({ campaignId: 1, phone: 1 }, { unique: true });

const emailUsageSchema = new Schema(
  {
    campaignId: { type: Schema.Types.ObjectId, ref: "Campaign", required: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    uses: { type: Number, required: true, default: 0, min: 0, max: 3 },
  },
  { timestamps: true },
);
emailUsageSchema.index({ campaignId: 1, email: 1 }, { unique: true });

const campaignSchema = new Schema(
  {
    userId: { type: String, required: false, index: true },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: null },
    status: { type: String, enum: ["draft", "active", "completed"], default: "draft" },
    targetContacts: { type: Number, required: true },
    shareToken: { type: String, required: true, unique: true },
    vcfDownloaded: { type: Boolean, default: false },
    allowedCountryCode: { type: String, default: null },
    requireWhatsapp: { type: Boolean, default: false },
    groupLink: { type: String, default: null },
    nextVcfUrl: { type: String, default: null },
    vcfEmailSentAt: { type: Date, default: null },
    vcfEmailSending: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const User = models.User || model("User", userSchema);
export const Campaign = models.Campaign || model("Campaign", campaignSchema);
export const Contact = models.Contact || model("Contact", contactSchema);
export const EmailUsage = models.EmailUsage || model("EmailUsage", emailUsageSchema);
