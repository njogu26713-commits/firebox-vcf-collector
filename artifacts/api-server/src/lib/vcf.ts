export interface VcfContact {
  name: unknown;
  phone: unknown;
}

function escapeVCardText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r?\n/g, "\\n")
    .replace(/,/g, "\\,")
    .replace(/;/g, "\\;");
}

export function buildVcfContent(contacts: VcfContact[]): string {
  return contacts
    .map((contact) => [
      "BEGIN:VCARD",
      "VERSION:3.0",
      `FN:${escapeVCardText(String(contact.name ?? ""))}`,
      `TEL;TYPE=CELL:${escapeVCardText(String(contact.phone ?? ""))}`,
      "END:VCARD",
    ].join("\r\n"))
    .join("\r\n") + "\r\n";
}

export function makeVcfFilename(title: unknown): string {
  const base = String(title || "contacts").replace(/[\\/:*?"<>|\r\n]/g, "_").trim() || "contacts";
  return `${base}.vcf`;
}
