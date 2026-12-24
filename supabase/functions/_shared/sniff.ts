// The type of an attached file, read from its first bytes on the server (P1-T07, P1-T10 review L-2).
// A copy of sniffMime in web/src/components/threads/mime.ts (the browser's check before upload): same
// allowlist, same rules, same messages. web/src/components/threads/sniff-parity.test.ts runs both over
// the same samples and fails if they ever disagree. Plain TypeScript with no imports, so that the web
// tests can load it too.

export const MAX_UPLOAD_BYTES = 26_214_400; // 25 MB, the bucket limit
export type AllowedMime =
  | "application/pdf"
  | "image/png"
  | "image/jpeg"
  | "image/webp"
  | "image/gif"
  | "text/plain"
  | "text/csv"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  | "application/vnd.openxmlformats-officedocument.presentationml.presentation";

const OFFICE: Readonly<Record<string, AllowedMime>> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
};

function startsWith(bytes: Uint8Array, signature: readonly number[], at = 0) {
  if (bytes.length < at + signature.length) return false;
  return signature.every((value, i) => bytes[at + i] === value);
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

/** Text: valid UTF-8 with no NUL and few control characters. */
function looksLikeText(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return false;
  let decoded: string;
  try {
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // The sample may end inside a multi-byte character: drop up to 3 bytes and retry.
    try {
      decoded = new TextDecoder("utf-8", { fatal: true }).decode(
        bytes.subarray(0, Math.max(0, bytes.length - 3)),
      );
    } catch {
      return false;
    }
  }
  let control = 0;
  for (const ch of decoded) {
    const code = ch.codePointAt(0)!;
    if (code === 0) return false;
    if (code < 32 && code !== 9 && code !== 10 && code !== 13) control += 1;
  }
  return control <= decoded.length / 100;
}

export type SniffResult =
  { ok: true; mime: AllowedMime } | { ok: false; reason: string };

/**
 * The file's real type from its first bytes (give at least 512). The name is
 * used only to tell the three Office formats apart (all are ZIP files) and
 * CSV from plain text; it never makes a file of another type acceptable.
 */
export function sniffMime(head: Uint8Array, name: string): SniffResult {
  const ext = extensionOf(name);
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
    return { ok: true, mime: "application/pdf" };
  }
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { ok: true, mime: "image/png" };
  }
  if (startsWith(head, [0xff, 0xd8, 0xff])) {
    return { ok: true, mime: "image/jpeg" };
  }
  if (
    startsWith(head, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(head, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return { ok: true, mime: "image/webp" };
  }
  if (
    startsWith(head, [0x47, 0x49, 0x46, 0x38, 0x37, 0x61]) ||
    startsWith(head, [0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
  ) {
    return { ok: true, mime: "image/gif" };
  }
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    const office = OFFICE[ext];
    return office
      ? { ok: true, mime: office }
      : {
          ok: false,
          reason:
            "Archives can't be attached. Word, Excel and PowerPoint files can.",
        };
  }
  if (looksLikeText(head)) {
    // HTML and SVG are text too: never accepted, whatever the extension says.
    const start = new TextDecoder()
      .decode(head.subarray(0, 256))
      .trimStart()
      .toLowerCase();
    if (/^<(!doctype|html|svg|\?xml|script)/.test(start)) {
      return {
        ok: false,
        reason: "Web pages and SVG files can't be attached.",
      };
    }
    return { ok: true, mime: ext === "csv" ? "text/csv" : "text/plain" };
  }
  return {
    ok: false,
    reason:
      "This type of file can't be attached. Use a PDF, an image, a text or CSV file, or a Word, Excel or PowerPoint file.",
  };
}
