import type { Metadata } from "next";
import type { SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { BranchLists } from "../tech/_components/BranchLists";

export const metadata: Metadata = { title: "Kiganto AI · Kiganto OS" };

/** /ai: Kiganto AI (docs/02 F26). Its projects and records open under /tech. */
export default async function AiPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireMe();
  return BranchLists({ unit: "ai_studio", searchParams });
}
