import { loadLinks } from "@/app/(app)/brands/_lib/brand-data";
import type { ChipLink } from "@/components/data/LinkChips";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  loadFormOptions,
  loadPeopleNames,
  loadTask,
  type Option,
  type TaskDetail,
  type TaskEventRow,
} from "./data";
import { type Move, movesFor } from "./moves";

/** How much of the history an opened row shows; the task's page has all of it. */
export const EVENTS_SHOWN = 5;

export interface OpenedTask {
  task: TaskDetail;
  /** The newest first. */
  events: TaskEventRow[];
  /** Older events that are only on the task's page. */
  older: number;
  /** For the assignee and reviewer changes in the history. */
  names: Map<string, string>;
  moves: Move[];
  /** Who can unblock it. */
  people: Option[];
  /** The links of its brand; null when they could not be read. */
  links: ChipLink[] | null;
}

export type OpenedLoad =
  | ({ state: "found" } & OpenedTask)
  | { state: "missing"; key: string }
  | { state: "error"; key: string };

/** The people named in the assignee and reviewer events. */
export function namedIn(events: readonly TaskEventRow[]): string[] {
  return events
    .filter((event) => event.kind === "assignee" || event.kind === "reviewer")
    .flatMap((event) => [event.from_value ?? "", event.to_value ?? ""]);
}

/** A task as its row in a list opens (P:1235): everything RLS lets the person read, and what they can do now. */
export async function loadOpenedTask(key: string): Promise<OpenedLoad> {
  const me = await requireMe();
  const load = await loadTask(key);
  if (load.state !== "found") return { state: load.state, key };
  const { task } = load;
  const events = load.events.slice(-EVENTS_SHOWN).reverse();
  const moves = movesFor(me, task);
  const asksWho = moves.some((move) => move.need === "blocked");
  const [names, options, links] = await Promise.all([
    loadPeopleNames(namedIn(events)),
    asksWho ? loadFormOptions() : null,
    // The name is missing when the person cannot read the brand, nor its links.
    task.brand_id && task.brand ? loadBrandChips(task.brand_id) : [],
  ]);
  if (asksWho && !options) return { state: "error", key };
  return {
    state: "found",
    task,
    events,
    older: load.events.length - events.length,
    names,
    moves,
    people: options?.people ?? [],
    links,
  };
}

async function loadBrandChips(brandId: string): Promise<ChipLink[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [links, brand] = await Promise.all([
    loadLinks(me, brandId),
    supabase
      .from("brands")
      .select("website, drive_folder_url")
      .eq("id", brandId)
      .maybeSingle(),
  ]);
  if (!links || brand.error) return null;
  const { website, drive_folder_url } = brand.data ?? {};
  return [
    ...links,
    ...(drive_folder_url
      ? [{ id: "drive", kind: "drive_folder", url: drive_folder_url } as const]
      : []),
    ...(website
      ? [{ id: "website", kind: "website", url: website } as const]
      : []),
  ];
}
