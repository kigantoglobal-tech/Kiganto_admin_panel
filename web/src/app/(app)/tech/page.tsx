import type { Metadata } from "next";
import type { SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { BranchLists } from "./_components/BranchLists";

export const metadata: Metadata = { title: "Kiganto Tech · Kiganto OS" };

/** /tech: Kiganto Tech (docs/02 F26); Kiganto AI has /ai. */
export default async function TechPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireMe();
  return BranchLists({ unit: "tech", searchParams });
}
