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

// Control, format, private-use and default-ignorable characters, and three that only look like a space. The two
// joiners stay between letters that need them (Indian scripts, emoji), but not in Latin text.
const HIDDEN = /(?![\n\t\u200c\u200d\ufe0e\ufe0f])[\p{Cc}\p{Cf}\p{Co}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]|(?<=^|[\p{Script=Latin}\p{N}\p{P}\s])[\u200c\u200d]+/gu;

export function paragraphs(value: string): string {
  // Half an emoji (text cut by length) is no text to a database: it becomes U+FFFD.
  return value.toWellFormed().normalize("NFC").replace(/\r\n?/g, "\n").replace(HIDDEN, "").replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export function oneLine(value: string): string {
  return paragraphs(value).replace(/\s+/g, " ");
}

/** At most `max` characters, never half of one. */
export function cut(value: string, max: number): string {
  return value.slice(0, max).replace(/[\ud800-\udbff]$/, "");
}

/** Something a reader sees: a letter or a digit. */
export function readable(value: string): boolean {
  return /[\p{L}\p{N}]/u.test(value);
}
