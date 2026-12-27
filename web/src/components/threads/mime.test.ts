import { describe, expect, it } from "vitest";
import { checkUpload, MAX_UPLOAD_BYTES, sniffMime, uploadPath } from "./mime";

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (s: string) => new TextEncoder().encode(s);

describe("sniffMime: the type comes from the file, not its name", () => {
  it("recognises the allowed formats by their first bytes", () => {
    expect(sniffMime(text("%PDF-1.7\n"), "x.bin")).toEqual({
      ok: true,
      mime: "application/pdf",
    });
    expect(
      sniffMime(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a), "x"),
    ).toEqual({ ok: true, mime: "image/png" });
    expect(sniffMime(bytes(0xff, 0xd8, 0xff, 0xe0), "x")).toEqual({
      ok: true,
      mime: "image/jpeg",
    });
    expect(sniffMime(text("RIFF\0\0\0\0WEBPVP8 "), "x")).toEqual({
      ok: true,
      mime: "image/webp",
    });
    expect(sniffMime(text("GIF89a"), "x")).toEqual({
      ok: true,
      mime: "image/gif",
    });
    expect(sniffMime(text("name,city\nA,B\n"), "list.csv")).toEqual({
      ok: true,
      mime: "text/csv",
    });
    expect(sniffMime(text("Plain notes"), "notes.txt")).toEqual({
      ok: true,
      mime: "text/plain",
    });
  });

  it("accepts a ZIP only as a Word, Excel or PowerPoint file", () => {
    const zip = bytes(0x50, 0x4b, 0x03, 0x04, 0, 0);
    expect(sniffMime(zip, "plan.docx")).toEqual({
      ok: true,
      mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    expect(sniffMime(zip, "plan.zip").ok).toBe(false);
  });

  it("refuses HTML and SVG even named .txt or .png, and unknown binaries", () => {
    expect(sniffMime(text("<!DOCTYPE html><p>x"), "a.txt").ok).toBe(false);
    expect(
      sniffMime(text("  <svg xmlns='http://www.w3.org/2000/svg'>"), "a.png").ok,
    ).toBe(false);
    expect(sniffMime(text("<?xml version='1.0'?>"), "a.txt").ok).toBe(false);
    expect(
      sniffMime(bytes(0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00), "photo.png").ok,
    ).toBe(false);
  });
});

describe("checkUpload", () => {
  it("refuses empty and over-25 MB files before reading them", async () => {
    expect(await checkUpload(new File([], "empty.pdf"))).toMatchObject({
      ok: false,
    });
    const big = { name: "big.pdf", size: MAX_UPLOAD_BYTES + 1 } as File;
    expect(await checkUpload(big)).toEqual({
      ok: false,
      reason: "big.pdf is over 25 MB.",
    });
  });

  it("reads the first bytes of a real file", async () => {
    const file = new File([text("%PDF-1.4 body")], "report.png", {
      type: "image/png",
    });
    expect(await checkUpload(file)).toEqual({
      ok: true,
      mime: "application/pdf",
    });
  });
});

describe("uploadPath", () => {
  it("builds the bucket's object name with a safe file name", () => {
    expect(uploadPath("t", "f", "../Plan (final) v2.pdf")).toBe(
      "thread/t/f/Plan-final-v2.pdf",
    );
    expect(uploadPath("t", "f", "///")).toBe("thread/t/f/file");
  });
});
