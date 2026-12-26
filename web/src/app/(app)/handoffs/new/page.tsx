import type { Metadata } from "next";
import Link from "next/link";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { HandoffRequestForm } from "@/app/(app)/tasks/_components/HandoffForms";
import { handoffsAccess } from "@/app/(app)/tasks/_lib/access";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";

export const metadata: Metadata = { title: "Request handoff · Kiganto OS" };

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
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Request handoff</h1>
        <NoAccess />
      </div>
    );
  }
  const [options, params] = await Promise.all([
    loadFormOptions(),
    searchParams ?? Promise.resolve<Awaited<SearchParams>>({}),
  ]);
  const asked = (list: { id: string }[], name: string) =>
    list.find((o) => o.id === one(params[name]))?.id;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/handoffs"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to handoffs
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Request handoff</h1>
      </div>
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <HandoffRequestForm
          departments={options.departments}
          brands={options.brands}
          defaultFrom={me.department?.id ?? null}
          defaultTo={asked(options.departments, "to")}
          defaultBrand={asked(options.brands, "brand")}
        />
      )}
    </div>
  );
}
