import type { LinkKind } from "@/components/data/LinkChips";
import type { BrandLink } from "./brand-data";

/** The form of Quick access that has every usual platform at once (P:1313). */

/** The link of a platform the form changes; null while there is none. */
export type StoredLink = Pick<BrandLink, "id" | "url" | "updated_at">;
export type LinkFields = Partial<Record<LinkKind, StoredLink>>;

/** The oldest link of each platform. A second one is changed in the list below the form. */
export function linkFields(
  links: readonly BrandLink[],
  kinds: readonly LinkKind[],
): LinkFields {
  return Object.fromEntries(
    kinds.flatMap((kind) => {
      const link = links.find((one) => one.kind === kind);
      return link
        ? [[kind, { id: link.id, url: link.url, updated_at: link.updated_at }]]
        : [];
    }),
  );
}

/** Another one after any of them changed, came or went. */
export function linksVersion(links: LinkFields): string {
  return Object.entries(links)
    .map(([kind, link]) => `${kind} ${link.id} ${link.updated_at}`)
    .sort()
    .join("\n");
}

/**
 * The id of the row a press adds for one platform: the id of the press, with
 * the platform's place in its last two digits, so a second press after no
 * answer finds each row it added (lib/once.ts).
 */
export function rowId(press: string, place: number): string {
  return `${press.slice(0, -2)}${place.toString(16).padStart(2, "0")}`;
}
