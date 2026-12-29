import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { HandoffRequestForm } from "@/app/(app)/tasks/_components/HandoffForms";
import { handoffsAccess } from "@/app/(app)/tasks/_lib/access";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";

export const metadata: Metadata = { title: "Request handoff · Kiganto OS" };

const LEDE =
  "Ask another department for work. Its lead accepts or declines, and then makes a task of it.";

/**
 * /handoffs/new: one department asks another (docs/02 F9 step 1). A link can
 * choose the receiving department and the brand (?to=, ?brand=), as the Ads
 * page does for a tired ad; only choices the person has are taken.
 */
export default async function NewHandoffPage({
  searchParams,
}: {
  searchParams?: SearchParams;
}) {
  const me = await requireMe();
  if (!handoffsAccess(me.role)) {
    return (
      <Page>
        <PageHead title="Request handoff" lede={LEDE} />
        <NoAccess />
      </Page>
    );
  }
  const [options, params] = await Promise.all([
    loadFormOptions(),
    searchParams ?? Promise.resolve<Awaited<SearchParams>>({}),
  ]);
  const asked = (list: { id: string }[], name: string) =>
    list.find((o) => o.id === one(params[name]))?.id;
  return (
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/handoffs"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="Request handoff"
        lede={LEDE}
      />
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <HandoffRequestForm
            departments={options.departments}
            brands={options.brands}
            defaultFrom={me.department?.id ?? null}
            defaultTo={asked(options.departments, "to")}
            defaultBrand={asked(options.brands, "brand")}
          />
        </Card>
      )}
    </Page>
  );
}
