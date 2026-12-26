import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { EmptyState } from "@/components/data/EmptyState";
import { requireMe } from "@/lib/auth/require-me";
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
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/studio"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to Studio
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Studio categories</h1>
      </div>
      {edits ? <p className="max-w-xl text-sm">{DRAFT_NOTE}</p> : null}
      {categories === null ? (
        <ErrorState description="The categories could not be loaded. Try again in a moment." />
      ) : categories.length === 0 ? (
        <EmptyState title="No categories yet">
          The Studio Team Lead adds them here.
        </EmptyState>
      ) : (
        <ul
          aria-label="Categories"
          className="flex max-w-2xl flex-col divide-y rounded-xl border"
        >
          {categories.map((category) => (
            <li key={category.id} className="px-3 py-2 text-sm">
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
      )}
      {edits ? <AddCategoryForm key={categories?.length} /> : null}
    </div>
  );
}
