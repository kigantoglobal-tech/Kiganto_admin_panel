import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { NewItemForm } from "../_components/ItemForms";
import { loadOptions } from "../_lib/data";
import { filesStudioItems } from "../_lib/model";

export const metadata: Metadata = { title: "New studio item · Kiganto OS" };

/** /studio/new (docs/02 F13): a new item starts at Brief. */
export default async function NewStudioItemPage() {
  const me = await requireMe();
  const options = filesStudioItems(me.role) ? await loadOptions() : undefined;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/studio"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to Studio
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">New studio item</h1>
      </div>
      {options === undefined ? (
        <NoAccess>
          Team Leads, the Digital Marketing Head and the delivery teams add
          studio items. Ask the Studio Team Lead to add it.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <NewItemForm
          brands={options.brands}
          categories={options.categories
            .filter((c) => c.active)
            .map((c) => ({ id: c.id, label: c.name }))}
          owners={options.owners}
          me={me.person.id}
          picksOwner={me.role !== "employee"}
        />
      )}
    </div>
  );
}
