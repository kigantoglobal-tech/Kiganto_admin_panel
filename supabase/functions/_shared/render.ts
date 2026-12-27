// Email content (docs/08 Email): the title, the record and a button to the deep link. No message text,
// fees or personal data in the body; it says "Open in Kiganto OS". Replying by email is not supported in
// phase 1, and the email says so (docs/03 §6). Formatting only: what is sent and when is decided in SQL.

export const APP_NAME = "Kiganto OS";

/** A path on the panel's own origin: starts with one "/", and has no control character (tab, CR, LF,
 * NUL, DEL...) or backslash, which URL parsers drop or turn into "/" so that "/\t/evil.example" would
 * leave the origin (security L-4). */
export function isPlainPath(link: string | null | undefined): link is string {
  return typeof link === "string" && link.startsWith("/") && !link.startsWith("//") &&
    !/[\u0000-\u001f\u007f\\]/.test(link);
}

/** An absolute link into the panel. Anything that is not a plain path falls back to the inbox. */
export function deepLink(appUrl: string, link: string | null | undefined): string {
  const origin = new URL(appUrl).origin;
  return origin + (isPlainPath(link) ? link : "/inbox");
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** One line: no line breaks (header injection), at most 200 characters. */
export function oneLine(text: string, max = 200): string {
  return text.replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim().slice(0, max);
}

const FOOTER_TEXT =
  "Replying to this email is not supported. Open Kiganto OS to reply.\n" +
  "You get these emails because of your notification settings in Kiganto OS (Settings).";

function layout(bodyHtml: string): string {
  return [
    '<!doctype html><html><body style="margin:0;padding:24px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111318">',
    '<div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e3e5e8;border-radius:8px;padding:24px">',
    bodyHtml,
    '<p style="margin:24px 0 0;font-size:12px;line-height:18px;color:#5c6370">',
    "Replying to this email is not supported. Open Kiganto OS to reply.<br>",
    "You get these emails because of your notification settings in Kiganto OS (Settings).",
    "</p></div></body></html>",
  ].join("");
}

function button(url: string, label: string): string {
  return `<p style="margin:20px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 16px;background:#1f4fd8;color:#ffffff;text-decoration:none;border-radius:6px;font-size:14px">${escapeHtml(label)}</a></p>`;
}

function greeting(name: string | null | undefined): string {
  const first = oneLine(name ?? "", 80);
  return first ? `Hello ${first},` : "Hello,";
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

/** A notification email: who it is for, the notification's one line, and the button. */
export function notificationEmail(input: {
  displayName: string | null;
  title: string;
  url: string;
}): RenderedEmail {
  const title = oneLine(input.title);
  const html = layout(
    `<p style="margin:0 0 12px;font-size:14px">${escapeHtml(greeting(input.displayName))}</p>` +
      `<p style="margin:0;font-size:16px;line-height:22px;font-weight:bold">${escapeHtml(title)}</p>` +
      button(input.url, `Open in ${APP_NAME}`),
  );
  const text = `${greeting(input.displayName)}\n\n${title}\n\nOpen in ${APP_NAME}: ${input.url}\n\n${FOOTER_TEXT}\n`;
  return { subject: title, html, text };
}

export interface DigestItem {
  label: string;
  link: string;
  overdue: boolean;
}

export interface DigestSection {
  key: string;
  count: number;
  items: DigestItem[];
}

export const DIGEST_HEADINGS: Record<string, string> = {
  remarks_waiting: "Remarks waiting for you",
  remarks_to_check: "Remarks marked done, waiting for your check",
  tasks_overdue: "Your overdue tasks",
  alerts: "Alerts you own",
  reviews_waiting: "Work waiting for your review",
  replies: "Replies you have not read",
  held_back: "Notifications that did not reach you by push or email",
};

/** The morning digest (docs/03 §6): one section per kind of item, each item a link. */
export function digestEmail(input: {
  displayName: string | null;
  title: string;
  appUrl: string;
  sections: DigestSection[];
}): RenderedEmail {
  const subject = oneLine(input.title);
  const htmlParts: string[] = [
    `<p style="margin:0 0 12px;font-size:14px">${escapeHtml(greeting(input.displayName))}</p>`,
    `<p style="margin:0 0 8px;font-size:16px;line-height:22px;font-weight:bold">${escapeHtml(subject)}</p>`,
  ];
  const textParts: string[] = [greeting(input.displayName), "", subject];
  for (const section of input.sections) {
    const heading = DIGEST_HEADINGS[section.key] ?? "Waiting for you";
    htmlParts.push(`<p style="margin:20px 0 6px;font-size:14px;font-weight:bold">${escapeHtml(heading)} (${section.count})</p><ul style="margin:0;padding-left:20px;font-size:14px;line-height:22px">`);
    textParts.push("", `${heading} (${section.count})`);
    for (const item of section.items) {
      const url = deepLink(input.appUrl, item.link);
      const label = oneLine(item.label, 160);
      const mark = item.overdue ? " (overdue)" : "";
      htmlParts.push(`<li><a href="${escapeHtml(url)}" style="color:#1f4fd8">${escapeHtml(label)}</a>${mark}</li>`);
      textParts.push(`- ${label}${mark}: ${url}`);
    }
    const more = section.count - section.items.length;
    if (more > 0) {
      htmlParts.push(`<li>and ${more} more</li>`);
      textParts.push(`- and ${more} more`);
    }
    htmlParts.push("</ul>");
  }
  const inbox = deepLink(input.appUrl, "/inbox");
  htmlParts.push(button(inbox, `Open ${APP_NAME}`));
  textParts.push("", `Open ${APP_NAME}: ${inbox}`, "", FOOTER_TEXT, "");
  return { subject, html: layout(htmlParts.join("")), text: textParts.join("\n") };
}
