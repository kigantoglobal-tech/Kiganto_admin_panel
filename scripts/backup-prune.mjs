#!/usr/bin/env node
// Which old backups go? (P5-T03, .github/workflows/backup.yml)
//
//   node scripts/backup-prune.mjs <listing.json> <production|staging> [days]
//
// <listing.json> is the answer of `aws s3api list-objects-v2`. It prints one object name per line: the copies
// of that target older than <days> (56, eight weeks), never one of the newest 7, and never an object whose name
// is not exactly one this workflow gives. So a stopped backup never empties the store, and nothing else in the
// bucket can be touched. The workflow deletes what is printed. No dependencies.

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export const KEEP_DAYS = 56;
export const KEEP_NEWEST = 7;
const NAME =
  /^kiganto-os\/(production|staging)\/(\d{4})-(\d{2})-(\d{2})T(\d{2})(\d{2})Z-[0-9a-f]{7}\.tar\.gz\.age$/;

/** The time in an object's name, or null when the name is not ours. */
export function madeAt(key, target) {
  const m = NAME.exec(key ?? "");
  if (!m || m[1] !== target) return null;
  const t = Date.UTC(+m[2], +m[3] - 1, +m[4], +m[5], +m[6]);
  return Number.isFinite(t) ? t : null;
}

export function toDelete(
  listing,
  target,
  { days = KEEP_DAYS, now = Date.now() } = {},
) {
  if (!["production", "staging"].includes(target))
    throw new Error("the target must be production or staging");
  if (!Number.isInteger(days) || days < 7 || days > 400)
    throw new Error("days must be a whole number from 7 to 400");
  const ours = (listing?.Contents ?? [])
    .map((o) => ({ key: o.Key, at: madeAt(o.Key, target) }))
    .filter((o) => o.at !== null)
    .sort((a, b) => b.at - a.at);
  return ours
    .slice(KEEP_NEWEST)
    .filter((o) => now - o.at > days * 86400000)
    .map((o) => o.key);
}

const isMain =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  const [file, target, days] = process.argv.slice(2);
  try {
    const text = readFileSync(file, "utf8").trim();
    for (const key of toDelete(text ? JSON.parse(text) : {}, target, {
      days: days ? Number(days) : KEEP_DAYS,
    }))
      console.log(key);
  } catch (error) {
    console.error(
      `backup-prune: ${error instanceof Error ? error.message : "error"}`,
    );
    process.exit(2);
  }
}
