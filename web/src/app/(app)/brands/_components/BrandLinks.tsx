import { ExternalLink, Link2 } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import type { Me } from "@/lib/auth/me";
import { enumLabel } from "@/lib/enums";
import { safeHref } from "../_lib/brand";
import {
  type BrandLink,
  type BrandRecord,
  loadLinks,
} from "../_lib/brand-data";
import { ArchiveLinkForm } from "./BrandEditForms";
import { Disclosure, LinkForm } from "./BrandForms";
import { Panel } from "./BrandParts";

export async function BrandLinks({
  me,
  brand,
  mayEdit,
}: {
  me: Me;
  brand: BrandRecord;
  mayEdit: boolean;
}) {
  const links = await loadLinks(me, brand.id);
  return (
    <Panel id="brand-links" title="Files and links" announces={mayEdit}>
      {links === null ? (
        <ErrorState description="The links could not be loaded. Try again in a moment." />
      ) : (
        <LinkList brand={brand} links={links} mayEdit={mayEdit} />
      )}
      {mayEdit ? (
        <Disclosure label="Add a link">
          <LinkForm brandId={brand.id} />
        </Disclosure>
      ) : null}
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
    <ul className="bg-card divide-y rounded-xl border" aria-label="Links">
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
              <>
                <Disclosure label={`Edit ${link.label || platform}`}>
                  <LinkForm brandId={brand.id} link={link} />
                </Disclosure>
                <Disclosure label={`Archive ${link.label || platform}`}>
                  <ArchiveLinkForm id={link.id} name={link.label || platform} />
                </Disclosure>
              </>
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
