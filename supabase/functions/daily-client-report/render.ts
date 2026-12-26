// A client report as an email and as the parameters of the WhatsApp template (P3-T09, docs/02 F15). Layout only: every
// word and number comes from client_reports.data, which the database wrote (private.daily_report, monthly_report), so
// the client reads the same as the panel's page (web/src/app/(app)/reports/_components/ClientReport.tsx).
//
// This goes to a client: no link into the panel and no word about it. Text from ad platforms and people is escaped,
// and nothing in it becomes a link.

import { escapeHtml, oneLine, type RenderedEmail } from "../_shared/render.ts";

export interface ReportRow {
  label: string;
  text: string;
  change?: string;
}
export interface ReportSection {
  key: string;
  title: string;
  note?: string;
  rows: ReportRow[];
}
/** client_reports.data */
export interface ReportData {
  v: 1;
  kind: "daily" | "monthly";
  brand: string;
  period: string;
  sections: ReportSection[];
  notes: string[];
  manager: { name: string; email: string } | null;
}

const P = "margin:0 0 12px;font-size:14px;line-height:21px";
const MUTED = "color:#5c6370";
const WRAP = "overflow-wrap:anywhere;word-break:break-word";

export function heading(data: ReportData, corrected: boolean): string {
  const what = data.kind === "daily" ? "Daily ads report" : "Monthly report";
  return oneLine(`${corrected ? "Corrected: " : ""}${what} for ${data.brand}, ${data.period}`);
}

const questions = (data: ReportData) =>
  data.manager
    ? `Questions? Write to ${oneLine(data.manager.name, 80)}, your Account Manager: ${data.manager.email}. Replies to this address are not read.`
    : "Replies to this address are not read.";
const STOP = "To stop this report, tell your Account Manager.";
const SUMMARY = "What this means and what comes next";

export function reportEmail(input: {
  data: ReportData;
  summary: string | null;
  contactName: string;
  corrected: boolean;
}): RenderedEmail {
  const { data } = input;
  const subject = heading(data, input.corrected);
  const hello = `Hello ${oneLine(input.contactName, 80)},`;
  const intro = input.corrected
    ? `this replaces the report for ${data.period} that we sent before.`
    : data.kind === "daily"
    ? `here are the results of ${data.period}.`
    : `here is the report for ${data.period}.`;
  const summary = (input.summary ?? "").trim().split(/\r?\n/);
  const html: string[] = [`<p style="${P}">${escapeHtml(hello)}<br>${escapeHtml(intro)}</p>`];
  const text: string[] = [hello, intro];
  if (summary.some((line) => line.trim() !== "")) {
    html.push(
      `<h2 style="margin:20px 0 6px;font-size:16px">${SUMMARY}</h2>`,
      `<p style="${P};${WRAP}">${summary.map(escapeHtml).join("<br>")}</p>`,
    );
    text.push("", SUMMARY, ...summary);
  }
  for (const section of data.sections) {
    html.push(`<h2 style="margin:20px 0 6px;font-size:16px;${WRAP}">${escapeHtml(section.title)}</h2>`);
    text.push("", section.title);
    if (section.rows.length > 0) {
      html.push(
        '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;font-size:14px;line-height:20px">',
      );
      const cell = `padding:6px 0;border-top:1px solid #e3e5e8;vertical-align:top;${WRAP}`;
      for (const row of section.rows) {
        const [label, value] = [oneLine(row.label, 300), oneLine(row.text, 500)];
        const change = row.change ? `<br><span style="font-size:12px;${MUTED}">${escapeHtml(row.change)}</span>` : "";
        html.push(
          `<tr><td style="${cell};padding-right:12px">${escapeHtml(label)}</td>`,
          `<td style="${cell};text-align:right"><strong>${escapeHtml(value)}</strong>${change}</td></tr>`,
        );
        text.push(`- ${label}: ${value}${row.change ? ` (${row.change})` : ""}`);
      }
      html.push("</table>");
    }
    if (section.note) {
      html.push(`<p style="margin:6px 0 0;font-size:13px;line-height:19px;${MUTED}">${escapeHtml(section.note)}</p>`);
      text.push(section.note);
    }
  }
  const foot = [...data.notes, questions(data), STOP];
  html.push(`<p style="margin:24px 0 0;font-size:12px;line-height:18px;${MUTED};${WRAP}">${foot.map(escapeHtml).join("<br>")}</p>`);
  text.push("", ...foot, "");
  return {
    subject,
    html: [
      '<!doctype html><html lang="en"><body style="margin:0;padding:24px 12px;background:#f6f7f9;font-family:Arial,Helvetica,sans-serif;color:#111318">',
      '<div style="max-width:600px;margin:0 auto;background:#ffffff;border:1px solid #e3e5e8;border-radius:8px;padding:24px">',
      `<h1 style="margin:0 0 16px;font-size:20px;line-height:26px;${WRAP}">${escapeHtml(subject)}</h1>`,
      ...html,
      "</div></body></html>",
    ].join(""),
    text: `${subject}\n\n${text.join("\n")}`,
  };
}

/** The most text of {{4}}: with the rest of the template it stays under WhatsApp's 1,024 characters. */
export const RESULTS_MAX = 650;

/**
 * The parameters of the template daily_report (docs/08): {{1}} contact, {{2}} brand, {{3}} day, {{4}} the results,
 * {{5}} the Account Manager. Whole lines only: what does not fit is left out, never cut in the middle of a number. A
 * section's note always goes with its numbers: it says what they leave out.
 */
export function reportParams(input: { data: ReportData; contactName: string }): string[] {
  const { data } = input;
  let results = "";
  for (const section of data.sections) {
    if (section.key === "top_ads") continue;
    const parts = section.rows.length > 0
      ? section.rows.map((r) => `${r.label} ${r.text}`)
      : [(section.note ?? "Not available").replace(/\.$/, "")];
    const start = `${section.title}: `;
    const note = section.rows.length > 0 && section.note ? ` ${section.note}` : "";
    let said = start;
    for (const part of parts) {
      const next = said === start ? said + part : `${said}, ${part}`;
      if (results.length + next.length + note.length + 2 > RESULTS_MAX) break;
      said = next;
    }
    if (said !== start) results += `${results ? " " : ""}${said}.${note}`;
  }
  return [input.contactName, data.brand, data.period, results || "Not available", data.manager?.name ?? "Kiganto"];
}
