import { ExternalLink, Link2 } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";
import { accountNumber, adsAccess } from "@/app/(app)/agency/ads/_lib/model";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import {
  type ChipLink,
  LinkChips,
  USUAL_LINKS,
} from "@/components/data/LinkChips";
import { buttonVariants } from "@/components/ui/button";
import type { Me } from "@/lib/auth/me";
import { enumLabel } from "@/lib/enums";
import { safeHref } from "../_lib/brand";
import {
  type BrandLink,
  type BrandRecord,
  loadLinks,
} from "../_lib/brand-data";
import { brandAccounts } from "../_lib/ads-today";
import { linkFields } from "../_lib/links";
import { ArchiveLinkForm } from "./BrandEditForms";
import { BrandLinksForm } from "./BrandLinksForm";
import { Disclosure, LinkForm } from "./BrandForms";
import { Panel } from "./BrandParts";

/** The two addresses kept on the brand itself, as links of their kind. */
function ownLinks(
  brand: Pick<BrandRecord, "website" | "drive_folder_url">,
): ChipLink[] {
  return (
    [
      ["drive_folder", brand.drive_folder_url],
      ["website", brand.website],
    ] as const
  ).flatMap(([kind, url]) => (url ? [{ id: kind, kind, url }] : []));
}

/**
 * Quick access (prototype P:1312): the places of this brand as buttons, first
 * on Overview. `editing` opens the form with every usual platform and the
 * list with own names, other platforms and Archive (the "Files and links" of
 * before, whose address ?tab=links still opens it).
 */
export async function QuickAccess({
  me,
  brand,
  mayEdit,
  editing,
}: {
  me: Me;
  brand: BrandRecord;
  mayEdit: boolean;
  editing: boolean;
}) {
  const [links, accounts] = await Promise.all([
    loadLinks(me, brand.id),
    adsAccess(me.role) ? brandAccounts(brand.id) : [],
  ]);
  const own = ownLinks(brand);
  const page = `/brands/${encodeURIComponent(brand.slug)}`;
  const open = mayEdit && editing;
  const numbers = (accounts ?? []).filter((row) => !row.account.archived_at);
  return (
    <Panel
      id="brand-links"
      title="Quick access"
      card
      announces
      action={
        mayEdit ? (
          <Link
            href={open ? page : `${page}?edit=links`}
            scroll={false}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {open ? "Close editor" : "Edit links"}
          </Link>
        ) : null
      }
    >
      {links === null ? (
        <ErrorState description="The links could not be loaded. Try again in a moment." />
      ) : (
        <>
          {own.length + links.length === 0 && !mayEdit ? (
            <p className="text-muted-foreground text-sm">
              No links yet. Ads Manager, Drive, analytics and other places for
              this brand show here once the Account Manager adds them.
            </p>
          ) : (
            <LinkChips
              label={`Links of ${brand.name}`}
              links={[...own, ...links]}
              add={mayEdit ? { href: `${page}?edit=links` } : undefined}
            />
          )}
          {numbers.length > 0 ? (
            <p
              className="text-muted-foreground text-[13px]"
              data-account-numbers=""
            >
              {numbers.map((row, i) => (
                <Fragment key={row.account.id}>
                  {i > 0 ? " · " : ""}
                  {row.account.platform === "meta"
                    ? "Meta ad account"
                    : "Google Ads customer ID"}{" "}
                  <span className="font-mono wrap-anywhere">
                    {accountNumber(row.account)}
                  </span>
                </Fragment>
              ))}
            </p>
          ) : null}
          {open ? (
            <div className="flex flex-col gap-5 border-t pt-4">
              <BrandLinksForm
                brandId={brand.id}
                kinds={USUAL_LINKS}
                links={linkFields(links, USUAL_LINKS)}
                onBrand={own.map((link) => link.kind)}
              />
              <div className="flex flex-col gap-3">
                <h3 className="text-base font-semibold">
                  Own names, other platforms and archive
                </h3>
                <LinkList brand={brand} links={links} mayEdit />
                <Disclosure label="Add a link">
                  <LinkForm brandId={brand.id} />
                </Disclosure>
              </div>
            </div>
          ) : null}
        </>
      )}
    </Panel>
  );
}

export function LinkList({
  brand,
  links,
  mayEdit,
}: {
  brand: Pick<BrandRecord, "id" | "website" | "drive_folder_url">;
  links: BrandLink[];
  mayEdit: boolean;
}) {
  // The two addresses kept on the brand itself come first.
  const own = [
    ["Google Drive folder", brand.drive_folder_url],
    ["Website", brand.website],
  ].filter((row): row is [string, string] => Boolean(row[1]));
  if (own.length + links.length === 0)
    return (
      <EmptyState title="No links yet" headingLevel={3} icon={Link2}>
        Ads Manager, Drive, analytics and other places for this brand show here
        once the Account Manager adds them.
      </EmptyState>
    );
  return (
    <ul className="divide-y rounded-xl border" aria-label="Links">
      {own.map(([label, url]) => (
        <li key={label} className="px-4 py-3 text-sm">
          <Target label={label} url={url} />
        </li>
      ))}
      {links.map((link) => {
        const platform = enumLabel("link_kind", link.kind);
        return (
          <li
            key={link.id}
            className="flex flex-col gap-1 px-4 py-3 text-sm"
            data-brand-link={link.id}
          >
            <Target
              label={link.label || platform}
              note={link.label ? platform : undefined}
              url={link.url}
            />
            {mayEdit ? (
              <div className="flex flex-wrap gap-2">
                <Disclosure label={`Edit ${link.label || platform}`}>
                  <LinkForm brandId={brand.id} link={link} />
                </Disclosure>
                <Disclosure label={`Archive ${link.label || platform}`}>
                  <ArchiveLinkForm id={link.id} name={link.label || platform} />
                </Disclosure>
              </div>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function Target({
  label,
  note,
  url,
}: {
  label: string;
  note?: string;
  url: string;
}) {
  const href = safeHref(url);
  return (
    <p>
      {href ? (
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-link inline-flex min-h-6 items-center gap-1 font-medium underline underline-offset-4"
        >
          {label}
          <span className="sr-only"> (opens in a new tab)</span>
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      ) : (
        <span className="font-medium">
          {label}{" "}
          <span className="text-muted-foreground font-normal">
            (the saved address is not a web address)
          </span>
        </span>
      )}
      {note ? <span className="text-muted-foreground"> · {note}</span> : null}
    </p>
  );
}
