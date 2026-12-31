import type { ReactNode } from "react";
import { Section as PageSection } from "@/components/data/Section";

export function Fact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

export function Facts({ children }: { children: ReactNode }) {
  return (
    // As many beside each other as fit: a section may have half the page.
    <dl className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,9rem),1fr))] gap-4">
      {children}
    </dl>
  );
}

/** A section of the deal page. The id is the anchor a refusal or an alert leads to. */
export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <PageSection
      id={id}
      title={title}
      headingId={`${id}-title`}
      className="scroll-mt-20"
    >
      {children}
    </PageSection>
  );
}

/** A stored link opens only when it is http or https; anything else is shown as text. */
export function FileLink({
  url,
  missing,
  label,
}: {
  url: string | null;
  missing: string;
  label: string;
}) {
  if (!url) return <>{missing}</>;
  if (!/^https?:\/\//i.test(url)) return <span>{url}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="text-link underline-offset-4 hover:underline"
    >
      {label}
    </a>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground text-sm">{children}</p>;
}
