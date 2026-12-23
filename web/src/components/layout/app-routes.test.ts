import { readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isPublicPath } from "@/lib/supabase/routes";

/**
 * P1-T06a security R2-L2: the proxy lets top-level image names such as
 * /logo.png through without a session (isPublicPath). A dynamic route at the
 * app root ([slug]) would then answer /anything.png to signed-out visitors.
 * So no route may take a dynamic segment at the root, route groups (x) and
 * parallel slots @x included, until isPublicPath matches exact file names.
 */
const appDir = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "app");

/** Folders that sit at the URL root: the app folder and every route group or slot under it. */
function rootLevelFolders(dir: string): string[] {
  const folders: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    if (/^\(.+\)$/.test(entry.name) || entry.name.startsWith("@")) {
      folders.push(...rootLevelFolders(join(dir, entry.name)));
    } else {
      folders.push(entry.name);
    }
  }
  return folders;
}

describe("routes at the app root", () => {
  const folders = rootLevelFolders(appDir);

  it("are found (the walk works)", () => {
    expect(folders).toEqual(expect.arrayContaining(["auth", "no-access"]));
  });

  it("include no dynamic segment while top-level image names are public", () => {
    expect(isPublicPath("/anything.png")).toBe(true);
    expect(folders.filter((name) => name.startsWith("["))).toEqual([]);
  });

  it("include no folder named like a file, which the proxy would treat as public", () => {
    expect(folders.filter((name) => name.includes("."))).toEqual([]);
  });
});
