import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { EmptyState } from "@/components/data/EmptyState";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { BackToStudio } from "../_components/BackToStudio";
import { AddCategoryForm, CategoryRow } from "../_components/CategoryForms";
import { editsCategories, loadCategories } from "../_lib/data";

export const metadata: Metadata = { title: "Studio categories · Kiganto OS" };

// TODO(Q-17): the 28 categories are a draft (spec/spec.py STUDIO_CATEGORIES).
// Remove this note once the list is confirmed.
const DRAFT_NOTE =
  "This is a draft list. Change the names to the ones Studio uses, and switch off the ones it does not need.";

/** Production categories: everyone reads, the Studio Team Lead edits (docs/02 F13). */
export default async function StudioCategoriesPage() {
  await requireMe();
  const [categories, edits] = await Promise.all([
    loadCategories(),
    editsCategories(),
  ]);
  return (
    <Page>
      <PageHead
        above={<BackToStudio />}
        title="Studio categories"
        lede={
          edits
            ? DRAFT_NOTE
            : "What an item on the production board can be. The Studio Team Lead keeps the list."
        }
      />
      {categories === null ? (
        <ErrorState description="The categories could not be loaded. Try again in a moment." />
      ) : categories.length === 0 ? (
        <EmptyState title="No categories yet">
          The Studio Team Lead adds them here.
        </EmptyState>
      ) : (
        <Card tight>
          <ul aria-label="Categories" className="flex flex-col divide-y">
            {categories.map((category) => (
              <li key={category.id} className="py-2.5 text-sm">
                {edits ? (
                  <CategoryRow category={category} />
                ) : (
                  <>
                    {category.name}
                    {category.active ? null : (
                      <span className="text-muted-foreground">
                        {" "}
                        (no longer used)
                      </span>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {edits ? (
        <Card>
          <AddCategoryForm key={categories?.length} />
        </Card>
      ) : null}
    </Page>
  );
}
