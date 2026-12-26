// A stranger's text, made plain (P2-T09): no control characters, and no invisible ones that turn the reading
// direction round or hide letters.

/** A lead as it goes to the database (private.add_lead). */
export interface Lead {
  company_name: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  source_detail: string | null;
  message: string | null;
  services: string[];
}

const HIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;

export function paragraphs(value: string): string {
  return value.normalize("NFC").replace(/\r\n?/g, "\n").replace(HIDDEN, "").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export function oneLine(value: string): string {
  return paragraphs(value).replace(/\s+/g, " ");
}
