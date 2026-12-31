import type { Metadata } from "next";
import {
  one,
  type SearchParams,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { BackToStudio } from "../_components/BackToStudio";
import { NewItemForm } from "../_components/ItemForms";
import { canFile, loadOptions } from "../_lib/data";

export const metadata: Metadata = { title: "New studio item · Kiganto OS" };

/** /studio/new (docs/02 F13): a new item starts at Brief. `?brand=` chooses the brand. */
export default async function NewStudioItemPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const brand = one((await searchParams).brand) ?? "";
  const options = (await canFile()) ? await loadOptions() : undefined;
  return (
    <Page>
      <PageHead
        above={<BackToStudio />}
        title="New studio item"
        lede="It starts at Brief on the production board. Production begins once the brief is complete and confirmed."
      />
      {options === undefined ? (
        <NoAccess>
          Team Leads, the heads and the delivery teams add studio items. Ask the
          Studio Team Lead to add it.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <NewItemForm
            brands={options.brands}
            brandId={
              UUID.test(brand) && options.brands.some((b) => b.id === brand)
                ? brand
                : null
            }
            categories={options.categories
              .filter((c) => c.active)
              .map((c) => ({ id: c.id, label: c.name }))}
            owners={options.owners}
            me={me.person.id}
            picksOwner={me.role !== "employee"}
          />
        </Card>
      )}
    </Page>
  );
}
