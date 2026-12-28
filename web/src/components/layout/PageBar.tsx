import { Suspense } from "react";
import { PageAlerts } from "@/components/alerts/PageAlerts";
import { PAGES } from "@/components/threads/model";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";

/**
 * The row above the title of a list page (docs/09 §2): the remarks of the
 * page, to the right, and below it the open alerts of the page. A page puts it
 * in `above` of its PageHead. Home has no alerts here: it has a section of its
 * own for them. A record has AlertStrip instead.
 */
export function PageBar({ pageKey }: { pageKey: string }) {
  const path = PAGES[pageKey]?.href ?? "/";
  return (
    <div
      data-page-bar={pageKey}
      className="-mt-2 mb-1 flex flex-col gap-2 has-[[data-alert-strip]]:mb-3"
    >
      <PageRemarksBar pageKey={pageKey} />
      {path === "/" ? null : (
        <Suspense fallback={null}>
          <PageAlerts path={path} pageKey={pageKey} />
        </Suspense>
      )}
    </div>
  );
}
