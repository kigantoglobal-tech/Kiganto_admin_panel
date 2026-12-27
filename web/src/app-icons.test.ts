// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { isPublicPath } from "@/lib/supabase/routes";

// Chrome offers to install the app only with a PNG of 192 and of 512 px.
it("the app has the icons its manifest names, in the size it says, without signing in", () => {
  const pub = join(process.cwd(), "public");
  const { icons } = JSON.parse(
    readFileSync(join(pub, "manifest.webmanifest"), "utf8"),
  ) as { icons: { src: string; sizes: string; purpose: string }[] };
  expect(icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual([
    "192x192 any",
    "512x512 any",
    "512x512 maskable",
  ]);
  for (const icon of icons) {
    const png = readFileSync(join(pub, icon.src));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    expect(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`).toBe(icon.sizes);
    expect(isPublicPath(icon.src)).toBe(true);
  }
});
